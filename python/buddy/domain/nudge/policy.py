"""The gatekeeper's decision table (port of src/backend/nudge/policy.ts), one pure function so every cell is tested."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Final

from buddy.domain.nudge.types import Attention, Decision, Nudge, Priority


class NUDGE:
    # Minimum gap between two non-P0 nudges.
    gap_ms: Final = 3 * 60_000
    # Queued P1 items shown back to back (after DND, fullscreen) are spaced this far apart.
    flush_spacing_ms: Final = 20_000
    # "User is typing": P1/P2 wait this long, then are re-evaluated.
    typing_delay_ms: Final = 30_000
    # Daily caps per priority (P0 and P1 are uncapped here; P1 features set their own per-kind caps).
    daily_cap: Final[dict[int, int]] = {2: 6, 3: 8}
    # Dismissals in a row that double the gap for the rest of the day.
    dismiss_streak: Final = 3


@dataclass(frozen=True, slots=True)
class NudgeState:
    """Everything `decide` needs besides attention: counters the manager keeps."""

    # Time since the last shown non-P0 nudge (inf when none today).
    since_last_ms: float = math.inf
    # Time since the last shown nudge of this kind (inf when none).
    since_kind_ms: float = math.inf
    shown_by_priority: int = 0
    shown_by_kind: int = 0
    gap_ms: float = NUDGE.gap_ms
    # A P1 nudge is waiting in the queue.
    p1_queued: bool = False
    # Re-evaluating a queued item (P1 uses the shorter flush spacing).
    from_queue: bool = False


Row = dict[Priority, Decision]

SOFT_DND: Final[Row] = {0: "silent-notify", 1: "queue", 2: "drop", 3: "drop"}
STRICT_DND: Final[Row] = {0: "queue", 1: "drop", 2: "drop", 3: "drop"}
FULLSCREEN: Final[Row] = {0: "notify", 1: "queue", 2: "drop", 3: "drop"}
QUIET_HOURS: Final[Row] = {0: "show", 1: "queue", 2: "drop", 3: "drop"}
P1_BUSY: Final[Row] = {0: "show", 1: "queue", 2: "queue", 3: "drop"}
TYPING: Final[Row] = {0: "show", 1: "delay", 2: "delay", 3: "drop"}
TOO_SOON: Final[Row] = {0: "show", 1: "queue", 2: "queue", 3: "drop"}


def _capped(n: Nudge, s: NudgeState) -> bool:
    """Over a daily cap or inside a kind's cooldown: P0 is never capped, the rest are dropped."""
    if n.priority == 0:
        return False
    priority_cap = NUDGE.daily_cap.get(n.priority, math.inf)
    if s.shown_by_priority >= priority_cap:
        return True
    if n.daily_cap is not None and s.shown_by_kind >= n.daily_cap:
        return True
    return n.cooldown_ms is not None and s.since_kind_ms < n.cooldown_ms


def decide(n: Nudge, a: Attention, s: NudgeState) -> Decision:
    """Rows in evaluation order: the first that applies decides."""
    p = n.priority
    if _capped(n, s):
        return "drop"
    if a.gentle and p == 3:
        return "drop"
    if a.dnd == "soft":
        return SOFT_DND[p]
    if a.dnd == "strict":
        return STRICT_DND[p]
    if a.fullscreen:
        return FULLSCREEN[p]
    if a.quiet_hours:
        return QUIET_HOURS[p]
    # P1 content always beats chatter: a visible or waiting P1 holds back everything below it
    if a.p1_visible or (s.p1_queued and p == 3):
        return P1_BUSY[p]
    if a.typing:
        return TYPING[p]
    if p == 0 or n.own_gap:
        return "show"
    base = s.gap_ms * 2 if a.gentle else s.gap_ms
    gap = min(base, NUDGE.flush_spacing_ms) if s.from_queue and p == 1 else base
    if s.since_last_ms < gap:
        return TOO_SOON[p]
    return "show"
