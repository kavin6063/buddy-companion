"""The one scheduler for tasks, reminders and alarms — the Python home of what
src/backend/actions/scheduler.ts did in the overlay. Each tick: plan next
occurrences, give up on alerts nobody answered, fire what's due (claimed with a
compare-and-swap so it fires once), apply the missed-event policy to anything
found late, and announce overdue tasks once. Effects are injected, so tests run
it without a hub."""

from __future__ import annotations

import asyncio
import contextlib
from datetime import datetime, timedelta
from typing import Protocol

from buddy.apps.actions.service import ActionsService, view_dict
from buddy.clock import Clock, parse_iso, to_iso
from buddy.domain.actions.entities import ActionView, Occurrence
from buddy.domain.actions.lifecycle import OccContext, OccEvent, alert_kind, transition
from buddy.domain.actions.missed import missed_decision, missed_rule
from buddy.domain.actions.say import occurrence_say, reminder_line
from buddy.events import BuddyEvent, EventBus
from buddy.log import log

# A shown alert nobody answers is given up after this (the longest scene waits 10 min).
EXPIRE = timedelta(minutes=11)
TICK_SECONDS = 20.0
# Wake this long after an alert is due, so the tick finds it due rather than a hair early.
WAKE_MARGIN = 0.25


class SchedulerFx(Protocol):
    def say(self, payload: dict[str, object]) -> None: ...
    def notify(self, title: str, body: str) -> None: ...
    def publish(self, event: BuddyEvent) -> None: ...


def _lower(s: str) -> str:
    return s[:1].lower() + s[1:]


