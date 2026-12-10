"""Port of tests/backend/briefing/compose.test.ts."""

import re
from dataclasses import replace
from datetime import datetime
from typing import Any

import pytest

from buddy.clock import local
from buddy.domain.briefing.compose import BriefingExtra, BriefingFacts, ComposeOpts, briefing_mode, clock, compose_briefing, compose_full
from buddy.domain.lines.ambient import logical_day_key


def at(h: int, m: int = 0) -> datetime:
    return local(2026, 10, 27, h, m)


def facts(**over: Any) -> BriefingFacts:
    base = BriefingFacts(name="Sam", now=at(8), tasks_today=3, overdue=0, reminders=[at(17)])
    return replace(base, **over)


OPTS = ComposeOpts(mode="full", show_overdue=True, hour12=True, variant=0)


@pytest.mark.parametrize(
    ("f", "o", "expected"),
    [
        pytest.param({}, {}, "Good morning, Sam! 3 tasks today, 1 reminder at 5 pm.", id="normal"),
        pytest.param({"reminders": [at(11), at(17)]}, {}, "Good morning, Sam! 3 tasks today, 2 reminders, first at 11 am.", id="several reminders"),
        pytest.param({"overdue": 2}, {}, "Good morning, Sam! 3 tasks today and 2 overdue. First reminder at 5 pm.", id="overdue"),
        pytest.param({"tasks_today": 0, "reminders": []}, {}, "Good morning, Sam! Your day is wide open. Want to add something?", id="nothing scheduled"),
        pytest.param({"now": at(15), "tasks_today": 2}, {"mode": "short"}, "Good afternoon, Sam! 2 tasks left today.", id="afternoon first open"),
        pytest.param({"name": ""}, {}, "Good morning! 3 tasks today, 1 reminder at 5 pm.", id="no name set"),
        pytest.param({"tasks_today": 1, "reminders": []}, {}, "Good morning, Sam! 1 task today.", id="one task"),
        pytest.param({"overdue": 4}, {"show_overdue": False}, "Good morning, Sam! 3 tasks today, 1 reminder at 5 pm.", id="overdue hidden"),
        pytest.param({"reminders": [at(17, 30)]}, {"hour12": False}, "Good morning, Sam! 3 tasks today, 1 reminder at 17:30.", id="24-hour clock"),
        pytest.param({"tasks_today": 0, "reminders": [at(9), at(17)]}, {}, "Good morning, Sam! 2 reminders today, first at 9 am.", id="reminders only"),
    ],
)
def test_briefing_text(f: dict[str, Any], o: dict[str, Any], expected: str) -> None:
    assert compose_briefing(facts(**f), replace(OPTS, **o)) == expected


def test_the_greeting_matches_the_hour() -> None:
    assert compose_briefing(facts(now=at(13)), OPTS).startswith("Good afternoon")
    assert compose_briefing(facts(now=at(19), reminders=[]), OPTS).startswith("Good evening")


def test_varies_the_greeting() -> None:
    assert [compose_briefing(facts(), replace(OPTS, variant=v)).split("!")[0] for v in (0, 1, 2)] == ["Good morning, Sam", "Morning, Sam", "Rise and shine, Sam"]


def test_adds_the_closing_line_only_when_it_fits_in_140_characters() -> None:
    assert compose_briefing(facts(), replace(OPTS, closing="You've got this.")) == "Good morning, Sam! 3 tasks today, 1 reminder at 5 pm. You've got this."
    assert len(compose_briefing(facts(name="K" * 80), replace(OPTS, closing="You've got this."))) <= 140


def test_drops_the_reminder_detail_when_too_long() -> None:
    text = compose_briefing(facts(name="N" * 100), OPTS)
    assert len(text) <= 140
    assert not re.search(r"reminder", text)


def test_formats_times() -> None:
    assert [clock(at(0), True), clock(at(12), True), clock(at(9, 5), True), clock(at(9, 5), False)] == ["12 am", "12 pm", "9:05 am", "09:05"]


def test_freezes_time_at_0330_0401_1359_and_1401() -> None:
    assert logical_day_key(at(3, 30)) == "2026-10-26"
    assert logical_day_key(at(4, 1)) == "2026-10-27"
    assert briefing_mode(at(3, 30), "14:00", "short") == "short"
    assert briefing_mode(at(4, 1), "14:00", "short") == "full"
    assert briefing_mode(at(13, 59), "14:00", "short") == "full"
    assert briefing_mode(at(14, 1), "14:00", "short") == "short"
    assert briefing_mode(at(14, 1), "14:00", "skip") is None


RAIN = BriefingExtra(id="weather", order=20, text="Rain likely around 4 pm.", detail="Weather: 28 °C, partly cloudy. Rain likely around 4 pm.")


def test_appends_an_extra_after_the_reminders_when_it_fits() -> None:
    r = compose_full(facts(), replace(OPTS, extras=[RAIN]))
    assert (r.text, r.detail) == ("Good morning, Sam! 3 tasks today, 1 reminder at 5 pm. Rain likely around 4 pm.", "")


def test_moves_it_to_the_detail_line_when_the_bubble_would_pass_140_never_dropping_tasks_or_reminders() -> None:
    r = compose_full(facts(name="N" * 70), replace(OPTS, extras=[RAIN]))
    assert len(r.text) <= 140
    assert "3 tasks today" in r.text
    assert "Rain" not in r.text
    assert r.detail == RAIN.detail


def test_keeps_extras_in_order_and_ahead_of_the_closing_line() -> None:
    r = compose_full(facts(), replace(OPTS, closing="Let's go!", extras=[BriefingExtra(id="b", order=30, text="B."), BriefingExtra(id="a", order=10, text="A.")]))
    assert r.text == "Good morning, Sam! 3 tasks today, 1 reminder at 5 pm. A. B. Let's go!"
