"""When to ask "how are you?" (PRD Tier 2 §5.4-5.5). Pure: the caller feeds it the clock and the DB facts.

Port of src/backend/mood/schedule.ts.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final, Literal

MoodBand = Literal["low", "mid", "high"]
PromptOutcome = Literal["pending", "answered", "dismissed", "expired"]


@dataclass(frozen=True, slots=True)
class _Mood:
    after_briefing_ms: int = 10 * 60_000
    """Wait after the briefing was shown before asking."""
    retry_ms: int = 30 * 60_000
    """A dropped or queued prompt is retried this much later, `max_tries` times."""
    max_tries: int = 4
    pause_after_skips: int = 3
    """Skipped prompted days in a row that pause the check-in, and for how long."""
    pause_ms: int = 7 * 86_400_000
    prompt_ms: int = 30_000
    """The prompt bubble times out after this (then counts as a skip)."""


MOOD: Final = _Mood()


@dataclass(frozen=True, slots=True)
class AskWindow:
    start: str
    """ "HH:mm" local, inclusive."""
    end: str
    """ "HH:mm" local, exclusive."""


@dataclass(frozen=True, slots=True)
class AskFacts:
    enabled: bool
    paused_until: int | None
    """Epoch ms, or None when not paused."""
    logged_today: bool
    prompted_today: bool
    briefing_shown_at: int | None
    """When today's briefing was shown (epoch ms), or None when none (disabled, skipped, not yet)."""
    briefing_pending: bool
    tries: int
    window: AskWindow


def hm_to_minutes(s: str) -> int:
    """ "HH:mm" → minutes after midnight. Junk parts count as 0, like the JS `Number(x) || 0`, so a bad config
    value never throws inside the scheduler tick."""

    def part(p: str) -> int:
        try:
            return int(p)
        except ValueError:
            return 0

    h, _, m = s.partition(":")
    return part(h) * 60 + part(m)


def _ms(dt: datetime) -> int:
    return round(dt.timestamp() * 1000)


def may_ask(f: AskFacts, now: datetime) -> bool:
    """Eligible when enabled, not paused, nothing logged or shown today, inside the window, and clear of the briefing."""
    if not f.enabled or f.logged_today or f.prompted_today or f.tries >= MOOD.max_tries:
        return False
    now_ms = _ms(now)
    if f.paused_until is not None and f.paused_until > now_ms:
        return False
    loc = now.astimezone()
    mins = loc.hour * 60 + loc.minute
    if mins < hm_to_minutes(f.window.start) or mins >= hm_to_minutes(f.window.end):
        return False
    if f.briefing_pending:
        return False
    return not (f.briefing_shown_at is not None and now_ms - f.briefing_shown_at < MOOD.after_briefing_ms)


def window_end(now: datetime, end: str) -> int:
    """Epoch ms when today's prompt window ends (the nudge's TTL). Wall-clock arithmetic on the naive local date,
    so an out-of-range "25:00" rolls into tomorrow like JS setHours instead of raising."""
    loc = now.astimezone()
    naive = datetime(loc.year, loc.month, loc.day) + timedelta(minutes=hm_to_minutes(end))
    return _ms(naive.astimezone())


def should_pause(outcomes: Sequence[PromptOutcome]) -> bool:
    """Three prompted days in a row ending in dismissed/expired → pause for 7 days. Newest first; pending
    (today's open prompt) is ignored so it neither counts nor breaks the streak."""
    recent = [o for o in outcomes if o != "pending"][: MOOD.pause_after_skips]
    return len(recent) == MOOD.pause_after_skips and all(o in ("dismissed", "expired") for o in recent)


def band_of(score: int) -> MoodBand:
    if score <= 2:
        return "low"
    return "mid" if score == 3 else "high"
