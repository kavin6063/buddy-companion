"""Pure DND state cases (readDndState / isExpired / describeUntil) from tests/backend/dnd/store.test.ts.

describeUntil used JS toLocaleTimeString (locale-dependent); the port always renders a 12-hour "3:00 PM" clock.
"""

from __future__ import annotations

import json

import pytest

from buddy.clock import local
from buddy.domain.dnd import DndState, describe_until, is_expired, read_dnd_state

NOW_MS = local(2026, 10, 26, 10, 0).timestamp() * 1000
MIN = 60_000


def test_a_saved_state_reads_back_with_the_camelcase_wire_keys() -> None:
    s = DndState(mode="soft", started_at=NOW_MS, until=NOW_MS + 60 * MIN, source="command")
    raw = s.to_json()
    assert s.as_dict() == json.loads(raw) == {"on": True, "mode": "soft", "startedAt": NOW_MS, "until": NOW_MS + 60 * MIN, "source": "command"}
    assert read_dnd_state(raw) == s


@pytest.mark.parametrize(
    "raw",
    [
        "",
        None,
        "not json",
        "[]",
        '{"on": false, "mode": "soft", "startedAt": 1, "until": null, "source": "tray"}',
        '{"on": true, "mode": "loud", "startedAt": 1, "until": null, "source": "tray"}',
        '{"on": true, "mode": "soft", "startedAt": 1, "until": null, "source": "nowhere"}',
        '{"on": true, "mode": "soft", "startedAt": "x", "until": null, "source": "tray"}',
        '{"on": true, "mode": "soft", "startedAt": 1, "source": "tray"}',
    ],
)
def test_empty_unreadable_or_malformed_state_means_awake(raw: str | None) -> None:
    assert read_dnd_state(raw) is None


def test_an_open_ended_state_reads_with_a_null_until() -> None:
    s = read_dnd_state('{"on": true, "mode": "strict", "startedAt": 5, "until": null, "source": "hotkey"}')
    assert s == DndState(mode="strict", started_at=5, until=None, source="hotkey")


def test_a_timed_dnd_survives_until_its_expiry_and_no_longer() -> None:
    s = DndState(mode="soft", started_at=NOW_MS, until=NOW_MS + 10 * MIN, source="command")
    assert not is_expired(s, NOW_MS + 5 * MIN)
    assert is_expired(s, NOW_MS + 10 * MIN)
    assert is_expired(s, NOW_MS + 11 * MIN)
    assert not is_expired(DndState(mode="soft", started_at=NOW_MS, until=None, source="tray"), NOW_MS + 10_000 * MIN)


def test_describe_until_says_the_clock_time_and_tomorrow_when_it_is_another_day() -> None:
    assert describe_until(None, NOW_MS) == ""
    assert describe_until(NOW_MS + 60 * MIN, NOW_MS) == "until 11:00 AM"
    assert describe_until(local(2026, 10, 26, 15, 0).timestamp() * 1000, NOW_MS) == "until 3:00 PM"
    assert describe_until(local(2026, 10, 26, 12, 5).timestamp() * 1000, NOW_MS) == "until 12:05 PM"
    assert describe_until(local(2026, 10, 27, 0, 30).timestamp() * 1000, NOW_MS) == "until 12:30 AM tomorrow"


def test_with_changes_mode_and_expiry_but_keeps_when_and_how_it_started() -> None:
    s = DndState(mode="soft", started_at=NOW_MS, until=None, source="tray")
    assert s.with_(mode="strict", until=NOW_MS + MIN) == DndState(mode="strict", started_at=NOW_MS, until=NOW_MS + MIN, source="tray")
    assert DndState.from_json(s.as_dict()) == s
