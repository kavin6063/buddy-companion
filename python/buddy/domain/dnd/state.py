"""Do Not Disturb state (port of src/backend/dnd/state.ts), stored as JSON in config `dnd_state`. Pure: parse, validate, expiry."""

from __future__ import annotations

import json
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Any, Final, Literal, cast, get_args

from buddy.domain.nudge.types import DndMode

DndSource = Literal["command", "tray", "hotkey", "schedule", "menu"]
DndEndedBy = Literal["expiry", "manual", "hotkey", "tray", "command", "menu"]

_MODES: Final = get_args(DndMode)
_SOURCES: Final = get_args(DndSource)


def _is_number(v: object) -> bool:
    return isinstance(v, int | float) and not isinstance(v, bool)


@dataclass(frozen=True, slots=True)
class DndState:
    mode: DndMode
    started_at: float
    until: float | None
    source: DndSource
    on: Literal[True] = True

    def as_dict(self) -> dict[str, Any]:
        """The camelCase wire shape (on/mode/startedAt/until/source)."""
        return {"on": True, "mode": self.mode, "startedAt": self.started_at, "until": self.until, "source": self.source}

    def to_json(self) -> str:
        """The JSON string stored in config `dnd_state`."""
        return json.dumps(self.as_dict(), separators=(",", ":"))

    def with_(self, *, mode: DndMode | None = None, until: float | None = None) -> DndState:
        """A copy with a new mode and expiry (`until` is always replaced: None means open-ended)."""
        return replace(self, mode=mode or self.mode, until=until)

    @staticmethod
    def from_json(raw: object) -> DndState | None:
        """A wire object (or its JSON string) → a state, or None when it doesn't match the schema."""
        if isinstance(raw, str):
            return read_dnd_state(raw)
        if not isinstance(raw, dict):
            return None
        started, until = raw.get("startedAt"), raw.get("until", ...)
        mode, source = raw.get("mode"), raw.get("source")
        if raw.get("on") is not True or mode not in _MODES or source not in _SOURCES:
            return None
        if not _is_number(started) or not (until is None or _is_number(until)):
            return None
        return DndState(mode=cast(DndMode, mode), started_at=cast(float, started), until=cast(float | None, until), source=cast(DndSource, source))


def read_dnd_state(raw: str | None) -> DndState | None:
    """The stored JSON → a state, or None when awake (empty, unreadable or malformed)."""
    if not raw:
        return None
    try:
        decoded: object = json.loads(raw)
        return DndState.from_json(decoded) if not isinstance(decoded, str) else None
    except ValueError:
        return None


def is_expired(s: DndState, now_ms: float) -> bool:
    """Has a timed DND run out at `now_ms`?"""
    return s.until is not None and s.until <= now_ms


def describe_until(until_ms: float | None, now_ms: float) -> str:
    """A short "until 3:00 PM" / "until 9:00 AM tomorrow" description for confirmations (local 12-hour clock)."""
    if until_ms is None:
        return ""
    d = datetime.fromtimestamp(until_ms / 1000).astimezone()
    now = datetime.fromtimestamp(now_ms / 1000).astimezone()
    h12 = d.hour % 12 or 12
    clock = f"{h12}:{d.minute:02d} {'AM' if d.hour < 12 else 'PM'}"
    return f"until {clock}" if d.date() == now.date() else f"until {clock} tomorrow"


def mode_label(m: DndMode) -> str:
    """Mode label used in lines and the tray."""
    return "strict" if m == "strict" else "soft"
