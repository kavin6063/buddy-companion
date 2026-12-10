"""Mood exports (the pure half of src/backend/sync/tier2Data.ts). Mood entries are the user's own words, so the
service writes these only where the user asks.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Final

from buddy.clock import to_iso
from buddy.domain.mood.reply import MoodScore, MoodSource

MOOD_LABELS_TEXT: Final[dict[int, str]] = {1: "Rough", 2: "Low", 3: "Okay", 4: "Good", 5: "Great"}
"""Score words shared by exports and the UI faces (src/backend/sync/moodLabels.ts, moodFaces.ts mirror these)."""

_NEEDS_QUOTES = re.compile(r'[",\n]')


@dataclass(frozen=True, slots=True)
class MoodLog:
    """A `mood_logs` row (src/backend/db/models/mood.ts MoodLog)."""

    day: str
    score: MoodScore
    note: str | None
    logged_at: int
    """Epoch ms."""
    source: MoodSource
    edited_at: int | None = None


def _esc(v: str | int | None) -> str:
    s = "" if v is None else str(v)
    return f'"{s.replace(chr(34), chr(34) * 2)}"' if _NEEDS_QUOTES.search(s) else s


def moods_to_csv(rows: Sequence[MoodLog]) -> str:
    """CSV: day, score, label, note, logged_at (ISO), source."""
    head = "day,score,label,note,logged_at,source"
    lines = [
        ",".join(
            _esc(v)
            for v in (
                r.day,
                r.score,
                MOOD_LABELS_TEXT[r.score],
                r.note,
                to_iso(datetime.fromtimestamp(r.logged_at / 1000, UTC)),
                r.source,
            )
        )
        for r in rows
    ]
    return "\n".join([head, *lines]) + "\n"


def moods_to_markdown(rows: Sequence[MoodLog]) -> str:
    """Markdown: one line per day."""
    body = "\n".join(f"- {r.day}: {MOOD_LABELS_TEXT[r.score]} ({r.score}/5){f' — {r.note}' if r.note else ''}" for r in rows)
    return f"# Mood\n\n{body}\n"
