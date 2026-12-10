"""WMO weather codes as Open-Meteo returns them (PRD Tier 2 §4.5). Port of src/backend/weather/codes.ts.

Also home to the two JavaScript number semantics the weather TS leaned on (``Math.round`` and ``Number(str)``), so the
Python output matches the webview's digit for digit.
"""

from __future__ import annotations

import math
import re
from typing import Final


def js_round(x: float) -> int:
    """JavaScript ``Math.round``: halves go up (2.5 → 3, -2.5 → -2), unlike Python's banker's ``round``."""
    return math.floor(x + 0.5)


_DEC: Final = re.compile(r"[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?")
_RADIX: Final = re.compile(r"0([xX][0-9a-fA-F]+|[oO][0-7]+|[bB][01]+)")


def js_number(s: str) -> float:
    """JavaScript ``Number(s)`` for config strings: trimmed, "" is 0, junk is NaN (Python's float() would accept "inf", "1_0")."""
    t = s.strip()
    if not t:
        return 0.0
    if _DEC.fullmatch(t):
        return float(t)
    if _RADIX.fullmatch(t):
        return float(int(t, 0))
    if t in ("Infinity", "+Infinity"):
        return math.inf
    if t == "-Infinity":
        return -math.inf
    return math.nan


def is_rain(c: float) -> bool:
    """Drizzle, rain, freezing rain, showers and thunderstorms."""
    return (51 <= c <= 67) or (80 <= c <= 82) or c >= 95


def is_snow(c: float) -> bool:
    return (71 <= c <= 77) or c in (85, 86)


def condition_label(c: float) -> str:
    """A short label for text: "partly cloudy", "raining"…"""
    if c == 0:
        return "clear"
    if c == 1:
        return "mostly clear"
    if c == 2:
        return "partly cloudy"
    if c == 3:
        return "cloudy"
    if c in (45, 48):
        return "foggy"
    if 51 <= c <= 57:
        return "drizzling"
    if 61 <= c <= 67:
        return "raining"
    if is_snow(c):
        return "snowing"
    if 80 <= c <= 82:
        return "showers"
    if c >= 95:
        return "thunderstorms"
    return "unsettled"


def fmt_hour(h: int, hour12: bool = True) -> str:
    """ "4 pm" from an API hour (the location's local hour, never the Mac's clock)."""
    if hour12:
        return f"{h % 12 or 12} {'am' if h < 12 else 'pm'}"
    return f"{h:02d}:00"


def to_display_temp(c: float, units: str) -> str:
    """Rounded degrees in the user's units ("F" converts; anything else is Celsius)."""
    return f"{js_round(c * 9 / 5 + 32)}°" if units == "F" else f"{js_round(c)}°"
