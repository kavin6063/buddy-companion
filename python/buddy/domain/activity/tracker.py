"""What one stretch between two overlay reports is worth."""

from __future__ import annotations

from typing import Final

# A gap longer than this (sleep, the overlay reloading, the app closed) is not time spent: at most this much is credited.
MAX_GAP_S: Final = 30.0
# No keyboard or mouse input for this long means the user stepped away.
IDLE_LIMIT_S: Final = 120.0


def credit_interval(gap_s: float, *, visible: bool, idle_s: float, coding: bool) -> tuple[int, int]:
    """Whole seconds to credit for the gap since the last report: (active, coding).

    Active needs the overlay on screen and the user at the Mac; coding counts only on top of that (a coding app left in
    front while the user is away is not coding time)."""
    if not visible or idle_s >= IDLE_LIMIT_S:
        return 0, 0
    secs = round(max(0.0, min(gap_s, MAX_GAP_S)))
    return secs, secs if coding else 0
