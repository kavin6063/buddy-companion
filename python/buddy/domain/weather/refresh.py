"""Weather refresh policy (PRD Tier 2 §4.4). Port of src/backend/weather/service.ts.

Cache first, refresh every N minutes, exponential backoff on failure, stale after 3 h. Pure scheduling decisions: the
caller owns the timers, the cache row and the network. All times are epoch ms.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, replace
from typing import Final

from buddy.domain.weather.codes import js_number
from buddy.domain.weather.parse import WeatherNow


class WEATHER:
    stale_ms: Final = 3 * 3_600_000
    max_backoff_ms: Final = 60 * 60_000
    min_backoff_ms: Final = 60_000
    default_refresh_min: Final = 20


@dataclass(frozen=True, slots=True)
class RefreshState:
    last: WeatherNow | None
    """The last good forecast; failures never clear it."""
    failures: int
    last_error: str
    next_at: float


def fresh_refresh(cached: WeatherNow | None) -> RefreshState:
    """Start from the cache with a refresh due at once (next_at 0)."""
    return RefreshState(last=cached, failures=0, last_error="", next_at=0)


def refresh_ms(cfg_minutes: str) -> int:
    """The refresh interval from the config string, clamped to 10-60 minutes; junk, "" and 0 mean the default 20."""
    n = js_number(cfg_minutes)
    minutes = n if not math.isnan(n) and n != 0 else WEATHER.default_refresh_min  # `Number(x) || 20`: NaN and 0 are falsy
    return round(min(60, max(10, minutes)) * 60_000)


def is_stale(w: WeatherNow | None, now: float) -> bool:
    return w is None or now - w.fetched_at > WEATHER.stale_ms


def on_success(w: WeatherNow, now: float, refresh: float) -> RefreshState:
    return RefreshState(last=w, failures=0, last_error="", next_at=now + refresh)


def on_failure(s: RefreshState, error: str, now: float) -> RefreshState:
    """Waits 1, 2, 4 … minutes, capped at 60; the last good data is kept."""
    failures = s.failures + 1
    wait = min(WEATHER.max_backoff_ms, WEATHER.min_backoff_ms * 2 ** (failures - 1))
    return replace(s, failures=failures, last_error=error, next_at=now + wait)


def due_on_resume(s: RefreshState, now: float, refresh: float) -> bool:
    """After the Mac wakes: refresh only when the cache is older than one refresh interval."""
    return s.last is None or now - s.last.fetched_at >= refresh
