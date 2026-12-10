"""When the buddy talks on its own (PRD §3.3): time bands, coming back after a break, finished tasks, and how chatty
it is allowed to be. Pure (clock and randomness injected); the caller sends the result to the nudge gatekeeper.

Port of src/backend/lines/ambient.ts.
"""

from __future__ import annotations

import math
import random
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta
from typing import Final, Literal, NamedTuple

from buddy.domain.lines.schema import LineCtx

Chattiness = Literal["quiet", "balanced", "chatty"]
Band = Literal["morning", "afternoon", "evening", "late-night"]

MIN: Final = 60_000

DAY_START_HOUR: Final = 4


@dataclass(frozen=True, slots=True)
class ChattinessLimits:
    cap: int
    gap_ms: int


CHATTINESS: Final[dict[Chattiness, ChattinessLimits]] = {
    "quiet": ChattinessLimits(cap=2, gap_ms=20 * MIN),
    "balanced": ChattinessLimits(cap=5, gap_ms=10 * MIN),
    "chatty": ChattinessLimits(cap=8, gap_ms=3 * MIN),
}
"""Daily cap and minimum gap for ambient lines per setting (§3.3)."""


@dataclass(frozen=True, slots=True)
class _Ambient:
    return_after_ms: int = 20 * MIN
    """Away at least this long before "welcome back" counts."""
    launch_quiet_ms: int = 30_000
    """No ambient line in the first 30 s after launch."""
    task_gap_ms: int = 2 * MIN
    """Bulk-completing tasks gets one line per 2 minutes."""
    return_share: float = 0.4
    """Share of returns that use an idle.return line instead of the band greeting."""
    weekday_share: float = 0.5
    """Chance a Monday/Friday morning uses the weekday line."""


AMBIENT: Final = _Ambient()


def read_chattiness(v: str | None) -> Chattiness:
    if v == "quiet":
        return "quiet"
    if v == "chatty":
        return "chatty"
    return "balanced"


def band_for(hour: int) -> Band:
    """04-12 morning, 12-17 afternoon, 17-22 evening, 22-04 late night."""
    if 4 <= hour < 12:
        return "morning"
    if 12 <= hour < 17:
        return "afternoon"
    if 17 <= hour < 22:
        return "evening"
    return "late-night"


def logical_day_key(dt: datetime) -> str:
    """The local day (YYYY-MM-DD) that started at 04:00 and contains `dt` (shared/time.ts logicalDayKey).
    Subtracts 4 h of absolute time like the JS version, then reads the local calendar date."""
    shifted = (dt.astimezone(UTC) - timedelta(hours=DAY_START_HOUR)).astimezone()
    return shifted.strftime("%Y-%m-%d")


@dataclass(frozen=True, slots=True)
class AmbientMemory:
    """What ambient talk remembers between events (bands already greeted today, the last task line)."""

    day: str = ""
    bands: tuple[Band, ...] = ()
    last_task_line_at: float = field(default=-math.inf)
    """Epoch milliseconds."""


def fresh_memory() -> AmbientMemory:
    return AmbientMemory()


class AmbientPick(NamedTuple):
    ctx: LineCtx
    mem: AmbientMemory


def return_context(now: datetime, mem: AmbientMemory, rng: Callable[[], float] = random.random) -> AmbientPick | None:
    """The line context for coming back after ≥ 20 min away: once per time band per day, or None."""
    day = logical_day_key(now)
    bands = mem.bands if mem.day == day else ()
    band = band_for(now.hour)
    if band in bands:
        return None
    nxt = replace(mem, day=day, bands=(*bands, band))
    if rng() < AMBIENT.return_share:
        return AmbientPick("idle.return", nxt)
    weekday = now.weekday()  # Monday 0, Friday 4
    if band == "morning" and weekday in (0, 4) and rng() < AMBIENT.weekday_share:
        return AmbientPick("monday" if weekday == 0 else "friday", nxt)
    return AmbientPick(band, nxt)


def task_context(now_ms: float, mem: AmbientMemory) -> AmbientPick | None:
    """ "Nice one!" after a completed task, at most once per 2 minutes."""
    if now_ms - mem.last_task_line_at < AMBIENT.task_gap_ms:
        return None
    return AmbientPick("task.completed", replace(mem, last_task_line_at=now_ms))
