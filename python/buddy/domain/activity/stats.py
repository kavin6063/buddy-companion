"""Totals, streaks and heat levels for the activity heatmap."""

from __future__ import annotations

import statistics
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Final

# With fewer active days than this there is no spread to take quartiles of: use fixed buckets instead.
MIN_DAYS_FOR_QUARTILES: Final = 7
FIXED_THRESHOLDS: Final = (30 * 60, 2 * 3600, 4 * 3600)
Thresholds = tuple[int, int, int]


@dataclass(frozen=True, slots=True)
class ActivityDay:
    """One logical day of use. A day exists once any time was credited to it."""

    day: str
    active_s: int
    coding_s: int
    first_seen_at: int | None = None
    last_seen_at: int | None = None


@dataclass(frozen=True, slots=True)
class Streaks:
    current: int
    longest: int


@dataclass(frozen=True, slots=True)
class Totals:
    active_s: int
    coding_s: int
    days_visited: int
    coding_days: int


def totals(days: Iterable[ActivityDay]) -> Totals:
    rows = list(days)
    return Totals(
        active_s=sum(d.active_s for d in rows),
        coding_s=sum(d.coding_s for d in rows),
        days_visited=sum(1 for d in rows if d.active_s > 0),
        coding_days=sum(1 for d in rows if d.coding_s > 0),
    )


def _before(day: str) -> str:
    return (date.fromisoformat(day) - timedelta(days=1)).isoformat()


def streaks(visited: Iterable[str], today: str) -> Streaks:
    """Consecutive visited days. The current streak runs through today, or through yesterday while today has not been visited
    yet (so it only breaks once a whole day passes without a visit, like the habit streaks)."""
    days = set(visited)
    longest = run = 0
    prev: str | None = None
    for d in sorted(days):
        run = run + 1 if prev is not None and _before(d) == prev else 1
        longest = max(longest, run)
        prev = d
    cursor = today if today in days else _before(today)
    current = 0
    while cursor in days:
        current += 1
        cursor = _before(cursor)
    return Streaks(current=current, longest=longest)


def heat_thresholds(seconds: Sequence[int]) -> Thresholds:
    """The three seconds-per-day cut points between the four heat levels, from quartiles of the user's own active days (so the
    shades keep their contrast whether Buddy runs an hour a day or ten). Fixed buckets until there are enough days."""
    active = sorted(s for s in seconds if s > 0)
    if len(active) < MIN_DAYS_FOR_QUARTILES:
        return FIXED_THRESHOLDS
    q1, q2, q3 = (round(q) for q in statistics.quantiles(active, n=4, method="inclusive"))
    t1 = max(q1, 1)
    t2 = max(q2, t1 + 1)
    t3 = max(q3, t2 + 1)
    return t1, t2, t3


def level_for(seconds: int, thresholds: Thresholds) -> int:
    """0 for a day with no time, then 1 (lightest: visited) to 4 (brightest)."""
    if seconds <= 0:
        return 0
    return 1 + sum(seconds > t for t in thresholds)