class Scheduler:
    def __init__(self, service: ActionsService, bus: EventBus, fx: SchedulerFx, clock: Clock) -> None:
        self._service = service
        self._bus = bus
        self._fx = fx
        self._clock = clock
        self._running = False
        self._last_minute = ""

    def _deliver(self, v: ActionView, occ: Occurrence, now: datetime) -> None:
        """Shows one claimed occurrence and records how it was delivered."""
        p = occurrence_say(v, v.schedule, occ.id, occ.rings)
        kind = alert_kind(v.type, v.schedule)
        nudge_id = f"occ-{occ.id}-r{occ.rings}" if kind == "alarm" else f"occ-{occ.id}"
        if kind == "alarm":
            if occ.rings == 1:
                self._fx.notify("⏰ " + v.title, "Alarm from Buddy")  # the overlay plays the alarm clip
            self._fx.say({**p, "notified": True})
            self._service.deliveries.record(occ.id, "scene", nudge_id, now)
            return
        if p.get("scene"):
            self._fx.say(p)
            self._service.deliveries.record(occ.id, "scene", nudge_id, now)
            return
        if kind == "interval":
            self._fx.say({**p, "text": f"Time to {_lower(v.title)}! 🔁"})
            self._service.deliveries.record(occ.id, "bubble", nudge_id, now)
            return
        self._fx.notify(reminder_line(p), v.notes or "Reminder from Buddy")
        self._fx.say({**p, "text": f"Reminder: {v.title}", "notified": True})
        self._service.deliveries.record(occ.id, "notification", nudge_id, now)
        self._service.deliveries.record(occ.id, "bubble", nudge_id, now)

    def _missed_say(self, titles: list[str], now: datetime) -> dict[str, object]:
        """One note for everything missed while the app was away, instead of a burst of stale alerts."""
        listing = f"“{titles[0]}”" if len(titles) == 1 else f"{len(titles)} reminders ({', '.join(titles[:3])}{', …' if len(titles) > 3 else ''})"
        return {
            "text": f"While you were away you missed {listing}.",
            "mood": "talk",
            "nudge": {"id": f"missed-{int(now.timestamp() * 1000)}", "kind": "missed", "priority": 1},
            "links": [{"label": "Open list", "route": "/tasks"}],
        }

    def _fire_one(self, occ: Occurrence, now: datetime) -> str | None:
        """Fires one due occurrence, or applies the missed-event policy. Returns a missed title."""
        v = self._service.get(occ.action_id)
        if v is None or v.status != "active" or v.schedule is None or occ.fire_at is None:
            return None
        # the late check is for first alerts only; an alarm ringing again is never "late"
        if occ.state != "ringing":
            d = missed_decision(missed_rule(v.type, v.schedule), parse_iso(occ.fire_at), now)
            if d == "skip":
                self._service.resolve_occurrence(occ.id, OccEvent("skip"), now)
                return None
            if d == "missed":
                self._service.resolve_occurrence(occ.id, OccEvent("missed"), now)
                return v.title if self._service.deliveries.record(occ.id, "missed", f"missed-{occ.id}", now) else None
        t = transition(OccContext(v.type, v.schedule), occ, OccEvent("fire"), now)
        # the compare-and-swap: another writer that got here first wins, this one does nothing
        if t is None or not self._service.occurrences.apply_transition(occ, t, now):
            return None
        fired = Occurrence(**{**occ.__dict__, "state": t.state, "rings": t.rings if t.rings is not None else occ.rings})
        self._deliver(v, fired, now)
        return None

    def tick(self, now: datetime | None = None) -> None:
        now = now or self._clock.now()
        for v in self._service.list_views("open", limit=10_000):
            self._service.ensure_next(v.id, now)
        for occ in self._service.occurrences.stale_firing(now - EXPIRE):
            self._service.resolve_occurrence(occ.id, OccEvent("expire"), now)
        missed: list[str] = []
        for occ in self._service.occurrences.due(now):
            title = self._fire_one(occ, now)
            if title:
                missed.append(title)
        if missed:
            self._fx.say(self._missed_say(missed, now))
        for v in self._service.overdue():
            # once per occurrence, across restarts: the delivery row is the memory
            if v.next is not None and self._service.deliveries.record(v.next.id, "overdue", f"overdue-{v.next.id}", now):
                self._fx.publish(BuddyEvent("task.overdue", {"task": view_dict(v)}, to_iso(now)))
        self._evening_checkin(now)
        # the time.daily trigger, once per minute (was main.ts's job)
        hm = now.astimezone().strftime("%H:%M")
        if hm != self._last_minute:
            self._last_minute = hm
            self._fx.publish(BuddyEvent("time.daily", {"time": hm, "hour": now.astimezone().hour}, to_iso(now)))

    def _evening_checkin(self, now: datetime) -> None:
        """Once a day between 19:00 and 21:59 — asks how the day went (ported from main.ts)."""
        from buddy import container
        from buddy.domain.habits.streaks import day_key

        local = now.astimezone()
        if not (19 <= local.hour < 22):
            return
        c = container.get()
        try:
            if int(c.config.get("proactivity_hours") or 0) <= 0:
                return
        except ValueError:
            return
        today = day_key(now)
        if c.config.get("last_checkin") == today:
            return
        c.config.set("last_checkin", today)
        self._fx.say(
            {
                "text": c.chat.evening_checkin(),
                "mood": "talk",
                "reply": True,
                "nudge": {"id": f"checkin-{today}", "kind": "checkin", "priority": 2},
            }
        )

    def run_tick(self, now: datetime | None = None) -> bool:
        """One guarded tick (the API's /system/tick and tests share the guard)."""
        if self._running:
            return False
        self._running = True
        try:
            self.tick(now)
        finally:
            self._running = False
        return True

    def seconds_until_next(self, now: datetime | None = None) -> float:
        """How long to sleep: until the next alert is due, but never more than a tick and never a busy loop."""
        now = now or self._clock.now()
        nxt = self._service.occurrences.next_fire_at(now)
        if nxt is None:
            return TICK_SECONDS
        return min(TICK_SECONDS, max(0.5, (nxt - now).total_seconds() + WAKE_MARGIN))

    async def run_forever(self) -> None:
        """Ticks never overlap: each sleep starts after the previous tick finished. A tick is every 20 s, sooner when an alert
        is due before that ("alarm in 30 seconds" rings on time), and right away when something is created."""
        loop = asyncio.get_running_loop()
        wake = asyncio.Event()

        def on_event(e: BuddyEvent) -> None:
            if e.type == "task.created":
                loop.call_soon_threadsafe(wake.set)  # events come from request threads

        unsubscribe = self._bus.subscribe(on_event)
        try:
            while True:
                try:
                    await asyncio.to_thread(self.run_tick)
                except Exception as e:
                    log("server", level="error", where="scheduler", error=repr(e))
                wake.clear()  # before reading the next due time, so a creation in between is not lost
                try:
                    delay = await asyncio.to_thread(self.seconds_until_next)
                except Exception as e:
                    log("server", level="error", where="scheduler", error=repr(e))
                    delay = TICK_SECONDS
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(wake.wait(), timeout=delay)
        finally:
            unsubscribe()
