"""Low-battery sign (port of src/backend/power/battery.ts, PRD §6): `pmset -g batt` parsing, warning levels with
hysteresis, and poll pacing. Pure: the service runs pmset and feeds the readings in.
"""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass, replace
from typing import Final, Literal


@dataclass(frozen=True, slots=True)
class PowerReading:
    has_battery: bool
    percent: int
    # On AC power (even when "charged" or "not charging"): we trust the power source, not the charge state.
    charging: bool
    discharging: bool


_PCT = re.compile(r"(\d+)%")
_SOURCE = re.compile(r"Now drawing from '([^']+)'")
_STATE = re.compile(r"%;\s*([a-z ]+);", re.IGNORECASE)


def parse_pmset(out: str) -> PowerReading | None:
    """Parses `pmset -g batt`; None for empty output (pmset failed or timed out: keep the last state)."""
    if not out.strip():
        return None
    pct = _PCT.search(out)
    source = m[1] if (m := _SOURCE.search(out)) else ""
    state = m[1].lower() if (m := _STATE.search(out)) else ""
    return PowerReading(
        has_battery="InternalBattery" in out and pct is not None,
        percent=int(pct[1]) if pct else 100,
        charging=source == "AC Power",
        discharging=state.startswith("discharging"),
    )


DEFAULT_LEVELS: Final = (20, 10, 5)
# Allowed warning levels (%).
LEVEL_MIN: Final = 1
LEVEL_MAX: Final = 95
# A discharge cycle counts as recovered (levels can fire again) this many points above the highest level, so a
# reading that wobbles around a level never warns twice.
RESET_MARGIN: Final = 5
# The "charged to" target (%) a settings value may hold.
CHARGED_MIN: Final = 50
CHARGED_MAX: Final = 100
# Desktop Macs: stop polling after this many readings without a battery.
NO_BATTERY_READS: Final = 3

_DECIMAL = re.compile(r"[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?", re.IGNORECASE)
_RADIX = re.compile(r"0[xob][0-9a-f]+", re.IGNORECASE)


def _js_number(s: str) -> float:
    """JS `Number(s.trim())` for the inputs a settings field can hold ("" is 0, junk is NaN), so "5.0" stays a valid 5."""
    s = s.strip()
    if not s:
        return 0.0
    if _DECIMAL.fullmatch(s):
        return float(s)
    if _RADIX.fullmatch(s):
        try:
            return float(int(s, 0))
        except ValueError:
            return math.nan
    return math.nan


def parse_levels(v: str | None) -> list[int]:
    """ "20,10,5" → [20, 10, 5]: unique whole numbers in [LEVEL_MIN, LEVEL_MAX], descending; junk falls back to the defaults."""
    nums = [_js_number(x) for x in (v or "").split(",")]
    ok = {int(n) for n in nums if math.isfinite(n) and n.is_integer() and LEVEL_MIN <= n <= LEVEL_MAX}
    return sorted(ok, reverse=True) if ok else list(DEFAULT_LEVELS)


def parse_charged_at(v: str | None) -> int | None:
    """The "tell me when charged to" target: a whole % in [CHARGED_MIN, CHARGED_MAX]; "" or junk = off."""
    n = _js_number(v or "")
    return int(n) if (v or "").strip() and math.isfinite(n) and n.is_integer() and CHARGED_MIN <= n <= CHARGED_MAX else None


@dataclass(frozen=True, slots=True)
class BatteryState:
    # Levels already warned about in this discharge cycle (insertion order, like the TS Set).
    fired: tuple[int, ...] = ()
    # The level whose sign is up (None = no sign).
    sign: int | None = None
    no_battery_reads: int = 0
    # No battery: polling has stopped for good.
    stopped: bool = False
    # On AC at the last reading (None before the first one, so launching plugged in isn't a "plug in").
    charging: bool | None = None
    # The percent at the last reading (a crossing of the charged target needs the one before).
    last_percent: int | None = None


