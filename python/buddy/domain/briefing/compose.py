"""The daily briefing's words (PRD §5.5): a template, no LLM. Pure; the greeting variant and closing are injected.

Port of src/backend/briefing/compose.ts. Bubble lengths are UTF-16 code units, like JavaScript's ``.length``.
"""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal, NamedTuple

from buddy.domain.lines.schema import js_len

BriefingMode = Literal["full", "short"]
DayPart = Literal["morning", "afternoon", "evening"]


@dataclass(frozen=True, slots=True)
class BriefingExtra:
    """A clause another feature adds to the briefing (mirrors src/backend/briefing/extras.ts)."""

    id: str
    order: float
    """Lower comes first."""
    text: str
    """The clause for the bubble (a short sentence)."""
    detail: str | None = None
    """Longer wording for the detail line when the clause doesn't fit."""


@dataclass(frozen=True, slots=True)
class BriefingFacts:
    name: str
    now: datetime
    tasks_today: int
    overdue: int
    reminders: Sequence[datetime]
    """Pending reminder times today, earliest first."""


@dataclass(frozen=True, slots=True)
class ComposeOpts:
    mode: BriefingMode
    """"short" is the afternoon version after the briefing window ends."""
    show_overdue: bool
    hour12: bool
    variant: int
    """Which of the 3 greetings for this time of day (0-2)."""
    closing: str | None = None
    """An optional encouraging line ("briefing.closing"), added when it fits."""
    extras: Sequence[BriefingExtra] = ()
    """Clauses from other features (weather), appended after the reminders when they fit."""


class Briefing(NamedTuple):
    text: str
    detail: str
    """Extras that didn't fit the bubble, as a smaller second line."""


MAX_BRIEFING_CHARS: Final = 140

GREETINGS: Final[dict[DayPart, tuple[str, str, str]]] = {
    "morning": ("Good morning", "Morning", "Rise and shine"),
    "afternoon": ("Good afternoon", "Afternoon", "Hey there"),
    "evening": ("Good evening", "Evening", "Hi there"),
}


def day_part(hour: int) -> DayPart:
    """Morning before 12:00, afternoon until 17:00, evening after."""
    if 4 <= hour < 12:
        return "morning"
    if 12 <= hour < 17:
        return "afternoon"
    return "evening"


def _plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def clock(d: datetime, hour12: bool) -> str:
    """ "5 pm", "11:30 am" or "17:00"; minutes dropped on the hour in 12-hour form."""
    h, m = d.hour, d.minute
    if not hour12:
        return f"{h:02d}:{m:02d}"
    return f"{h % 12 or 12}{f':{m:02d}' if m else ''} {'am' if h < 12 else 'pm'}"


def _greeting(f: BriefingFacts, variant: int) -> str:
    g = GREETINGS[day_part(f.now.hour)]
    return f"{g[variant % len(g)]}{f', {f.name}' if f.name else ''}!"


def _next_reminder(f: BriefingFacts) -> datetime | None:
    return next((r for r in f.reminders if r > f.now), None)


def _reminder_phrase(f: BriefingFacts, hour12: bool) -> str:
    """ "1 reminder at 5 pm" / "2 reminders, first at 11 am" / "2 reminders" (all past)."""
    nxt = _next_reminder(f)
    n = len(f.reminders)
    if nxt is None:
        return _plural(n, "reminder")
    return f"1 reminder at {clock(nxt, hour12)}" if n == 1 else f"{_plural(n, 'reminder')}, first at {clock(nxt, hour12)}"


def _body(f: BriefingFacts, o: ComposeOpts, with_reminders: bool) -> str:
    overdue = f.overdue if o.show_overdue else 0
    rem = with_reminders and len(f.reminders) > 0
    if o.mode == "short":
        return f"{_plural(f.tasks_today, 'task')} left today." if f.tasks_today else "Nothing left on the list today."
    if not f.tasks_today and not overdue and not f.reminders:
        return "Your day is wide open. Want to add something?"
    tasks = f"{_plural(f.tasks_today, 'task')} today" if f.tasks_today else "Nothing due today"
    if overdue:
        nxt = _next_reminder(f)
        lead = "First reminder" if len(f.reminders) == 1 else f"{_plural(len(f.reminders), 'reminder')}, first"
        tail = f" {lead} at {clock(nxt, o.hour12)}." if rem and nxt is not None else ""
        return f"{tasks} and {overdue} overdue.{tail}"
    if not f.tasks_today:
        return f"{re.sub(r'^(\d+ reminders?)', r'\1 today', _reminder_phrase(f, o.hour12), count=1)}." if rem else "Nothing due today."
    return f"{tasks}, {_reminder_phrase(f, o.hour12)}." if rem else f"{tasks}."


def compose_briefing(f: BriefingFacts, o: ComposeOpts) -> str:
    """The briefing bubble, ≤ 140 characters (the reminder detail goes first when it's too long)."""
    return compose_full(f, o).text


def compose_full(f: BriefingFacts, o: ComposeOpts) -> Briefing:
    """Bubble text plus the detail line of extras that didn't fit. Extras come before the closing."""
    g = _greeting(f, o.variant)
    text = f"{g} {_body(f, o, True)}"
    if js_len(text) > MAX_BRIEFING_CHARS:
        text = f"{g} {_body(f, o, False)}"
    overflow: list[str] = []
    for e in sorted(o.extras, key=lambda x: x.order):
        if js_len(text) + js_len(e.text) + 1 <= MAX_BRIEFING_CHARS:
            text += f" {e.text}"
        else:
            overflow.append(e.detail if e.detail is not None else e.text)
    if o.closing and js_len(text) + js_len(o.closing) + 1 <= MAX_BRIEFING_CHARS:
        text += f" {o.closing}"
    return Briefing(text=text, detail=" ".join(overflow))


_DEC = re.compile(r"[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?")
_RADIX = re.compile(r"0([xX][0-9a-fA-F]+|[oO][0-7]+|[bB][01]+)")


def _js_number(s: str) -> float:
    """JavaScript ``Number(s)`` for strings: trimmed, "" is 0, junk is NaN."""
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


def briefing_mode(now: datetime, window_end: str, afternoon: str) -> BriefingMode | None:
    """Full briefing before the window ends, then the short one or none."""
    parts = [_js_number(p) for p in window_end.split(":")]
    h = parts[0]
    m = parts[1] if len(parts) > 1 else math.nan
    mins = now.hour * 60 + now.minute
    end = (h if math.isfinite(h) else 14) * 60 + (m if math.isfinite(m) else 0)
    # 04:00 starts the logical day, so 00:00-03:59 still counts as "after the window"
    if 4 * 60 <= mins < end:
        return "full"
    return None if afternoon == "skip" else "short"
