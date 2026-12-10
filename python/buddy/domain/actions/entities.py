"""The action system's domain objects: an Action says what, its Schedule says when,
each Occurrence is one due moment. Plain frozen dataclasses — all state changes go
through the lifecycle/plan functions and are applied by the repositories, so an
entity can never drift from what the database allows."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Literal

ActionType = Literal["task", "reminder", "alarm"]
ActionStatus = Literal["active", "paused", "done"]
AlertStyle = Literal["swing", "walk", "random", "bubble"]
MissedPolicy = Literal["skip", "notify_once", "fire_if_recent"]
RepeatFreq = Literal["daily", "weekly", "monthly", "yearly"]
Weekday = Literal["MO", "TU", "WE", "TH", "FR", "SA", "SU"]
OccurrenceState = Literal["pending", "firing", "ringing", "snoozed", "done", "dismissed", "skipped", "missed"]

WEEKDAYS: tuple[Weekday, ...] = ("MO", "TU", "WE", "TH", "FR", "SA", "SU")
WORKDAYS: tuple[Weekday, ...] = ("MO", "TU", "WE", "TH", "FR")


@dataclass(frozen=True)
class OnceSchedule:
    """Due once, at `at` (ISO)."""

    at: str
    lead_min: int | None
    snooze_min: int | None = None
    missed_policy: MissedPolicy | None = None
    kind: Literal["once"] = "once"


@dataclass(frozen=True)
class RepeatSchedule:
    """Calendar repeat at a local wall-clock time, so "every day at 09:00" survives DST."""

    at: str  # the first due moment; its local date anchors "every 2 weeks" / "monthly on the 31st"
    local_time: str  # "HH:mm"
    freq: RepeatFreq
    every: int
    byday: tuple[Weekday, ...]
    until_at: str | None
    lead_min: int | None
    snooze_min: int | None = None
    missed_policy: MissedPolicy | None = None
    kind: Literal["repeat"] = "repeat"


@dataclass(frozen=True)
class IntervalSchedule:
    """Every N minutes, optionally only inside active hours (may wrap midnight)."""

    every_min: int
    active_start: str | None
    active_end: str | None
    lead_min: int | None = 0
    snooze_min: int | None = None
    missed_policy: MissedPolicy | None = None
    kind: Literal["interval"] = "interval"


Schedule = OnceSchedule | RepeatSchedule | IntervalSchedule


@dataclass(frozen=True)
class Occurrence:
    id: int
    action_id: int
    scheduled_for: str  # with action_id this is the occurrence's identity (UNIQUE)
    fire_at: str | None
    state: OccurrenceState
    rings: int
    fired_at: str | None
    resolved_at: str | None


@dataclass(frozen=True)
class Action:
    id: int
    type: ActionType
    title: str
    notes: str
    tags: str
    priority: int
    emoji: str | None
    alert_style: AlertStyle | None
    status: ActionStatus
    created_at: str
    completed_at: str | None
    updated_at: str | None


@dataclass(frozen=True)
class ActionView(Action):
    """An action with its schedule and the occurrence that is open now (or next)."""

    schedule: Schedule | None = None
    next: Occurrence | None = None


@dataclass(frozen=True)
class ActionInput:
    """Everything needed to create or fully replace an action."""

    type: ActionType
    title: str
    schedule: Schedule | None
    notes: str = ""
    tags: str = ""
    priority: int = 2
    emoji: str | None = None
    alert_style: AlertStyle | None = None


__all__ = [
    "WEEKDAYS",
    "WORKDAYS",
    "Action",
    "ActionInput",
    "ActionStatus",
    "ActionType",
    "ActionView",
    "AlertStyle",
    "IntervalSchedule",
    "MissedPolicy",
    "Occurrence",
    "OccurrenceState",
    "OnceSchedule",
    "RepeatFreq",
    "RepeatSchedule",
    "Schedule",
    "Weekday",
    "field",
    "replace",
]
