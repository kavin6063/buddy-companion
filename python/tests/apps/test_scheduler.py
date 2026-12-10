"""Ported from tests/backend/actions/scheduler.test.ts, against the real service +
in-memory database, with a recording Fx instead of the hub."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta

import pytest

from buddy.apps.actions.scheduler import EXPIRE, TICK_SECONDS, Scheduler
from buddy.apps.actions.service import ActionsService
from buddy.clock import FrozenClock, local, to_iso
from buddy.domain.actions.entities import ActionInput
from buddy.domain.actions.input_ import parse_rule, schedule_at, schedule_every
from buddy.domain.actions.lifecycle import Alarm, OccEvent
from buddy.events import BuddyEvent, EventBus

T0 = local(2026, 10, 24, 10)


def later(minutes: float) -> datetime:
    return T0 + timedelta(minutes=minutes)


class RecordingFx:
    def __init__(self) -> None:
        self.said: list[dict[str, object]] = []
        self.notified: list[str] = []
        self.events: list[BuddyEvent] = []

    def say(self, payload: dict[str, object]) -> None:
        self.said.append(payload)

    def notify(self, title: str, body: str) -> None:
        self.notified.append(title)

    def publish(self, event: BuddyEvent) -> None:
        self.events.append(event)


@pytest.fixture
def fx() -> RecordingFx:
    return RecordingFx()


@pytest.fixture
def scheduler(service: ActionsService, bus: EventBus, fx: RecordingFx, clock: FrozenClock) -> Scheduler:
    return Scheduler(service, bus, fx, clock)


def tick_at(scheduler: Scheduler, clock: FrozenClock, at: datetime) -> None:
    clock.set(at)
    scheduler.run_tick(at)


class TestFiring:
    def test_fires_a_due_reminder_once(self, service: ActionsService, scheduler: Scheduler, clock: FrozenClock, fx: RecordingFx) -> None:
        service.create(ActionInput("reminder", "Call mom", schedule_at(later(5), None, 0)))
        tick_at(scheduler, clock, later(4))
        assert fx.said == []
        tick_at(scheduler, clock, later(5))
        tick_at(scheduler, clock, later(6))
        assert [s["text"] for s in fx.said] == ["Reminder: Call mom"]
        nudge = fx.said[0]["nudge"]
        assert isinstance(nudge, dict) and str(nudge["id"]).startswith("occ-") and nudge["priority"] == 0

    def test_alarm_rings_notifies_once_and_finishes_when_ignored(self, service: ActionsService, scheduler: Scheduler, clock: FrozenClock, fx: RecordingFx) -> None:
        a = service.create(ActionInput("alarm", "Wake up", schedule_at(later(0), None, 0), alert_style="swing"))
        for i in range(Alarm.max_rings + 2):
            tick_at(scheduler, clock, later(i * Alarm.repeat_min + 0.5))
        assert len(fx.said) == Alarm.max_rings
        assert len({str(s["nudge"]["id"]) for s in fx.said if isinstance(s["nudge"], dict)}) == Alarm.max_rings  # type: ignore[index]
        assert len(fx.notified) == 1
        tick_at(scheduler, clock, later(Alarm.max_rings * Alarm.repeat_min) + EXPIRE + timedelta(minutes=1))
        after = service.get(a.id)
        assert after is not None and after.status == "done"

    def test_stopping_a_repeating_alarm_schedules_tomorrows(self, service: ActionsService, scheduler: Scheduler, clock: FrozenClock, fx: RecordingFx) -> None:
        service.create(ActionInput("alarm", "Gym", schedule_at(later(0), parse_rule("FREQ=DAILY"), 0)))
        tick_at(scheduler, clock, later(1))
        occ_id = int(str(fx.said[0]["occurrenceId"]))
        clock.set(later(2))
        after = service.resolve_occurrence(occ_id, OccEvent("done"))
        assert after is not None and after.next is not None
        assert after.next.scheduled_for == to_iso(local(2026, 10, 25, 10))
        assert after.status == "active"


class TestMissedAfterRestart:
    def test_stale_alarm_becomes_one_missed_note(self, service: ActionsService, scheduler: Scheduler, clock: FrozenClock, fx: RecordingFx) -> None:
        service.create(ActionInput("alarm", "Wake up", schedule_at(later(0), None, 0)))
        service.create(ActionInput("reminder", "Stretch", schedule_at(later(10), None, 0)))
        tick_at(scheduler, clock, later(180))
        assert len(fx.said) == 1
        assert "missed 2 reminders" in str(fx.said[0]["text"])
        tick_at(scheduler, clock, later(181))
        assert len(fx.said) == 1

    def test_late_task_alerts_once_daily_repeat_returns_as_one_slot(self, service: ActionsService, scheduler: Scheduler, clock: FrozenClock, fx: RecordingFx) -> None:
        service.create(ActionInput("task", "Report", schedule_at(later(0), None, 0)))
        service.create(ActionInput("task", "Standup", schedule_at(later(0), parse_rule("FREQ=DAILY"), 0)))
        tick_at(scheduler, clock, local(2026, 10, 28, 10, 30))
        assert sorted(str(s["text"]) for s in fx.said) == ["Reminder: Report", "Reminder: Standup"]
        standup = next(v for v in service.list_views() if v.title == "Standup")
        assert standup.next is not None and standup.next.scheduled_for == to_iso(local(2026, 10, 28, 10))


class TestIntervals:
    def test_ignored_interval_moves_on_done_logs_water(self, service: ActionsService, scheduler: Scheduler, clock: FrozenClock, fx: RecordingFx) -> None:
        w = service.create(ActionInput("reminder", "Drink water", schedule_every(30, None), emoji="obj:bottle"))
        tick_at(scheduler, clock, later(30))
        assert len(fx.said) == 1
        tick_at(scheduler, clock, later(30) + EXPIRE + timedelta(minutes=1))
        v = service.get(w.id)
        assert v is not None and v.next is not None and v.next.state == "pending"
        from buddy.clock import parse_iso

        fire_at = parse_iso(v.next.fire_at or "")
        tick_at(scheduler, clock, fire_at)
        assert len(fx.said) == 2
        clock.set(fire_at)
        service.resolve_occurrence(int(str(fx.said[1]["occurrenceId"])), OccEvent("done"))
        assert service.water_count_today() == 1

    def test_pausing_stops_resuming_counts_from_now(self, service: ActionsService, scheduler: Scheduler, clock: FrozenClock, fx: RecordingFx) -> None:
        s = service.create(ActionInput("reminder", "Stretch", schedule_every(60, None)))
        clock.set(later(10))
        service.set_paused(s.id, True)
        tick_at(scheduler, clock, later(120))
        assert fx.said == []
        clock.set(later(200))
        resumed = service.set_paused(s.id, False)
        assert resumed is not None and resumed.next is not None
        assert resumed.next.scheduled_for == to_iso(later(260))


class TestOverdue:
    def test_announced_once_per_occurrence_across_restarts(self, service: ActionsService, scheduler: Scheduler, clock: FrozenClock, fx: RecordingFx) -> None:
        service.create(ActionInput("task", "Taxes", schedule_at(later(0), None, None)))
        tick_at(scheduler, clock, later(5))
        tick_at(scheduler, clock, later(6))
        overdue = [e for e in fx.events if e.type == "task.overdue"]
        assert len(overdue) == 1
        assert fx.said == []  # "don't remind" means no alert, only the overdue event


def test_time_daily_fires_once_per_minute(scheduler: Scheduler, clock: FrozenClock, fx: RecordingFx) -> None:
    tick_at(scheduler, clock, later(0.1))
    tick_at(scheduler, clock, later(0.2))
    tick_at(scheduler, clock, later(1.1))
    assert [e.type for e in fx.events].count("time.daily") == 2


class TestWaking:
    """The tick is every 20 s, but an alert due sooner is not made to wait for it."""

    def test_sleeps_until_the_next_alert_but_never_more_than_a_tick(self, service: ActionsService, scheduler: Scheduler, clock: FrozenClock) -> None:
        assert scheduler.seconds_until_next() == TICK_SECONDS  # nothing waiting
        service.create(ActionInput("alarm", "Wake up", schedule_at(clock.now() + timedelta(hours=2), None, 0)))
        assert scheduler.seconds_until_next() == TICK_SECONDS  # far away
        service.create(ActionInput("alarm", "Soon", schedule_at(clock.now() + timedelta(seconds=7), None, 0)))
        assert 7 < scheduler.seconds_until_next() <= 7.5

    def test_an_alarm_due_in_a_moment_does_not_make_a_busy_loop(self, service: ActionsService, scheduler: Scheduler, clock: FrozenClock) -> None:
        service.create(ActionInput("alarm", "Now-ish", schedule_at(clock.now() + timedelta(milliseconds=50), None, 0)))
        assert scheduler.seconds_until_next() >= 0.5

    async def test_creating_something_wakes_the_scheduler_at_once(self, service: ActionsService, scheduler: Scheduler, bus: EventBus) -> None:
        ticks: list[int] = []
        real = scheduler.run_tick
        scheduler.run_tick = lambda now=None: ticks.append(1) or real(now)  # type: ignore[method-assign, func-returns-value]
        task = asyncio.create_task(scheduler.run_forever())
        try:
            for _ in range(50):
                await asyncio.sleep(0.02)
                if ticks:
                    break
            assert len(ticks) == 1
            service.create(ActionInput("task", "Anything", None))  # publishes task.created from this thread
            for _ in range(100):
                await asyncio.sleep(0.02)
                if len(ticks) > 1:
                    break
            assert len(ticks) == 2  # long before the 20 s sleep would have ended
        finally:
            task.cancel()
