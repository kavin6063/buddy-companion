"""Which occurrence an action needs next. Pure: the service applies the plan with
INSERT OR IGNORE, so running it twice (two ticks, two writers) can never create a
second copy of the same due moment."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from buddy.clock import parse_iso
from buddy.domain.actions.entities import ActionStatus, ActionType, IntervalSchedule, Occurrence, OnceSchedule, RepeatSchedule, Schedule
from buddy.domain.actions.schedule import fire_at_for, next_interval_due, next_repeat_due


@dataclass(frozen=True)
class Creation:
    scheduled_for: datetime
    fire_at: datetime | None


@dataclass(frozen=True)
class NextPlan:
    create: Creation | None = None
    # the open occurrence belongs to a slot superseded by a newer one: close it as missed
    close_stale: bool = False
    # nothing is left to schedule: the action is finished
    finish: bool = False


NOTHING = NextPlan()


@dataclass(frozen=True)
class PlanInput:
    type: ActionType
    status: ActionStatus
    schedule: Schedule | None
    open: Occurrence | None  # still waiting (alert, answer or, for tasks, doing it)
    last: Occurrence | None  # the most recent occurrence of any state


def plan_next(p: PlanInput, now: datetime, *, from_now: bool = False) -> NextPlan:
    """`from_now`: an interval restarting (resumed, edited) counts its next one from now, not the last answer."""
    s = p.schedule
    if p.status != "active" or s is None:
        return NOTHING
    if isinstance(s, OnceSchedule):
        # a new `at` (the action was edited) is a new due moment, even when older occurrences exist
        if p.open is None and (p.last is None or p.last.scheduled_for != s.at):
            due = parse_iso(s.at)
            return NextPlan(create=Creation(due, fire_at_for(s, due)))
        # a one-off reminder or alarm that has been answered is over; a task stays until it's ticked off
        if p.open is None and p.type != "task":
            return NextPlan(finish=True)
        return NOTHING
    if isinstance(s, RepeatSchedule):
        if p.open is not None:
            if parse_iso(p.open.scheduled_for) >= now:
                return NOTHING
            # still open past its slot: once the next slot has come too, that one takes over
            rollover = next_repeat_due(s, parse_iso(p.open.scheduled_for), now)
            if rollover is not None and rollover <= now:
                return NextPlan(create=Creation(rollover, fire_at_for(s, rollover)), close_stale=True)
            return NOTHING
        upcoming = next_repeat_due(s, parse_iso(p.last.scheduled_for) if p.last else None, now)
        if upcoming is None:
            return NextPlan(finish=True)
        return NextPlan(create=Creation(upcoming, fire_at_for(s, upcoming)))
    if isinstance(s, IntervalSchedule):
        if p.open is not None:
            return NOTHING
        answered = parse_iso(p.last.resolved_at or p.last.fired_at or p.last.scheduled_for) if p.last else None
        base = now if answered is None or from_now else answered
        due = next_interval_due(s, base, now)
        # the same due moment can't be used twice (it's the occurrence's identity)
        if p.last is not None and due <= parse_iso(p.last.scheduled_for):
            due = parse_iso(p.last.scheduled_for) + timedelta(seconds=1)
        return NextPlan(create=Creation(due, due))
    return NOTHING
