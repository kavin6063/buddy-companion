"""Habit streak maths, ported from db/models/habits.ts (same period keys and rules)."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Literal

HabitFrequency = Literal["daily", "weekly"]


def day_key(d: datetime) -> str:
    local = d.astimezone()
    return f"{local.year:04d}-{local.month:02d}-{local.day:02d}"


def week_key(d: datetime) -> str:
    """Monday-based week key (local time)."""
    local = d.astimezone()
    monday = local - timedelta(days=local.weekday())
    return day_key(monday)


def period_key(d: datetime, f: HabitFrequency) -> str:
    return week_key(d) if f == "weekly" else day_key(d)


def _prev_period(d: datetime, f: HabitFrequency) -> datetime:
    return d - timedelta(days=7 if f == "weekly" else 1)


def compute_streak(logs: list[datetime], f: HabitFrequency, target: int, now: datetime) -> int:
    """Consecutive periods (ending now) meeting the target. The current period counts only
    once it's met, so an unfinished "today" doesn't break yesterday's streak."""
    counts: dict[str, int] = {}
    for log in logs:
        k = period_key(log, f)
        counts[k] = counts.get(k, 0) + 1

    def met(d: datetime) -> bool:
        return counts.get(period_key(d, f), 0) >= target

    cursor = now if met(now) else _prev_period(now, f)
    streak = 0
    while met(cursor):
        streak += 1
        cursor = _prev_period(cursor, f)
    return streak


def best_hour(logs: list[datetime]) -> int | None:
    """Most common hour of completion — the best time to suggest for a habit."""
    if not logs:
        return None
    hours = [0] * 24
    for log in logs:
        hours[log.astimezone().hour] += 1
    return hours.index(max(hours))
