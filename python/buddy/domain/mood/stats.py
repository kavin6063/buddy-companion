"""Honest insights (PRD Tier 2 §5.7-5.8): Spearman rank correlation between mood and tasks completed, shown only
with enough data, worded as tendencies. Pure.

Port of src/backend/mood/stats.ts.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Final, Literal

from buddy.clock import parse_iso
from buddy.domain.lines.ambient import logical_day_key


@dataclass(frozen=True, slots=True)
class _Insight:
    min_days: int = 14
    min_rho: float = 0.3
    week_min_entries: int = 4
    support_low_days: int = 5
    support_window: int = 7
    support_every_ms: int = 14 * 86_400_000


INSIGHT: Final = _Insight()


def ranks(a: Sequence[float]) -> list[float]:
    """1-based ranks; ties share the average of the ranks they span."""
    idx = sorted(((v, i) for i, v in enumerate(a)), key=lambda t: t[0])
    r = [0.0] * len(a)
    i = 0
    while i < len(idx):
        j = i
        while j + 1 < len(idx) and idx[j + 1][0] == idx[i][0]:
            j += 1
        avg = (i + j) / 2 + 1
        for k in range(i, j + 1):
            r[idx[k][1]] = avg
        i = j + 1
    return r


def _pearson(x: Sequence[float], y: Sequence[float]) -> float | None:
    n = len(x)
    mx = sum(x) / n
    my = sum(y) / n
    sxy = sum((a - mx) * (b - my) for a, b in zip(x, y, strict=True))
    sxx = sum((a - mx) ** 2 for a in x)
    syy = sum((b - my) ** 2 for b in y)
    # zero variance => no answer, rather than a misleading 0
    return sxy / math.sqrt(sxx * syy) if sxx > 0 and syy > 0 else None


def spearman(x: Sequence[float], y: Sequence[float]) -> float | None:
    """None with fewer than 2 points, mismatched lengths, or zero variance in either series."""
    if len(x) < 2 or len(x) != len(y):
        return None
    return _pearson(ranks(x), ranks(y))


@dataclass(frozen=True, slots=True)
class DayPoint:
    day: str
    score: int
    tasks: int
    """Tasks completed that logical day (prod_v1)."""


def tasks_per_day(completed_iso: Sequence[str]) -> dict[str, int]:
    """Tasks completed per logical day (04:00 start) from completion timestamps."""
    m: dict[str, int] = {}
    for iso in completed_iso:
        k = logical_day_key(parse_iso(iso))
        m[k] = m.get(k, 0) + 1
    return m


@dataclass(frozen=True, slots=True)
class InsightProgress:
    have: int
    need: int
    kind: Literal["progress"] = "progress"


@dataclass(frozen=True, slots=True)
class InsightNone:
    kind: Literal["none"] = "none"


@dataclass(frozen=True, slots=True)
class InsightPositive:
    kind: Literal["positive"] = "positive"


@dataclass(frozen=True, slots=True)
class InsightNegative:
    kind: Literal["negative"] = "negative"


Insight = InsightProgress | InsightNone | InsightPositive | InsightNegative

INSIGHT_TEXT: Final = {
    "positive": "On days you finish more tasks, you tend to rate your mood higher.",
    "negative": "Your busiest days tend to come with lower mood ratings. Worth noticing.",
    "none": "No clear pattern yet.",
    "disclaimer": "This is just a pattern in your own data.",
}


def insight(points: Sequence[DayPoint]) -> Insight:
    """Only days with a mood entry count (tasks may be 0)."""
    if len(points) < INSIGHT.min_days:
        return InsightProgress(have=len(points), need=INSIGHT.min_days)
    rho = spearman([p.score for p in points], [p.tasks for p in points])
    if rho is None or abs(rho) < INSIGHT.min_rho:
        return InsightNone()
    return InsightPositive() if rho > 0 else InsightNegative()


@dataclass(frozen=True, slots=True)
class WeeklyAverage:
    avg: float
    delta: float | None
    """Change versus the week before, or None when that week has too few entries."""


def _day_index(k: str, today: date) -> int | None:
    """Days from `today` to the "YYYY-MM-DD" key; None for a malformed key (JS Date.parse → NaN never matches)."""
    try:
        return (date.fromisoformat(k) - today).days
    except ValueError:
        return None


def weekly_average(points: Sequence[DayPoint], today_key: str) -> WeeklyAverage | None:
    """This week's average and the change versus the week before, only when each has ≥ 4 entries."""
    try:
        today = date.fromisoformat(today_key)
    except ValueError:
        return None
    this_week: list[DayPoint] = []
    last_week: list[DayPoint] = []
    for p in points:
        d = _day_index(p.day, today)
        if d is None:
            continue
        if -7 < d <= 0:
            this_week.append(p)
        elif -14 < d <= -7:
            last_week.append(p)
    if len(this_week) < INSIGHT.week_min_entries:
        return None

    def avg(ps: list[DayPoint]) -> float:
        return sum(p.score for p in ps) / len(ps)

    a = avg(this_week)
    return WeeklyAverage(avg=a, delta=a - avg(last_week) if len(last_week) >= INSIGHT.week_min_entries else None)


def show_support_hint(points: Sequence[DayPoint], last_shown_ms: int | None, now_ms: int) -> bool:
    """The panel-only support hint: ≤ 2 on at least 5 of the last 7 logged days, and not within 14 days of the
    last one."""
    if last_shown_ms is not None and now_ms - last_shown_ms < INSIGHT.support_every_ms:
        return False
    last7 = list(points)[-INSIGHT.support_window :]
    low = sum(1 for p in last7 if p.score <= 2)
    return len(last7) >= INSIGHT.support_low_days and low >= INSIGHT.support_low_days
