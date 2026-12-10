"""Port of tests/backend/dnd/parse.test.ts (PRD §4.14)."""

from __future__ import annotations

import pytest

from buddy.clock import local
from buddy.domain.dnd import DndClarify, DndCommand, DndOff, DndOn, end_of_logical_day_ms, parse_dnd_command
from buddy.domain.nudge import DndMode

NOW = local(2026, 10, 26, 10, 0)  # Mon 26 Oct 2026 10:00 local
NOW_MS = round(NOW.timestamp() * 1000)
MIN = 60_000


def at(day: int, h: int, mi: int = 0) -> int:
    return round(local(2026, 10, day, h, mi).timestamp() * 1000)


def on(until: int | None, mode: DndMode = "soft") -> DndOn:
    return DndOn(mode=mode, until=until)


CASES: list[tuple[str, DndCommand]] = [
    ("shh", on(None)),
    ("SHH!", on(None)),
    ("shhh.", on(None)),
    ("be quiet", on(None)),
    ("do not disturb", on(None)),
    ("dnd", on(None)),
    ("shh for 1 hour", on(NOW_MS + 60 * MIN)),
    ("shh for 45 mins", on(NOW_MS + 45 * MIN)),
    ("shh for 30 min", on(NOW_MS + 30 * MIN)),
    ("shh for 2 hours", on(NOW_MS + 120 * MIN)),
    ("shh for half an hour", on(NOW_MS + 30 * MIN)),
    ("quiet for an hour", on(NOW_MS + 60 * MIN)),
    ("shh until 3pm", on(at(26, 15))),
    ("shh until 9am", on(at(27, 9))),
    ("shh until 3", on(at(26, 15))),
    ("shh until 15:30", on(at(26, 15, 30))),
    ("shh until 07:00", on(at(27, 7))),
    ("shh until tomorrow", on(at(27, 4))),
    ("strict shh for 2 hours", on(NOW_MS + 120 * MIN, "strict")),
    ("shh for 99 hours", on(NOW_MS + 24 * 60 * MIN)),
]


@pytest.mark.parametrize(("text", "expected"), CASES)
def test_dnd_commands(text: str, expected: DndCommand) -> None:
    assert parse_dnd_command(text, NOW) == expected


@pytest.mark.parametrize("text", ["wake up", "You can talk!", "dnd off", "talk to me", "unshh"])
def test_turns_it_off(text: str) -> None:
    assert parse_dnd_command(text, NOW) == DndOff()


@pytest.mark.parametrize("text", ["shh I'm in a meeting", "shh, one sec", "shh, I'm presenting soon", "quiet day today?", "hello"])
def test_is_not_a_command(text: str) -> None:
    assert parse_dnd_command(text, NOW) is None


def test_asks_how_long_for_zero_or_unreadable_durations() -> None:
    assert parse_dnd_command("shh for 0 minutes", NOW) == DndClarify()
    assert parse_dnd_command("shh for a while", NOW) == DndClarify()
    assert parse_dnd_command("shh until 25:00", NOW) == DndClarify()


def test_uses_the_configured_default_mode() -> None:
    assert parse_dnd_command("shh", NOW, "strict") == on(None, "strict")


def test_nearest_future_3_is_3am_when_asked_late_at_night() -> None:
    assert parse_dnd_command("shh until 3", local(2026, 10, 26, 23, 0)) == on(at(27, 3))


def test_end_of_logical_day_is_the_next_0400() -> None:
    assert end_of_logical_day_ms(NOW_MS) == at(27, 4)
    assert end_of_logical_day_ms(at(27, 2)) == at(27, 4)
