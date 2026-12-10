"""Plain-English labels for schedules and due times — the server-side slice of the
TS describe.ts (the dashboard keeps its own copy for rendering until wave 6)."""

from __future__ import annotations

from datetime import datetime

from buddy.clock import parse_iso
from buddy.domain.actions.entities import WEEKDAYS, IntervalSchedule, OnceSchedule, RepeatSchedule, Schedule, Weekday
from buddy.domain.actions.input_ import RepeatRule, repeat_of
from buddy.domain.actions.schedule import minutes_text, weekday_of

_DAY_NAME: dict[Weekday, str] = {"MO": "Mon", "TU": "Tue", "WE": "Wed", "TH": "Thu", "FR": "Fri", "SA": "Sat", "SU": "Sun"}
_WORKWEEK: tuple[Weekday, ...] = ("MO", "TU", "WE", "TH", "FR")


def _ordinal(n: int) -> str:
    if 11 <= n % 100 <= 13:
        return f"{n}th"
    return f"{n}{ {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th') }"


def _is_workweek(r: RepeatRule) -> bool:
    return r.freq == "weekly" and r.every == 1 and sorted(r.byday) == sorted(_WORKWEEK)


def repeat_label(s: Schedule | None) -> str:
    """ "every day", "weekdays", "every Mon, Wed", "monthly on the 31st"."""
    r = repeat_of(s)
    if r is None or not isinstance(s, RepeatSchedule):
        return ""
    anchor = parse_iso(s.at).astimezone()
    n = r.every
    if r.freq == "daily":
        return "every day" if n == 1 else f"every {n} days"
    if r.freq == "weekly":
        if _is_workweek(r):
            return "weekdays"
        if len(r.byday) == 7:
            return "every day"
        chosen = r.byday if r.byday else (weekday_of(anchor),)
        days = ", ".join(_DAY_NAME[d] for d in WEEKDAYS if d in chosen)
        return f"every {days}" if n == 1 else f"every {n} weeks on {days}"
    if r.freq == "monthly":
        head = "monthly" if n == 1 else f"every {n} months"
        return f"{head} on the {_ordinal(anchor.day)}"
    head = "every year" if n == 1 else f"every {n} years"
    return f"{head} on {anchor.day} {anchor.strftime('%b')}"


def _clock(d: datetime) -> str:
    local = d.astimezone()
    return f"{local.hour:02d}:{local.minute:02d}"


def schedule_label(s: Schedule | None) -> str:
    """One line for a schedule: "every day at 09:00", "every 45 min with active hours"."""
    if s is None:
        return ""
    if isinstance(s, OnceSchedule):
        return _clock(parse_iso(s.at))
    if isinstance(s, RepeatSchedule):
        until = f" until {parse_iso(s.until_at).astimezone().day} {parse_iso(s.until_at).astimezone().strftime('%b')}" if s.until_at else ""
        return f"{repeat_label(s)} at {s.local_time}{until}"
    if isinstance(s, IntervalSchedule):
        hours = f" · {s.active_start}\u2013{s.active_end}" if s.active_start and s.active_end else ""
        return f"every {minutes_text(s.every_min)}{hours}"
    return ""
