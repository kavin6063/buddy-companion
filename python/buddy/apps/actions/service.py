"""The actions application service: every create, edit and answer goes through
here. It owns the transactions, keeps each action supplied with the occurrence
it needs next, and publishes events only after the transaction committed."""

from __future__ import annotations

from dataclasses import asdict
from datetime import datetime

from buddy.clock import Clock, to_iso
from buddy.domain.actions.entities import ActionInput, ActionStatus, ActionView, IntervalSchedule, Occurrence, Schedule
from buddy.domain.actions.input_ import due_of, is_overdue, schedule_at
from buddy.domain.actions.lifecycle import OccContext, OccEvent, transition
from buddy.domain.actions.plan import PlanInput, plan_next
from buddy.errors import NotFoundError
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.repositories.actions import SqliteActionsRepo, SqliteDeliveriesRepo, SqliteWaterRepo
from buddy.infrastructure.db.repositories.occurrences import SqliteOccurrencesRepo
from buddy.infrastructure.db.repositories.schedules import SqliteSchedulesRepo


def _fields(i: ActionInput) -> dict[str, object]:
    return {
        "type": i.type,
        "title": i.title,
        "notes": i.notes,
        "tags": i.tags,
        "priority": i.priority,
        "emoji": i.emoji,
        "alert_style": i.alert_style,
    }


def _same_schedule(a: Schedule | None, b: Schedule | None) -> bool:
    return (asdict(a) if a else None) == (asdict(b) if b else None)


