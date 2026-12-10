"""The pure half of saving a mood (port of src/backend/mood/store.ts): validate the score, reply by band, and
switch gentle mode on for a low one. The service does the DB write, the bus event and passes the line picker.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal, TypeGuard

from buddy.domain.dnd.parse import end_of_logical_day
from buddy.domain.mood.schedule import MoodBand, band_of

MoodScore = Literal[1, 2, 3, 4, 5]
MoodSource = Literal["prompt", "command", "tray", "panel"]

FALLBACK: Final[dict[MoodBand, str]] = {
    "low": "Thanks for telling me. I'm right here.",
    "mid": "Okay is okay. Thanks.",
    "high": "Love that for you!",
}
"""Said when the line bank has nothing for `mood.<band>`."""


@dataclass(frozen=True, slots=True)
class MoodSaved:
    band: MoodBand
    reply: str
    gentle_until_ms: int | None
    """Gentle mode until this time (end of the logical day, 04:00 next) in epoch ms, or None."""


def is_mood_score(n: object) -> TypeGuard[MoodScore]:
    """An integer 1-5. Bools are rejected (they are ints in Python but never a score); 3.0 passes like JS."""
    if isinstance(n, bool) or not isinstance(n, int | float):
        return False
    return float(n).is_integer() and 1 <= n <= 5


def mood_reply(score: int, *, gentle_enabled: bool, now: datetime, pick: Callable[[str, str], str]) -> MoodSaved:
    """The band, the reply line (`pick(ctx, fallback)`, ctx `mood.low|mid|high`) and gentle mode for a low score.
    `gentle_enabled` is config `mood_gentle_mode != "no"`."""
    band = band_of(score)
    reply = pick(f"mood.{band}", FALLBACK[band])
    gentle = round(end_of_logical_day(now).timestamp() * 1000) if band == "low" and gentle_enabled else None
    return MoodSaved(band=band, reply=reply, gentle_until_ms=gentle)
