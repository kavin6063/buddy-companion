"""What a stretch between two overlay reports is worth."""

from __future__ import annotations

import pytest

from buddy.domain.activity.tracker import IDLE_LIMIT_S, MAX_GAP_S, credit_interval


def test_a_normal_gap_is_credited_in_whole_seconds() -> None:
    assert credit_interval(10.04, visible=True, idle_s=0, coding=False) == (10, 0)
    assert credit_interval(9.6, visible=True, idle_s=5, coding=False) == (10, 0)


def test_coding_counts_on_top_of_active_time() -> None:
    assert credit_interval(10, visible=True, idle_s=0, coding=True) == (10, 10)


def test_a_long_gap_is_capped_so_sleep_or_a_reload_is_not_credited() -> None:
    assert credit_interval(3600, visible=True, idle_s=0, coding=True) == (round(MAX_GAP_S), round(MAX_GAP_S))


@pytest.mark.parametrize("idle", [IDLE_LIMIT_S, IDLE_LIMIT_S + 1, 9999])
def test_stepping_away_stops_the_clock_including_coding_time(idle: float) -> None:
    assert credit_interval(10, visible=True, idle_s=idle, coding=True) == (0, 0)


def test_just_under_the_idle_limit_still_counts() -> None:
    assert credit_interval(10, visible=True, idle_s=IDLE_LIMIT_S - 1, coding=False) == (10, 0)


def test_a_hidden_overlay_is_not_use() -> None:
    assert credit_interval(10, visible=False, idle_s=0, coding=True) == (0, 0)


def test_a_negative_gap_credits_nothing() -> None:
    assert credit_interval(-5, visible=True, idle_s=0, coding=True) == (0, 0)
