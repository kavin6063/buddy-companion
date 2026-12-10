"""Port of tests/backend/mood/schedule.test.ts."""

from dataclasses import replace
from datetime import datetime

from buddy.clock import local
from buddy.domain.lines.ambient import logical_day_key
from buddy.domain.mood.schedule import MOOD, AskFacts, AskWindow, band_of, hm_to_minutes, may_ask, should_pause, window_end


def at(h: int, m: int = 0) -> datetime:
    return local(2026, 10, 27, h, m)


def ms(dt: datetime) -> int:
    return round(dt.timestamp() * 1000)


BASE = AskFacts(
    enabled=True,
    paused_until=None,
    logged_today=False,
    prompted_today=False,
    briefing_shown_at=None,
    briefing_pending=False,
    tries=0,
    window=AskWindow(start="10:00", end="21:00"),
)


def test_asks_inside_the_window_when_nothing_happened_today() -> None:
    assert may_ask(BASE, at(12)) is True
    assert may_ask(BASE, at(9, 59)) is False
    assert may_ask(BASE, at(21)) is False


def test_never_twice_a_day_never_when_logged_paused_disabled_or_out_of_tries() -> None:
    assert may_ask(replace(BASE, prompted_today=True), at(12)) is False
    assert may_ask(replace(BASE, logged_today=True), at(12)) is False
    assert may_ask(replace(BASE, paused_until=ms(at(13))), at(12)) is False
    assert may_ask(replace(BASE, paused_until=ms(at(11))), at(12)) is True
    assert may_ask(replace(BASE, enabled=False), at(12)) is False
    assert may_ask(replace(BASE, tries=MOOD.max_tries), at(12)) is False


def test_waits_10_minutes_after_the_briefing_and_while_one_is_pending() -> None:
    assert may_ask(replace(BASE, briefing_shown_at=ms(at(11, 55))), at(12)) is False
    assert may_ask(replace(BASE, briefing_shown_at=ms(at(11, 50))), at(12)) is True
    assert may_ask(replace(BASE, briefing_pending=True), at(12)) is False


def test_the_prompt_expires_at_the_end_of_the_window() -> None:
    assert window_end(at(12), "21:00") == ms(at(21))


def test_01_00_belongs_to_the_previous_logical_day_04_01_to_the_new_one() -> None:
    assert logical_day_key(local(2026, 10, 28, 3, 30)) == "2026-10-27"
    assert logical_day_key(local(2026, 10, 28, 4, 1)) == "2026-10-28"


def test_three_skipped_prompts_in_a_row_pause_the_check_in_an_answer_breaks_the_streak() -> None:
    assert should_pause(["expired", "expired", "dismissed"]) is True
    assert should_pause(["expired", "answered", "dismissed"]) is False
    assert should_pause(["expired", "expired"]) is False
    assert should_pause(["pending", "expired", "expired", "expired"]) is True


def test_bands_scores() -> None:
    assert [band_of(s) for s in (1, 2, 3, 4, 5)] == ["low", "low", "mid", "high", "high"]


def test_a_junk_window_time_counts_as_midnight_instead_of_raising() -> None:
    assert hm_to_minutes("21:30") == 21 * 60 + 30
    assert hm_to_minutes("x:y") == 0
    assert hm_to_minutes("9") == 9 * 60
