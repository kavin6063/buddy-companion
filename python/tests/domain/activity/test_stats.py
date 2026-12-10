"""Totals, streaks and heat levels."""

from __future__ import annotations

from buddy.domain.activity.stats import FIXED_THRESHOLDS, ActivityDay, heat_thresholds, level_for, streaks, totals


def day(d: str, active: int = 600, coding: int = 0) -> ActivityDay:
    return ActivityDay(d, active, coding)


class TestTotals:
    def test_sums_time_and_counts_days_with_any(self) -> None:
        t = totals([day("2026-10-01", 3600, 1800), day("2026-10-02", 600, 0), day("2026-10-03", 0, 0)])
        assert (t.active_s, t.coding_s, t.days_visited, t.coding_days) == (4200, 1800, 2, 1)

    def test_nothing_tracked_yet(self) -> None:
        assert totals([]) == totals(())


class TestStreaks:
    def test_current_streak_counts_back_from_today(self) -> None:
        assert streaks(["2026-10-25", "2026-10-26", "2026-10-27"], "2026-10-27").current == 3

    def test_today_not_visited_yet_keeps_the_streak_through_yesterday(self) -> None:
        s = streaks(["2026-10-25", "2026-10-26"], "2026-10-27")
        assert (s.current, s.longest) == (2, 2)

    def test_a_missed_whole_day_breaks_it(self) -> None:
        assert streaks(["2026-10-24", "2026-10-25"], "2026-10-27").current == 0

    def test_longest_is_found_anywhere_in_the_history(self) -> None:
        s = streaks(["2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04", "2026-10-26", "2026-10-27"], "2026-10-27")
        assert (s.current, s.longest) == (2, 4)

    def test_month_and_year_boundaries_and_leap_days_are_consecutive(self) -> None:
        assert streaks(["2027-12-31", "2028-01-01"], "2028-01-01").current == 2
        assert streaks(["2028-02-28", "2028-02-29", "2028-03-01"], "2028-03-01").longest == 3

    def test_no_days_no_streak(self) -> None:
        assert (streaks([], "2026-10-27").current, streaks([], "2026-10-27").longest) == (0, 0)

    def test_duplicates_and_order_do_not_matter(self) -> None:
        assert streaks(["2026-10-27", "2026-10-26", "2026-10-27"], "2026-10-27").current == 2


class TestHeat:
    def test_few_days_use_fixed_buckets(self) -> None:
        assert heat_thresholds([600, 7200, 0, 0]) == FIXED_THRESHOLDS
        assert heat_thresholds([]) == FIXED_THRESHOLDS

    def test_enough_days_use_quartiles_of_the_active_ones_only(self) -> None:
        values = [0, 0, 0] + [h * 3600 for h in (1, 2, 3, 4, 5, 6, 7, 8)]
        t1, t2, t3 = heat_thresholds(values)
        assert (t1, t2, t3) == (round(2.75 * 3600), round(4.5 * 3600), round(6.25 * 3600))

    def test_thresholds_always_strictly_increase_even_for_identical_days(self) -> None:
        t1, t2, t3 = heat_thresholds([3600] * 10)
        assert 0 < t1 < t2 < t3

    def test_levels_run_from_visited_to_brightest(self) -> None:
        t = (100, 200, 300)
        assert [level_for(s, t) for s in (0, 1, 100, 101, 200, 201, 300, 301, 99999)] == [0, 1, 1, 2, 2, 3, 3, 4, 4]

    def test_any_time_at_all_is_at_least_the_lightest_shade(self) -> None:
        assert level_for(10, FIXED_THRESHOLDS) == 1 and level_for(0, FIXED_THRESHOLDS) == 0 and level_for(-5, FIXED_THRESHOLDS) == 0
