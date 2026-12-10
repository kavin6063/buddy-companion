"""How one occurrence moves when it fires or the user answers it.
Tasks, reminders and alarms share the states but not the rules (a dismissed
task still needs doing). Pure: the occurrences repository applies the result
with a compare-and-swap."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from buddy.clock import to_iso
from buddy.domain.actions.entities import ActionStatus, ActionType, IntervalSchedule, Occurrence, OccurrenceState, RepeatSchedule, Schedule


class Alarm:
    """Undismissed alarms ring again every `repeat_min` minutes, at most `max_rings` times."""

    repeat_min = 2
    max_rings = 5


AlertKind = Literal["reminder", "alarm", "interval"]

# Default "remind me again" minutes, and the short retry when another scene is already up.
SNOOZE_MIN: dict[str, int] = {"reminder": 15, "alarm": 5, "interval": 10, "retry": 2}

# States that still need something: an alert, an answer, or (for tasks) doing it.
OPEN_STATES: tuple[OccurrenceState, ...] = ("pending", "firing", "ringing", "snoozed")

EventType = Literal["fire", "done", "snooze", "dismiss", "pause", "timeout", "expire", "missed", "skip"]


@dataclass(frozen=True)
class OccEvent:
    type: EventType
    minutes: int | None = None


@dataclass(frozen=True)
class OccContext:
    type: ActionType
    schedule: Schedule | None


@dataclass(frozen=True)
class Transition:
    state: OccurrenceState
    fire_at: str | None = None
    set_fire_at: bool = False  # fire_at is only written when this is set (None is a real value)
    rings: int | None = None
    fired: bool = False
    resolved: bool = False
    action: ActionStatus | None = None


def alert_kind(type_: ActionType, schedule: Schedule | None) -> AlertKind:
    if type_ == "alarm":
        return "alarm"
    return "interval" if isinstance(schedule, IntervalSchedule) else "reminder"


def is_open(occ: Occurrence, type_: ActionType) -> bool:
    return occ.state in OPEN_STATES or (type_ == "task" and occ.state == "dismissed")


def _later(now: datetime, minutes: int) -> str:
    return to_iso(now + timedelta(minutes=minutes))


def _finish(ctx: OccContext, state: OccurrenceState) -> Transition:
    """A finished one-off action is done; a series keeps going (the scheduler creates the next occurrence)."""
    one_off = not isinstance(ctx.schedule, RepeatSchedule | IntervalSchedule)
    return Transition(state=state, resolved=True, fire_at=None, set_fire_at=True, action="done" if one_off else None)


def transition(ctx: OccContext, occ: Occurrence, ev: OccEvent, now: datetime) -> Transition | None:
    """The occurrence after `ev`, or None when the event changes nothing in this state."""
    kind = alert_kind(ctx.type, ctx.schedule)
    if not is_open(occ, ctx.type) and ev.type != "done":
        return None
    if occ.state == "done":
        return None
    match ev.type:
        case "fire":
            if kind != "alarm":
                return Transition(state="firing", fired=True, fire_at=None, set_fire_at=True)
            rings = occ.rings + 1
            # the last ring waits for an answer like any other alert; nobody answering then means it was missed
            if rings < Alarm.max_rings:
                return Transition(state="ringing", rings=rings, fired=True, fire_at=_later(now, Alarm.repeat_min), set_fire_at=True)
            return Transition(state="firing", rings=rings, fired=True, fire_at=None, set_fire_at=True)
        case "done":
            t = _finish(ctx, "done")
            # ticking off a task always finishes the task itself, even a one-off without a schedule
            if ctx.type == "task" and ctx.schedule is None:
                return Transition(**{**t.__dict__, "action": "done"})
            return t
        case "snooze":
            minutes = ev.minutes if ev.minutes is not None else (ctx.schedule.snooze_min if ctx.schedule and ctx.schedule.snooze_min else SNOOZE_MIN[kind])
            return Transition(state="snoozed", fire_at=_later(now, minutes), set_fire_at=True, rings=0)
        case "dismiss":
            # a dismissed task is still to do (and can go overdue); a dismissed reminder or alarm is over
            if ctx.type == "task":
                return Transition(state="dismissed", fire_at=None, set_fire_at=True)
            return _finish(ctx, "dismissed")
        case "pause":
            return Transition(state="skipped", resolved=True, fire_at=None, set_fire_at=True, action="paused")
        case "timeout":
            # an ignored alarm keeps ringing by itself; anything else asks again later
            if kind == "alarm":
                return None
            minutes = ctx.schedule.snooze_min if ctx.schedule and ctx.schedule.snooze_min else SNOOZE_MIN[kind]
            return Transition(state="snoozed", fire_at=_later(now, minutes), set_fire_at=True, rings=0)
        case "expire":
            if kind == "interval":
                return _finish(ctx, "skipped")
            if kind == "alarm":
                return _finish(ctx, "missed")
            if ctx.type == "task":
                return Transition(state="dismissed", fire_at=None, set_fire_at=True)
            return _finish(ctx, "dismissed")
        case "missed":
            if ctx.type == "task":
                return Transition(state="dismissed", fire_at=None, set_fire_at=True)
            return _finish(ctx, "missed")
        case "skip":
            return _finish(ctx, "skipped")
