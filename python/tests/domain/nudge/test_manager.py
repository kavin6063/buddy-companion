"""Port of tests/backend/nudge/manager.test.ts."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Any

from buddy.clock import local
from buddy.domain.nudge import NUDGE, Attention, Nudge, NudgeManager, NudgeOutcome, Priority, RestoredCount

calm = Attention()
MIN = 60_000


@dataclass
class Recorder:
    shown: list[str] = field(default_factory=list)
    notified: list[tuple[str, bool]] = field(default_factory=list)
    outcomes: list[tuple[str, NudgeOutcome]] = field(default_factory=list)

    def show(self, n: Nudge) -> None:
        self.shown.append(n.id)

    def notify(self, n: Nudge, silent: bool) -> None:
        self.notified.append((n.id, silent))

    def outcome(self, n: Nudge, outcome: NudgeOutcome) -> None:
        self.outcomes.append((n.id, outcome))


class Setup:
    def __init__(self, start: float | None = None) -> None:
        self.t = start if start is not None else local(2026, 10, 26, 9, 0).timestamp() * 1000
        self.fx = Recorder()
        self.m = NudgeManager(self.fx, lambda: self.t)

    def n(self, nid: str, priority: Priority, **extra: Any) -> Nudge:
        return Nudge(id=nid, kind=nid.split("-")[0], priority=priority, payload={"id": nid}, **extra)

    def advance(self, ms: float) -> float:
        self.t += ms
        return self.t

    def now(self) -> float:
        return self.t


def test_keeps_a_3_minute_gap_and_shows_the_queued_one_afterwards() -> None:
    s = Setup()
    assert s.m.request(s.n("a-1", 2), calm) == "shown"
    assert s.m.request(s.n("b-1", 2), calm) == "queued"
    s.advance(NUDGE.gap_ms - 1)
    s.m.flush(calm)
    assert s.fx.shown == ["a-1"]
    s.advance(1)
    s.m.flush(calm)
    assert s.fx.shown == ["a-1", "b-1"]


def test_chatter_never_exceeds_8_a_day_and_resets_at_0400() -> None:
    s = Setup(local(2026, 10, 26, 9, 0).timestamp() * 1000)
    results = []
    for i in range(10):
        s.advance(NUDGE.gap_ms)
        results.append(s.m.request(s.n(f"chat-{i}", 3), calm))
    assert len([r for r in results if r == "shown"]) == 8
    s.advance(24 * 60 * MIN)
    assert s.m.request(s.n("chat-new", 3), calm) == "shown"


def test_counts_restored_from_the_log_apply_to_todays_caps() -> None:
    s = Setup()
    s.m.restore([RestoredCount(kind="chat", priority=3, n=8)])
    assert s.m.request(s.n("chat-1", 3), calm) == "dropped"


def test_restore_also_takes_plain_kind_priority_n_tuples() -> None:
    s = Setup()
    s.m.restore([("chat", 3, 8)])
    assert s.m.request(s.n("chat-1", 3), calm) == "dropped"


def test_doubles_the_gap_after_three_dismissals_in_a_row() -> None:
    s = Setup()
    for nid in ["a-1", "a-2", "a-3"]:
        s.advance(NUDGE.gap_ms)
        s.m.request(s.n(nid, 2), calm)
        s.m.dismissed(nid)
    s.advance(NUDGE.gap_ms)
    assert s.m.request(s.n("a-4", 2), calm) == "queued"
    s.advance(NUDGE.gap_ms)
    s.m.flush(calm)
    assert s.m.pending() == 0


def test_an_action_resets_the_dismissal_streak() -> None:
    s = Setup()
    for nid in ["a-1", "a-2"]:
        s.advance(NUDGE.gap_ms)
        s.m.request(s.n(nid, 2), calm)
        s.m.dismissed(nid)
    s.advance(NUDGE.gap_ms)
    s.m.request(s.n("a-3", 2), calm)
    s.m.acted("a-3")
    s.advance(NUDGE.gap_ms)
    s.m.request(s.n("a-4", 2), calm)
    s.m.dismissed("a-4")
    s.advance(NUDGE.gap_ms)
    assert s.m.request(s.n("a-5", 2), calm) == "shown"


def test_queued_is_not_success_outcome_says_shown_only_once_drawn() -> None:
    s = Setup()
    soft = replace(calm, dnd="soft")
    assert s.m.request(s.n("brief-1", 1), soft) == "queued"
    s.m.flush(soft)
    assert s.fx.outcomes == [("brief-1", "queued")]
    s.m.flush(calm)
    assert s.fx.outcomes == [("brief-1", "queued"), ("brief-1", "shown")]


def test_drops_queued_items_whose_ttl_passed_without_showing_them() -> None:
    s = Setup()
    soft = replace(calm, dnd="soft")
    s.m.request(s.n("brief-1", 1, expires_at=s.now() + 10 * MIN), soft)
    s.advance(11 * MIN)
    s.m.flush(calm)
    assert s.fx.shown == []
    assert s.fx.outcomes[-1] == ("brief-1", "dropped")


def test_after_dnd_queued_important_items_come_one_at_a_time_20s_apart_highest_first() -> None:
    s = Setup()
    strict = replace(calm, dnd="strict")
    soft = replace(calm, dnd="soft")
    s.m.request(s.n("rem-1", 0), strict)
    s.m.request(s.n("brief-1", 1), soft)
    s.m.request(s.n("bat-20", 1), soft)
    s.m.flush(calm)
    assert s.fx.shown == ["rem-1"]
    s.m.flush(calm)
    assert s.fx.shown == ["rem-1", "brief-1"]
    s.advance(NUDGE.flush_spacing_ms - 1)
    s.m.flush(calm)
    assert len(s.fx.shown) == 2
    s.advance(1)
    s.m.flush(calm)
    assert s.fx.shown == ["rem-1", "brief-1", "bat-20"]


def test_soft_dnd_reminder_is_silent_notification_fullscreen_a_normal_one() -> None:
    s = Setup()
    s.m.request(s.n("rem-1", 0), replace(calm, dnd="soft"))
    s.m.request(s.n("rem-2", 0), replace(calm, fullscreen=True))
    assert s.fx.notified == [("rem-1", True), ("rem-2", False)]


def test_typing_delays_an_important_nudge_by_30s() -> None:
    s = Setup()
    assert s.m.request(s.n("brief-1", 1), replace(calm, typing=True)) == "queued"
    s.advance(NUDGE.typing_delay_ms - 1)
    s.m.flush(calm)
    assert s.fx.shown == []
    s.advance(1)
    s.m.flush(calm)
    assert s.fx.shown == ["brief-1"]


def test_an_expired_bubble_is_logged_but_never_counts_towards_backoff() -> None:
    s = Setup()
    for nid in ["a-1", "a-2", "a-3"]:
        s.advance(NUDGE.gap_ms)
        s.m.request(s.n(nid, 2), calm)
        s.m.expired(nid)
    assert len([o for _, o in s.fx.outcomes if o == "expired"]) == 3
    s.advance(NUDGE.gap_ms)
    assert s.m.request(s.n("a-4", 2), calm) == "shown"


def test_discard_drops_matching_queued_items() -> None:
    s = Setup()
    s.m.request(s.n("a-1", 2), calm)
    s.m.request(s.n("a-2", 2), calm)
    s.m.discard(lambda x: x.priority >= 2)
    assert s.m.pending() == 0


# Python-only additions


def test_discard_where_filters_by_min_priority_and_kind() -> None:
    s = Setup()
    soft = replace(calm, dnd="soft")
    s.m.request(s.n("brief-1", 1), soft)
    s.m.request(s.n("rem-1", 0), replace(calm, dnd="strict"))
    s.m.request(s.n("a-1", 2), replace(calm, p1_visible=True))
    assert s.m.queued_ids() == ["brief-1", "rem-1", "a-1"]
    s.m.discard_where(min_priority=2)
    assert s.m.queued_ids() == ["brief-1", "rem-1"]
    s.m.discard_where(kind="brief")
    assert s.m.queued_ids() == ["rem-1"]
    assert s.fx.outcomes[-2:] == [("a-1", "dropped"), ("brief-1", "dropped")]


def test_a_request_with_the_same_id_replaces_the_queued_one() -> None:
    s = Setup()
    soft = replace(calm, dnd="soft")
    s.m.request(s.n("brief-1", 1), soft)
    s.m.request(s.n("brief-1", 1), soft)
    assert s.m.queued_ids() == ["brief-1"]