@dataclass(frozen=True, slots=True)
class BatteryShow:
    level: int
    percent: int
    type: Literal["show"] = "show"


@dataclass(frozen=True, slots=True)
class BatteryPlugged:
    """The charger was just connected (always celebrated); `had_sign` says a warning sign was up."""

    had_sign: bool
    type: Literal["plugged"] = "plugged"


@dataclass(frozen=True, slots=True)
class BatteryCharged:
    """Charging crossed the "charged to" target: a soft "you can unplug me"."""

    percent: int
    type: Literal["charged"] = "charged"


@dataclass(frozen=True, slots=True)
class BatteryDismiss:
    type: Literal["dismiss"] = "dismiss"


@dataclass(frozen=True, slots=True)
class BatteryStop:
    type: Literal["stop"] = "stop"


@dataclass(frozen=True, slots=True)
class BatteryNone:
    type: Literal["none"] = "none"


BatteryAction = BatteryShow | BatteryPlugged | BatteryCharged | BatteryDismiss | BatteryStop | BatteryNone


@dataclass(frozen=True, slots=True)
class BatteryStepResult:
    state: BatteryState
    action: BatteryAction


def fresh_battery() -> BatteryState:
    return BatteryState()


def battery_step(s: BatteryState, r: PowerReading, levels: Sequence[int], charged_at: int | None = None) -> BatteryStepResult:
    """One reading → the next state and what to do. Jumping over several levels at once shows only the lowest.

    Charging (any AC reading) resets the cycle, so unplugging below a level warns again; discharging only re-arms
    once the percent climbs RESET_MARGIN points above the highest level. While charging, crossing `charged_at`
    (the reading before was below it, also on AC) says so once; plugging in above it never does.
    """
    if s.stopped:
        return BatteryStepResult(s, BatteryNone())
    if not r.has_battery:
        n = s.no_battery_reads + 1
        stopped = n >= NO_BATTERY_READS
        return BatteryStepResult(replace(s, no_battery_reads=n, stopped=stopped), BatteryStop() if stopped else BatteryNone())
    base = replace(s, no_battery_reads=0, charging=r.charging, last_percent=r.percent)
    if r.charging:
        action: BatteryAction
        if s.charging is False:
            action = BatteryPlugged(had_sign=s.sign is not None)
        elif s.sign is not None:
            action = BatteryDismiss()
        elif charged_at is not None and s.charging and s.last_percent is not None and s.last_percent < charged_at <= r.percent:
            action = BatteryCharged(percent=r.percent)
        else:
            action = BatteryNone()
        return BatteryStepResult(replace(base, fired=(), sign=None), action)
    if r.percent > max(levels, default=-math.inf) + RESET_MARGIN:
        return BatteryStepResult(replace(base, fired=()), BatteryNone())
    due = [lv for lv in levels if r.percent <= lv and lv not in s.fired]
    if not due:
        return BatteryStepResult(base, BatteryNone())
    level = min(due)
    fired = tuple(dict.fromkeys([*s.fired, *(lv for lv in levels if lv >= level)]))
    return BatteryStepResult(replace(base, fired=fired, sign=level), BatteryShow(level=level, percent=r.percent))


def poll_interval(r: PowerReading | None, sign_visible: bool) -> int:
    """Ms until the next reading: quick while unplugged, so plugging in is celebrated within seconds."""
    if sign_visible:
        return 2_000  # the sign drops within 2 s of plugging in
    if r is None or not r.has_battery:
        return 5 * 60_000
    if not r.charging:
        return 10_000
    if r.percent > 90:
        return 5 * 60_000
    return 60_000


def warning_text(level: int, percent: int, levels: Sequence[int]) -> str:
    """The bubble for a level; the lowest configured level is the critical one."""
    if level == min(levels, default=math.inf):
        return "Critical! I'm about to sleep for real."
    if level == max(levels, default=-math.inf):
        return f"Battery's at {percent}%. Plug me in?"
    return f"{percent}% left! Please plug me in."
