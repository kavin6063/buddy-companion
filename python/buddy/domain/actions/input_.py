"""Building schedules: the one place the form, the chat and imports turn
"when + repeat" into a Schedule, plus the one RRULE-body parser."""

from __future__ import annotations

from datetime import datetime

from buddy.clock import parse_iso, to_iso
from buddy.domain.actions.entities import (
    WEEKDAYS,
    ActionView,
    IntervalSchedule,
    OnceSchedule,
    RepeatFreq,
    RepeatSchedule,
    Schedule,
    Weekday,
)
from buddy.domain.actions.schedule import clock_of

_FREQS: dict[str, RepeatFreq] = {"DAILY": "daily", "WEEKLY": "weekly", "MONTHLY": "monthly", "YEARLY": "yearly"}


def _is_weekday(s: str) -> bool:
    return s in WEEKDAYS


class RepeatRule:
    """The calendar part of a repeat: what form chips and the chat's "every monday" both reduce to."""

    def __init__(self, freq: RepeatFreq, every: int, byday: tuple[Weekday, ...]) -> None:
        self.freq = freq
        self.every = every
        self.byday = byday

    def __eq__(self, other: object) -> bool:
        return isinstance(other, RepeatRule) and self.freq == other.freq and self.every == other.every and sorted(self.byday) == sorted(other.byday)

    def __hash__(self) -> int:
        return hash((self.freq, self.every, tuple(sorted(self.byday))))


def parse_rule(rule: str | None) -> RepeatRule | None:
    """An RRULE body ("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR") as a RepeatRule; None for anything it can't express."""
    if not rule:
        return None
    parts: dict[str, str] = {}
    for kv in rule.removeprefix("RRULE:").removeprefix("rrule:").upper().split(";"):
        k, _, v = kv.partition("=")
        parts[k.strip()] = v.strip()
    freq = _FREQS.get(parts.get("FREQ", ""))
    if not freq:
        return None
    try:
        every = max(1, int(parts.get("INTERVAL", "1") or 1))
    except ValueError:
        every = 1
    byday = tuple(d.strip()[-2:] for d in parts.get("BYDAY", "").split(",") if _is_weekday(d.strip()[-2:]))
    return RepeatRule(freq, every, byday if freq == "weekly" else ())  # type: ignore[arg-type]


def rule_text(r: RepeatRule) -> str:
    """A RepeatRule as an RRULE body, for exports; parse_rule reads it back."""
    parts = [f"FREQ={r.freq.upper()}"]
    if r.every > 1:
        parts.append(f"INTERVAL={r.every}")
    if r.byday:
        parts.append(f"BYDAY={','.join(r.byday)}")
    return ";".join(parts)


def schedule_at(due: datetime, repeat: RepeatRule | None, lead_min: int | None, until_at: str | None = None) -> Schedule:
    """Due once at `due`, or repeating from it. Alerts `lead_min` minutes before (None = never alerts)."""
    if repeat is None:
        return OnceSchedule(at=to_iso(due), lead_min=lead_min)
    return RepeatSchedule(
        at=to_iso(due),
        local_time=clock_of(due),
        freq=repeat.freq,
        every=repeat.every,
        byday=repeat.byday,
        until_at=until_at,
        lead_min=lead_min,
    )


def schedule_every(every_min: int, active: tuple[str, str] | None, snooze_min: int | None = None) -> IntervalSchedule:
    """Every `every_min` minutes, optionally only between active (start, end) "HH:mm"."""
    return IntervalSchedule(
        every_min=every_min,
        active_start=active[0] if active else None,
        active_end=active[1] if active else None,
        snooze_min=snooze_min,
    )


def repeat_of(s: Schedule | None) -> RepeatRule | None:
    if isinstance(s, RepeatSchedule):
        return RepeatRule(s.freq, s.every, s.byday)
    return None


def due_of(v: ActionView) -> datetime | None:
    """The due moment of the open/next occurrence."""
    return parse_iso(v.next.scheduled_for) if v.next else None


def is_overdue(v: ActionView, now: datetime) -> bool:
    """A task whose open occurrence is past its due time. Reminders and alarms are never "overdue"."""
    if v.type != "task" or v.status != "active" or v.next is None or v.next.state == "done":
        return False
    return parse_iso(v.next.scheduled_for) < now


def is_interval(v: ActionView) -> bool:
    return isinstance(v.schedule, IntervalSchedule)
