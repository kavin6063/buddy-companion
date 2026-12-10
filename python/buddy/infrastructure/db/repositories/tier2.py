"""Tier-2 personal data: mood entries and prompt bookkeeping, the weather cache,
and the user's audio-device corrections. Ported from db/models/{mood,weather,audioOverrides}.ts.
Device names can be personal ("Sam's AirPods"): they stay in this table, never in logs."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Literal

from buddy.infrastructure.db.connection import Database

MoodSource = Literal["prompt", "command", "tray", "panel"]
PromptOutcome = Literal["pending", "answered", "dismissed", "expired"]


@dataclass(frozen=True)
class MoodRow:
    day: str
    score: int
    note: str | None
    logged_at: int
    source: str
    edited_at: int | None

    def as_dict(self) -> dict[str, Any]:
        return dict(self.__dict__)


def _mood(r: dict[str, Any]) -> MoodRow:
    score = int(r["score"])
    source = r["source"] if r["source"] in ("command", "tray", "panel") else "prompt"
    return MoodRow(
        day=r["day"],
        score=score if 1 <= score <= 5 else 3,
        note=r["note"],
        logged_at=int(r["logged_at"]),
        source=source,
        edited_at=int(r["edited_at"]) if r["edited_at"] is not None else None,
    )


class MoodRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def save(self, day: str, score: int, source: MoodSource, at_ms: float, note: str | None = None) -> None:
        """One entry per logical day: a second log updates the score and keeps the note unless a new one is given."""
        self._db.execute(
            """INSERT INTO mood_logs (day, score, note, logged_at, source) VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT(day) DO UPDATE SET score = excluded.score, note = COALESCE(excluded.note, mood_logs.note),
            source = excluded.source, edited_at = $4""",
            [day, score, note, int(at_ms), source],
        )
        self._db.execute("UPDATE mood_prompts SET outcome = 'answered' WHERE day = $1", [day])

    def set_note(self, day: str, note: str, at_ms: float) -> None:
        self._db.execute("UPDATE mood_logs SET note = $2, edited_at = $3 WHERE day = $1", [day, note or None, int(at_ms)])

    def get(self, day: str) -> MoodRow | None:
        rows = self._db.select("SELECT * FROM mood_logs WHERE day = $1", [day])
        return _mood(rows[0]) if rows else None

    def list_from(self, from_day: str) -> list[MoodRow]:
        """Entries from `from_day` (inclusive), oldest first."""
        return [_mood(r) for r in self._db.select("SELECT * FROM mood_logs WHERE day >= $1 ORDER BY day", [from_day])]

    def delete(self, day: str) -> None:
        self._db.execute("DELETE FROM mood_logs WHERE day = $1", [day])

    def wipe(self) -> None:
        self._db.execute("DELETE FROM mood_logs")
        self._db.execute("DELETE FROM mood_prompts")

    def prompt_shown(self, day: str) -> bool:
        return bool(self._db.select("SELECT day FROM mood_prompts WHERE day = $1", [day]))

    def record_prompt(self, day: str, at_ms: float) -> None:
        self._db.execute("INSERT OR IGNORE INTO mood_prompts (day, shown_at, outcome) VALUES ($1, $2, 'pending')", [day, int(at_ms)])

    def set_prompt_outcome(self, day: str, outcome: PromptOutcome) -> None:
        self._db.execute("UPDATE mood_prompts SET outcome = $2 WHERE day = $1", [day, outcome])

    def recent_prompt_outcomes(self, n: int) -> list[str]:
        """The last `n` prompts' outcomes, newest first (for the auto-pause rule)."""
        rows = self._db.select("SELECT outcome FROM mood_prompts ORDER BY day DESC LIMIT $1", [n])
        return [r["outcome"] if r["outcome"] in ("answered", "dismissed", "expired") else "pending" for r in rows]


class WeatherCacheRepo:
    """The single cached forecast (normalised, never the raw API body). Stored as the camelCase JSON the webview reads."""

    def __init__(self, db: Database) -> None:
        self._db = db

    def read_json(self) -> dict[str, Any] | None:
        rows = self._db.select("SELECT payload FROM weather_cache WHERE id = 1")
        if not rows:
            return None
        try:
            v = json.loads(rows[0]["payload"])
        except ValueError:
            return None
        return v if isinstance(v, dict) else None

    def write_json(self, fetched_at_ms: float, payload: dict[str, Any]) -> None:
        self._db.execute(
            """INSERT INTO weather_cache (id, fetched_at, payload) VALUES (1, $1, $2)
            ON CONFLICT(id) DO UPDATE SET fetched_at = excluded.fetched_at, payload = excluded.payload""",
            [int(fetched_at_ms), json.dumps(payload)],
        )

    def clear(self) -> None:
        self._db.execute("DELETE FROM weather_cache")


class AudioOverridesRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def all(self) -> dict[str, str]:
        rows = self._db.select("SELECT device_name, treat_as FROM audio_device_overrides")
        return {r["device_name"]: ("headphones" if r["treat_as"] == "headphones" else "speakers") for r in rows}

    def set(self, device_name: str, treat_as: str) -> None:
        self._db.execute(
            """INSERT INTO audio_device_overrides (device_name, treat_as) VALUES ($1, $2)
            ON CONFLICT(device_name) DO UPDATE SET treat_as = excluded.treat_as""",
            [device_name, treat_as],
        )

    def clear(self, device_name: str) -> None:
        self._db.execute("DELETE FROM audio_device_overrides WHERE device_name = $1", [device_name])

    def clear_all(self) -> None:
        self._db.execute("DELETE FROM audio_device_overrides")
