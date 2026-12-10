"""Port of tests/backend/mood/stats.test.ts."""

from collections.abc import Callable
from datetime import date, timedelta

import pytest

from buddy.clock import local, to_iso
from buddy.domain.mood.stats import (
    DayPoint,
    InsightNegative,
    InsightNone,
    InsightPositive,
    InsightProgress,
    WeeklyAverage,
    insight,
    ranks,
    show_support_hint,
    spearman,
    tasks_per_day,
    weekly_average,
)

DAY = 86_400_000


def days(n: int, score: Callable[[int], int], tasks: Callable[[int], int]) -> list[DayPoint]:
    return [DayPoint(day=(date(2026, 10, 1) + timedelta(days=i)).isoformat(), score=score(i), tasks=tasks(i)) for i in range(n)]


def test_1_for_perfectly_increasing_minus_1_for_decreasing_none_for_a_constant_series() -> None:
    assert spearman([1, 2, 3, 4], [10, 20, 30, 40]) == 1
    assert spearman([1, 2, 3, 4], [40, 30, 20, 10]) == -1
    assert spearman([3, 3, 3], [1, 2, 3]) is None
    assert spearman([1], [1]) is None


def test_averages_ranks_for_ties_known_fixture() -> None:
    assert ranks([10, 20, 20, 30]) == [1, 2.5, 2.5, 4]
    assert spearman([1, 2, 2, 3], [1, 2, 3, 4]) == pytest.approx(0.9487, abs=5e-4)


def test_13_paired_days_with_a_strong_pattern_give_a_progress_hint_14_an_insight() -> None:
    assert insight(days(13, lambda i: 1 + i % 5, lambda i: i % 5)) == InsightProgress(have=13, need=14)
    assert insight(days(14, lambda i: 1 + i % 5, lambda i: i % 5)) == InsightPositive()
    assert insight(days(14, lambda i: 5 - i % 5, lambda i: i % 5)) == InsightNegative()


def test_no_insight_with_the_same_score_every_day_or_a_weak_pattern() -> None:
    assert insight(days(20, lambda _: 3, lambda i: i)) == InsightNone()
    assert insight(days(20, lambda i: [1, 5, 2, 4, 3][i % 5], lambda i: [4, 2, 3, 5, 1][i % 5])) == InsightNone()


def test_counts_tasks_per_logical_day() -> None:
    m = tasks_per_day([to_iso(local(2026, 10, 27, 12)), to_iso(local(2026, 10, 28, 2)), to_iso(local(2026, 10, 28, 9))])
    assert m.get("2026-10-27") == 2
    assert m.get("2026-10-28") == 1


def test_counts_tasks_per_logical_day_across_a_dst_change(ny_tz: None) -> None:
    # 1 Nov 2026 is the US fall-back night: 02:30 local still belongs to 31 Oct
    m = tasks_per_day([to_iso(local(2026, 11, 1, 2, 30)), to_iso(local(2026, 11, 1, 5))])
    assert m == {"2026-10-31": 1, "2026-11-01": 1}


def test_weekly_average_needs_4_entries_a_week_and_compares_with_the_week_before() -> None:
    pts = days(14, lambda i: 2 if i < 7 else 4, lambda _: 0)
    assert weekly_average(pts, "2026-10-14") == WeeklyAverage(avg=4, delta=2)
    assert weekly_average(pts[:9], "2026-10-14") is None


def test_the_support_hint_needs_5_low_days_of_the_last_7_and_waits_14_days_between_showings() -> None:
    heavy = days(7, lambda i: 4 if i == 2 else 2, lambda _: 0)
    assert show_support_hint(heavy, None, 0) is True
    assert show_support_hint(heavy, 0, 13 * DAY) is False
    assert show_support_hint(heavy, 0, 15 * DAY) is True
    assert show_support_hint(days(7, lambda i: 2 if i < 4 else 4, lambda _: 0), None, 0) is False
