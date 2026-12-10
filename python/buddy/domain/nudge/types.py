"""The nudge gatekeeper's vocabulary (port of src/backend/nudge/types.ts). Every unprompted line the buddy says is a Nudge."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

# 0 = user-set reminders, 1 = important (briefing, battery), 2 = helpful, 3 = chatty (small talk).
Priority = Literal[0, 1, 2, 3]
PRIORITIES: tuple[Priority, ...] = (0, 1, 2, 3)

NudgeResult = Literal["shown", "queued", "dropped"]
# `expired`: the bubble timed out untouched (logged, but not a dismissal for the back-off).
NudgeOutcome = Literal["shown", "queued", "dropped", "dismissed", "acted", "expired"]

# What the gatekeeper does with a nudge right now.
Decision = Literal["show", "notify", "silent-notify", "queue", "delay", "drop"]

DndMode = Literal["soft", "strict"]


def _priority(v: object) -> Priority:
    if isinstance(v, bool) or not isinstance(v, int) or v not in PRIORITIES:
        raise ValueError(f"nudge priority must be 0..3, got {v!r}")
    return v


def _opt_number(raw: dict[str, Any], key: str) -> float | None:
    v = raw.get(key)
    if v is None:
        return None
    if isinstance(v, bool) or not isinstance(v, int | float):
        raise ValueError(f"nudge {key} must be a number, got {v!r}")
    return float(v)


@dataclass(frozen=True, slots=True)
class Nudge:
    # Stable per logical event, e.g. "brief-2026-10-27"; a queued nudge with the same id is replaced.
    id: str
    kind: str
    priority: Priority
    # What to show (the whole SayPayload); the manager never looks inside.
    payload: dict[str, Any]
    # Epoch ms after which a queued nudge is discarded (defaults per priority, see QUEUE_TTL_MS).
    expires_at: float | None = None
    # Minimum time between two shown nudges of this kind.
    cooldown_ms: float | None = None
    # Most nudges of this kind per logical day.
    daily_cap: int | None = None
    # Ignore the global gap (it still counts towards it); the kind's own cooldown/cap still apply.
    own_gap: bool = False

    @staticmethod
    def from_say(payload: dict[str, Any]) -> Nudge | None:
        """The SayPayload's `nudge` sub-object (camelCase wire keys) as a Nudge; None for a reactive line."""
        raw = payload.get("nudge")
        if raw is None:
            return None
        if not isinstance(raw, dict):
            raise ValueError("say payload 'nudge' must be an object")
        nid, kind = raw.get("id"), raw.get("kind")
        if not isinstance(nid, str) or not isinstance(kind, str):
            raise ValueError("nudge id and kind must be strings")
        cap = _opt_number(raw, "dailyCap")
        return Nudge(
            id=nid,
            kind=kind,
            priority=_priority(raw.get("priority")),
            payload=payload,
            expires_at=_opt_number(raw, "expiresAt"),
            cooldown_ms=_opt_number(raw, "cooldownMs"),
            daily_cap=None if cap is None else int(cap),
            own_gap=raw.get("ownGap") is True,
        )


@dataclass(frozen=True, slots=True)
class Attention:
    """The user's attention state, sampled by the overlay for each decision."""

    dnd: DndMode | None = None
    fullscreen: bool = False
    quiet_hours: bool = False
    # Keyboard/mouse input in the last few seconds.
    typing: bool = False
    # A P1 bubble (briefing, battery) is on screen.
    p1_visible: bool = False
    # Gentle mode (a low mood today): chatter is dropped and the gap is doubled; P1 is unchanged.
    gentle: bool = False
