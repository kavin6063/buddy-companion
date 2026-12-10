"""When an action is due: calendar repeats at local wall-clock time, intervals
clamped into active hours. Calendar maths runs on `date` objects (DST cannot
touch it); instants are aware datetimes, localized per moment like JS `Date`."""

from __future__ import annotations

import calendar
from datetime import date, datetime, timedelta

from buddy.clock import parse_iso
from buddy.domain.actions.entities import WEEKDAYS, IntervalSchedule, RepeatSchedule, Schedule, Weekday


def weekday_of(d: date | datetime) -> Weekday:
    return WEEKDAYS[d.weekday()]


def clock_of(dt: datetime) -> str:
    local = dt.astimezone()
    return f"{local.hour:02d}:{local.minute:02d}"


def hm_to_minutes(hm: str) -> int:
    h, _, m = hm.partition(":")
    return (int(h) if h else 0) * 60 + (int(m) if m else 0)


def local_at(day: date, hm: str) -> datetime:
    """`day` at the local wall time "HH:mm". A time skipped by a DST jump lands just after it."""
    m = hm_to_minutes(hm)
    return datetime(day.year, day.month, day.day, m // 60, m % 60).astimezone()


def local_date(dt: datetime) -> date:
    return dt.astimezone().date()


def in_time_range(dt: datetime, start: str, end: str) -> bool:
    """True when `dt` falls inside the "HH:mm" range [start, end); handles ranges wrapping past midnight."""
    local = dt.astimezone()
    n = local.hour * 60 + local.minute
    a, b = hm_to_minutes(start), hm_to_minutes(end)
    if a == b:
        return False
    return a <= n < b if a < b else n >= a or n < b


def next_clock(dt: datetime, hm: str) -> datetime:
    """The next local moment at "HH:mm", strictly after `dt`."""
    day = local_date(dt)
    t = local_at(day, hm)
    return t if t > dt else local_at(day + timedelta(days=1), hm)


def _monday_of(d: date) -> date:
    return d - timedelta(days=d.weekday())


def _days_in(year: int, month: int) -> int:
    return calendar.monthrange(year, month)[1]


def _on_day(s: RepeatSchedule, day: date, anchor: date) -> bool:
    """Does the calendar rule land on this local day?"""
    if day < anchor:
        return False
    every = max(1, s.every)
    if s.freq == "daily":
        return (day - anchor).days % every == 0
    if s.freq == "weekly":
        days = s.byday if s.byday else (weekday_of(anchor),)
        return weekday_of(day) in days and ((_monday_of(day) - _monday_of(anchor)).days // 7) % every == 0
    if s.freq == "monthly":
        months = (day.year - anchor.year) * 12 + day.month - anchor.month
        # "monthly on the 31st" falls on the last day of shorter months
        return months % every == 0 and day.day == min(anchor.day, _days_in(day.year, day.month))
    years = day.year - anchor.year
    return years % every == 0 and day.month == anchor.month and day.day == min(anchor.day, _days_in(day.year, day.month))


# Longest stretch to search for the next slot (a yearly rule every few years still fits).
MAX_SEARCH_DAYS = 366 * 8


def repeat_slot_after(s: RepeatSchedule, after: datetime) -> datetime | None:
    """The first slot of a calendar repeat strictly after `after`, or None once it has ended."""
    anchor_at = parse_iso(s.at)
    anchor = local_date(anchor_at)
    day = local_date(after) if after >= anchor_at else anchor
    for _ in range(MAX_SEARCH_DAYS):
        if _on_day(s, day, anchor):
            t = local_at(day, s.local_time)
            if t > after:
                return None if s.until_at and t > parse_iso(s.until_at) else t
        day += timedelta(days=1)
    return None


def next_repeat_due(s: RepeatSchedule, last: datetime | None, now: datetime) -> datetime | None:
    """The due moment of the next occurrence to create. After a long absence this is the most
    recent slot already passed, never a backlog: the missed policy decides about that one."""
    due = repeat_slot_after(s, last if last else parse_iso(s.at) - timedelta(milliseconds=1))
    for _ in range(MAX_SEARCH_DAYS):
        if due is None:
            return None
        nxt = repeat_slot_after(s, due)
        if nxt is None or nxt > now:
            return due
        due = nxt
    return due


def into_active_hours(t: datetime, active_start: str | None, active_end: str | None) -> datetime:
    """`t` if it's inside the active hours, otherwise the next time they start."""
    if not active_start or not active_end or active_start == active_end:
        return t
    return t if in_time_range(t, active_start, active_end) else next_clock(t, active_start)


def next_interval_due(s: IntervalSchedule, base: datetime, now: datetime) -> datetime:
    """One interval after `base` (the last answer, or now), never in the past."""
    t = max(base + timedelta(minutes=s.every_min), now)
    return into_active_hours(t, s.active_start, s.active_end)


def fire_at_for(s: Schedule, due: datetime) -> datetime | None:
    """When the alert for a due moment fires; None = this schedule never alerts."""
    if s.lead_min is None:
        return None
    return due - timedelta(minutes=s.lead_min)


def minutes_text(minutes: int) -> str:
    """45 → "45 min", 120 → "2 h", 90 → "1 h 30 min"."""
    if minutes < 60:
        return f"{minutes} min"
    return f"{minutes // 60} h" if minutes % 60 == 0 else f"{minutes // 60} h {minutes % 60} min"