class ActionsService:
    def __init__(self, db: Database, bus: EventBus, clock: Clock) -> None:
        self._db = db
        self._bus = bus
        self._clock = clock
        self.actions = SqliteActionsRepo(db)
        self.schedules = SqliteSchedulesRepo(db)
        self.occurrences = SqliteOccurrencesRepo(db)
        self.deliveries = SqliteDeliveriesRepo(db)
        self.water = SqliteWaterRepo(db)

    # ---------- reads ----------

    def get(self, action_id: int) -> ActionView | None:
        a = self.actions.get(action_id)
        if a is None:
            return None
        return ActionView(**a.__dict__, schedule=self.schedules.get(action_id), next=self.occurrences.open_for(action_id, a.type))

    def _require(self, action_id: int) -> ActionView:
        v = self.get(action_id)
        if v is None:
            raise NotFoundError(f"action {action_id} not found")
        return v

    def list_views(self, status: str = "open", search: str | None = None, due_before: str | None = None, limit: int = 500) -> list[ActionView]:
        rows = self.actions.list_rows(status, search)
        schedules = self.schedules.all()
        nexts: dict[int, Occurrence] = {}
        for o in self.occurrences.all_open():
            nexts.setdefault(o.action_id, o)
        views = [ActionView(**a.__dict__, schedule=schedules.get(a.id), next=nexts.get(a.id)) for a in rows]
        if due_before:
            views = [v for v in views if v.next is not None and v.next.scheduled_for <= due_before]

        def key(v: ActionView) -> tuple[int, str, int, int]:
            due = due_of(v)
            return (1 if v.status == "done" else 0, to_iso(due) if due else "9999", -v.priority, -v.id)

        return sorted(views, key=key)[:limit]

    def find_by_title(self, title: str) -> ActionView | None:
        a = self.actions.find_by_title(title)
        return self.get(a.id) if a is not None else None

    def find_duplicate(self, title: str, due: str | None = None, interval_min: int | None = None) -> ActionView | None:
        """Open actions that look like the same request: same title and due within a minute, or the same interval."""
        want = "".join(c if c.isalnum() else " " for c in title.lower()).split()
        for v in self.list_views("open"):
            if "".join(c if c.isalnum() else " " for c in v.title.lower()).split() != want:
                continue
            if interval_min:
                if isinstance(v.schedule, IntervalSchedule) and v.schedule.every_min == interval_min:
                    return v
                continue
            v_due = due_of(v)
            if not due or not v_due:
                if not due and not v_due:
                    return v
                continue
            from buddy.clock import parse_iso

            if abs((v_due - parse_iso(due)).total_seconds()) <= 60:
                return v
        return None

    def stats(self) -> dict[str, int]:
        now = self._clock.now()
        start = now.astimezone().replace(hour=0, minute=0, second=0, microsecond=0)
        open_ = self.list_views("open")
        return {
            "open": sum(1 for v in open_ if v.status == "active"),
            "doneToday": self.occurrences.done_count_since(to_iso(start)),
            "overdue": sum(1 for v in open_ if is_overdue(v, now)),
        }

    def overdue(self) -> list[ActionView]:
        now = self._clock.now()
        return [v for v in self.list_views("open") if is_overdue(v, now)]

    def all_tags(self) -> list[str]:
        return self.actions.all_tags()

    def water_count_today(self) -> int:
        start = self._clock.now().astimezone().replace(hour=0, minute=0, second=0, microsecond=0)
        return self.water.count_since(to_iso(start))

    # ---------- planning ----------

    def ensure_next(self, action_id: int, now: datetime | None = None, *, from_now: bool = False) -> None:
        """Makes sure the action has the occurrence it needs next. Idempotent: called on
        create/edit, after every answer, and on every scheduler tick."""
        now = now or self._clock.now()
        a = self.actions.get(action_id)
        if a is None:
            return
        plan = plan_next(
            PlanInput(
                type=a.type,
                status=a.status,
                schedule=self.schedules.get(action_id),
                open=self.occurrences.open_for(action_id, a.type),
                last=self.occurrences.last_for(action_id),
            ),
            now,
            from_now=from_now,
        )
        if plan.close_stale and (open_ := self.occurrences.open_for(action_id, a.type)):
            self.occurrences.close_missed(open_.id, now)
        if plan.create:
            self.occurrences.insert(action_id, to_iso(plan.create.scheduled_for), to_iso(plan.create.fire_at) if plan.create.fire_at else None)
        if plan.finish:
            self.actions.set_status(action_id, "done", to_iso(now))

    # ---------- writes ----------

    def create(self, i: ActionInput, *, status: ActionStatus = "active", silent: bool = False) -> ActionView:
        now = self._clock.now()
        with self._db.tx():
            new_id = self.actions.insert(_fields(i), status, to_iso(now))
            self.schedules.save(new_id, i.schedule)
            self.ensure_next(new_id, now)
            v = self._require(new_id)
        if not silent:
            self._bus.publish(BuddyEvent("task.created", {"task": view_dict(v)}))
        return v

    def update(self, action_id: int, i: ActionInput) -> ActionView:
        now = self._clock.now()
        with self._db.tx():
            old = self._require(action_id)
            self.actions.update_fields(action_id, _fields(i), to_iso(now))
            if not _same_schedule(old.schedule, i.schedule):
                self.occurrences.cancel_open(action_id)
                self.schedules.save(action_id, i.schedule)
                # a finished one-off given a new time is back on
                if old.status == "done" and i.schedule is not None:
                    self.actions.set_status(action_id, "active", to_iso(now))
                self.ensure_next(action_id, now, from_now=True)
            return self._require(action_id)

    def delete(self, action_id: int) -> None:
        with self._db.tx():
            self.occurrences.delete_for(action_id)
            self.schedules.save(action_id, None)
            self.actions.delete(action_id)

    def resolve_occurrence(self, occurrence_id: int, ev: OccEvent, now: datetime | None = None) -> ActionView | None:
        """Answers one occurrence (scene button, bubble, list row, chat). Returns the action afterwards."""
        now = now or self._clock.now()
        completed: ActionView | None = None
        after: ActionView | None = None
        with self._db.tx():
            occ = self.occurrences.get(occurrence_id)
            if occ is None:
                return None
            before = self._require(occ.action_id)
            t = transition(OccContext(before.type, before.schedule), occ, ev, now)
            if t is None or not self.occurrences.apply_transition(occ, t, now):
                return None
            if ev.type != "fire":
                self.deliveries.set_outcome(occ.id, ev.type)
            if t.action is not None:
                self.actions.set_status(before.id, t.action, to_iso(now))
            if ev.type == "done" and isinstance(before.schedule, IntervalSchedule) and before.emoji == "obj:bottle":
                self.water.log(before.id, now)
            self.ensure_next(before.id, now)
            after = self.get(before.id)
            if ev.type == "done":
                completed = after or before
        if completed is not None:
            self._bus.publish(BuddyEvent("task.completed", {"task": view_dict(completed), "next": None}))
        return after

    def complete(self, action_id: int) -> ActionView | None:
        """Ticks an action off: its open occurrence, or (a dateless to-do) the action itself."""
        now = self._clock.now()
        v = self._require(action_id)
        if v.status == "done":
            return v
        if v.next is not None:
            return self.resolve_occurrence(v.next.id, OccEvent("done"), now)
        with self._db.tx():
            self.occurrences.insert(action_id, to_iso(now), None, "done", resolved_at=to_iso(now))
            self.actions.set_status(action_id, "done", to_iso(now))
            after = self._require(action_id)
        self._bus.publish(BuddyEvent("task.completed", {"task": view_dict(after), "next": None}))
        return after

    def reopen(self, action_id: int) -> ActionView | None:
        """Un-ticks a finished action: its last completion is undone."""
        now = self._clock.now()
        with self._db.tx():
            v = self._require(action_id)
            if v.status != "done":
                return v
            last = self.occurrences.latest_done(action_id)
            if last is not None and v.schedule is not None and not isinstance(v.schedule, IntervalSchedule):
                self.occurrences.reopen(last.id)
            elif last is not None and v.schedule is None:
                self.occurrences.delete_one(last.id)
            self.actions.set_status(action_id, "active", to_iso(now))
            self.ensure_next(action_id, now)
            return self.get(action_id)

    def snooze(self, action_id: int, until: datetime) -> ActionView | None:
        """ "Remind me later": snoozes the open occurrence; a dateless to-do gets a one-off reminder instead."""
        now = self._clock.now()
        v = self._require(action_id)
        minutes = max(1, round((until - now).total_seconds() / 60))
        if v.next is not None:
            return self.resolve_occurrence(v.next.id, OccEvent("snooze", minutes), now) or v
        with self._db.tx():
            self.schedules.save(action_id, schedule_at(until, None, 0))
            self.ensure_next(action_id, now)
            return self.get(action_id)

    def set_paused(self, action_id: int, paused: bool) -> ActionView | None:
        now = self._clock.now()
        with self._db.tx():
            self._require(action_id)
            if paused:
                self.occurrences.cancel_open(action_id)
                self.actions.set_status(action_id, "paused", to_iso(now))
            else:
                self.actions.set_status(action_id, "active", to_iso(now))
                self.ensure_next(action_id, now, from_now=True)
            return self.get(action_id)

    def add_reminder(self, action_id: int, at: datetime) -> ActionView | None:
        """Puts a reminder on an existing action ("remind me at 4 about this task")."""
        now = self._clock.now()
        with self._db.tx():
            v = self._require(action_id)
            next_schedule: Schedule = schedule_at(at, None, 0)
            s = v.schedule
            if s is not None and not isinstance(s, IntervalSchedule):
                due = due_of(v) or None
                from buddy.clock import parse_iso

                due = due or parse_iso(s.at)
                if due > at:
                    from dataclasses import replace

                    next_schedule = replace(s, lead_min=round((due - at).total_seconds() / 60))
            self.occurrences.cancel_open(action_id)
            self.schedules.save(action_id, next_schedule)
            self.ensure_next(action_id, now)
            return self.get(action_id)


def view_dict(v: ActionView) -> dict[str, object]:
    """An ActionView as the JSON the frontend and recipe conditions consume."""
    d: dict[str, object] = {k: val for k, val in v.__dict__.items() if k not in ("schedule", "next")}
    d["schedule"] = schedule_dict(v.schedule)
    d["next"] = dict(v.next.__dict__) if v.next else None
    return d


def schedule_dict(s: Schedule | None) -> dict[str, object] | None:
    if s is None:
        return None
    d = dict(asdict(s))
    if "byday" in d:
        d["byday"] = list(d["byday"])
    return d
