""" "shh" commands (port of src/backend/dnd/parse.ts): anchored, case-insensitive, checked before any LLM.

Times are local wall-clock; `until` is epoch ms (int), like the TypeScript.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final, Literal

from buddy.clock import local
from buddy.domain.nudge.types import DndMode

MIN: Final = 60_000
MAX_MS: Final = 24 * 60 * MIN
DAY_START_HOUR: Final = 4

OFF = re.compile(r"(wake up|you can talk|unshh|dnd off|talk to me)")
ON = re.compile(r"(strict\s+)?(shh+|shush|be quiet|quiet|dnd|do not disturb)(?:\s+(.+))?")
DURATION = re.compile(r"(\d+)\s*(m|mins?|minutes?|h|hrs?|hours?)")
CLOCK = re.compile(r"(\d{1,2})(?::(\d{2}))?\s*(am|pm)?")


@dataclass(frozen=True, slots=True)
class DndOn:
    mode: DndMode
    until: int | None
    type: Literal["on"] = "on"


@dataclass(frozen=True, slots=True)
class DndOff:
    type: Literal["off"] = "off"


@dataclass(frozen=True, slots=True)
class DndClarify:
    type: Literal["clarify"] = "clarify"


DndCommand = DndOn | DndOff | DndClarify


def _ms(d: datetime) -> int:
    return round(d.timestamp() * 1000)


def end_of_logical_day(now: datetime) -> datetime:
    """04:00 local that opens the next logical day (exclusive end of the one containing `now`)."""
    shifted = (now - timedelta(hours=DAY_START_HOUR)).astimezone()
    nxt = shifted.date() + timedelta(days=1)
    return local(nxt.year, nxt.month, nxt.day, DAY_START_HOUR)


def end_of_logical_day_ms(now_ms: float) -> int:
    """`end_of_logical_day` for an epoch-ms instant, as epoch ms."""
    return _ms(end_of_logical_day(datetime.fromtimestamp(now_ms / 1000).astimezone()))


def _duration_ms(s: str) -> int | None:
    """Ms in "45 mins", "2 hours", "half an hour", "an hour"; None when it isn't a duration."""
    if s == "half an hour":
        return 30 * MIN
    if s in ("an hour", "a hour"):
        return 60 * MIN
    m = DURATION.fullmatch(s)
    if not m:
        return None
    return int(m[1]) * (60 if m[2].startswith("h") else 1) * MIN


def _next_at(now: datetime, h: int, mi: int) -> int:
    """Next time (after `now`) the local clock reads h:mi."""
    n = now.astimezone()
    d = local(n.year, n.month, n.day, h, mi)
    if d <= n:
        t = n.date() + timedelta(days=1)
        d = local(t.year, t.month, t.day, h, mi)
    return _ms(d)


def _until_ms(s: str, now: datetime) -> int | None:
    """ "3pm" exact, "15:30"/"07:00" exact 24h, bare "3" = the nearest future 3:00 (a.m. or p.m.)."""
    if s == "tomorrow":
        return _ms(end_of_logical_day(now))
    m = CLOCK.fullmatch(s)
    if not m:
        return None
    hs, mins, ap = m[1], m[2], m[3]
    h = int(hs)
    mi = int(mins) if mins else 0
    if mi > 59:
        return None
    if ap:
        if h < 1 or h > 12:
            return None
        return _next_at(now, (h % 12) + (12 if ap == "pm" else 0), mi)
    if h > 23:
        return None
    if h >= 13 or h == 0 or hs.startswith("0"):
        return _next_at(now, h, mi)
    return min(_next_at(now, h % 12, mi), _next_at(now, (h % 12) + 12, mi))


def parse_dnd_command(text: str, now: datetime, default_mode: DndMode = "soft") -> DndCommand | None:
    """Parses a whole message; None when it isn't a DND command ("shh, I'm presenting soon" is not)."""
    s = re.sub(r"\s*[.!]+\Z", "", re.sub(r"\s+", " ", text.strip().lower()))
    if OFF.fullmatch(s):
        return DndOff()
    m = ON.fullmatch(s)
    if not m:
        return None
    mode: DndMode = "strict" if m[1] else default_mode
    rest = m[3]
    now_ms = _ms(now)
    if not rest:
        return DndOn(mode=mode, until=None)
    for_arg = re.fullmatch(r"for (.+)", rest)
    if for_arg:
        ms = _duration_ms(for_arg[1])
        if ms is None or ms <= 0:
            return DndClarify()
        return DndOn(mode=mode, until=now_ms + min(ms, MAX_MS))
    until_arg = re.fullmatch(r"until (.+)", rest)
    if until_arg:
        at = _until_ms(until_arg[1], now)
        if at is None:
            return DndClarify()
        return DndOn(mode=mode, until=min(at, now_ms + MAX_MS))
    return None
