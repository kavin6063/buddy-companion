"""Port of tests/backend/nudge/policy.test.ts."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

from buddy.domain.nudge import NUDGE, Attention, Decision, Nudge, NudgeState, Priority, decide

calm = Attention()
fresh = NudgeState()


def nudge(priority: Priority, **extra: Any) -> Nudge:
    return Nudge(id=f"n{priority}", kind="test", priority=priority, payload={}, **extra)


def row(a: dict[str, Any] | None = None, **s: Any) -> list[Decision]:
    att = replace(calm, **(a or {}))
    st = replace(fresh, **s)
    ps: tuple[Priority, ...] = (0, 1, 2, 3)
    return [decide(nudge(p), att, st) for p in ps]


# nudge decision table (PRD §2.4)


def test_soft_dnd_silent_notification_for_reminders_queues_important_drops_rest() -> None:
    assert row({"dnd": "soft"}) == ["silent-notify", "queue", "drop", "drop"]


def test_strict_dnd_queues_reminders_and_drops_everything_else() -> None:
    assert row({"dnd": "strict"}) == ["queue", "drop", "drop", "drop"]


def test_fullscreen_native_notification_for_reminders_queues_important() -> None:
    assert row({"fullscreen": True}) == ["notify", "queue", "drop", "drop"]


def test_quiet_hours_reminders_still_show_important_waits() -> None:
    assert row({"quiet_hours": True}) == ["show", "queue", "drop", "drop"]


def test_typing_important_and_helpful_wait_chatter_dropped() -> None:
    assert row({"typing": True}) == ["show", "delay", "delay", "drop"]


def test_too_soon_after_last_nudge_queues_except_chatter() -> None:
    assert row(since_last_ms=NUDGE.gap_ms - 1) == ["show", "queue", "queue", "drop"]


def test_otherwise_everything_shows() -> None:
    assert row() == ["show", "show", "show", "show"]


def test_rows_in_order_dnd_beats_fullscreen_beats_typing() -> None:
    assert row({"dnd": "soft", "fullscreen": True, "typing": True}) == ["silent-notify", "queue", "drop", "drop"]
    assert row({"fullscreen": True, "typing": True}) == ["notify", "queue", "drop", "drop"]


# caps, cooldowns and P1 precedence


def test_drops_helpful_and_chatty_over_daily_caps_never_reminders() -> None:
    assert row(shown_by_priority=8) == ["show", "show", "drop", "drop"]
    assert row(shown_by_priority=6) == ["show", "show", "drop", "show"]


def test_applies_a_kinds_own_cap_and_cooldown() -> None:
    assert decide(nudge(1, daily_cap=1), calm, replace(fresh, shown_by_kind=1)) == "drop"
    assert decide(nudge(3, cooldown_ms=120_000), calm, replace(fresh, since_kind_ms=60_000)) == "drop"
    assert decide(nudge(3, cooldown_ms=120_000), calm, replace(fresh, since_kind_ms=120_000)) == "show"


def test_visible_p1_holds_back_everything_but_reminders() -> None:
    assert row({"p1_visible": True}) == ["show", "queue", "queue", "drop"]


def test_queued_p1_drops_chatter() -> None:
    assert row(p1_queued=True) == ["show", "show", "show", "drop"]


def test_queued_p1_items_spaced_20s_instead_of_full_gap() -> None:
    s = replace(fresh, since_last_ms=NUDGE.flush_spacing_ms, from_queue=True)
    assert decide(nudge(1), calm, s) == "show"
    assert decide(nudge(2), calm, s) == "queue"


# gentle mode (Tier 2)


def test_gentle_drops_chatter_doubles_gap_for_helpful_leaves_important() -> None:
    assert row({"gentle": True}) == ["show", "show", "show", "drop"]
    assert row({"gentle": True}, since_last_ms=NUDGE.gap_ms + 1) == ["show", "queue", "queue", "drop"]
    assert row({"gentle": True}, since_last_ms=NUDGE.gap_ms * 2) == ["show", "show", "show", "drop"]


# Python-only: the wire adapter


def test_from_say_reads_the_camelcase_nudge_and_keeps_the_whole_payload() -> None:
    say = {"text": "hi", "nudge": {"id": "brief-1", "kind": "brief", "priority": 1, "expiresAt": 5, "cooldownMs": 10, "dailyCap": 2, "ownGap": True}}
    n = Nudge.from_say(say)
    assert n == Nudge(id="brief-1", kind="brief", priority=1, payload=say, expires_at=5, cooldown_ms=10, daily_cap=2, own_gap=True)


def test_from_say_is_none_for_a_reactive_line() -> None:
    assert Nudge.from_say({"text": "ouch"}) is None
