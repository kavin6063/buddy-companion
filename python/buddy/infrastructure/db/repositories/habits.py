"""Habits and their logs: the stored rows, streak refreshes and the stats the Habits page and the chat tools read."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from buddy.clock import parse_iso, to_iso
from buddy.domain.habits.streaks import HabitFrequency, best_hour, compute_streak, day_key, period_key
from buddy.infrastructure.db.connection import Database


@dataclass(frozen=True)
class Habit:
    id: int
    name: str
    description: str
    frequency: HabitFrequency
    target: int
    streak: int
    best_streak: int
    is_archived: int
    created_at: str


@dataclass(frozen=True)
class HabitStats:
    habit: Habit
    done_this_period: int
    streak: int
    best_hour: int | None
    last7: tuple[bool, ...] = ()  # oldest → newest

    def as_dict(self) -> dict[str, Any]:
        """The camelCase shape the webview reads."""
        return {
            "habit": dict(self.habit.__dict__),
            "doneThisPeriod": self.done_this_period,
            "streak": self.streak,
            "bestHour": self.best_hour,
            "last7": list(self.last7),
        }


def _habit(r: dict[str, Any]) -> Habit:
    return Habit(**r)


class HabitsRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    def list_rows(self, include_archived: bool = False) -> list[Habit]:
        where = "" if include_archived else "WHERE is_archived = 0"
        return [_habit(r) for r in self._db.select(f"SELECT * FROM habits {where} ORDER BY id")]

    def get(self, habit_id: int) -> Habit | None:
        rows = self._db.select("SELECT * FROM habits WHERE id = $1", [habit_id])
        return _habit(rows[0]) if rows else None

    def find_by_name(self, name: str) -> Habit | None:
        rows = self._db.select("SELECT * FROM habits WHERE is_archived = 0 AND name LIKE $1 ORDER BY id LIMIT 1", [f"%{name}%"])
        return _habit(rows[0]) if rows else None

    def create(self, name: str, frequency: HabitFrequency = "daily", target: int = 1, description: str = "") -> Habit:
        r = self._db.execute("INSERT INTO habits (name, description, frequency, target) VALUES ($1, $2, $3, $4)", [name, description, frequency, target])
        habit = self.get(r.last_insert_id)
        if habit is None:
            raise RuntimeError("habit not found after insert")
        return habit

    def logs(self, habit_id: int, now: datetime, since_days: int = 400) -> list[datetime]:
        since = to_iso(now - timedelta(days=since_days))
        rows = self._db.select("SELECT logged_at FROM habit_logs WHERE habit_id = $1 AND logged_at >= $2 ORDER BY logged_at", [habit_id, since])
        return [parse_iso(r["logged_at"]) for r in rows]

    def log(self, habit_id: int, now: datetime) -> HabitStats | None:
        """Records one completion and refreshes the stored streak (same as the TS model)."""
        h = self.get(habit_id)
        if h is None:
            return None
        self._db.execute("INSERT INTO habit_logs (habit_id, logged_at) VALUES ($1, $2)", [habit_id, to_iso(now)])
        logs = self.logs(habit_id, now)
        streak = compute_streak(logs, h.frequency, h.target, now)
        self._db.execute("UPDATE habits SET streak = $1, best_streak = MAX(best_streak, $1) WHERE id = $2", [streak, habit_id])
        return self.stats(habit_id, now)

    def update(self, habit_id: int, patch: dict[str, Any]) -> Habit | None:
        """Changes the given columns (name, description, frequency, target, is_archived); unknown keys are ignored."""
        cols = [c for c in ("name", "description", "frequency", "target", "is_archived") if c in patch]
        if cols:
            sets = ", ".join(f"{c} = ${i + 1}" for i, c in enumerate(cols))
            self._db.execute(f"UPDATE habits SET {sets} WHERE id = ${len(cols) + 1}", [patch[c] for c in cols] + [habit_id])
        return self.get(habit_id)

    def delete(self, habit_id: int) -> bool:
        self._db.execute("DELETE FROM habit_logs WHERE habit_id = $1", [habit_id])
        return self._db.execute("DELETE FROM habits WHERE id = $1", [habit_id]).rows_affected > 0

    def undo_last_log(self, habit_id: int, now: datetime) -> None:
        self._db.execute("DELETE FROM habit_logs WHERE id = (SELECT id FROM habit_logs WHERE habit_id = $1 ORDER BY logged_at DESC LIMIT 1)", [habit_id])
        h = self.get(habit_id)
        if h is not None:
            streak = compute_streak(self.logs(habit_id, now), h.frequency, h.target, now)
            self._db.execute("UPDATE habits SET streak = $1, best_streak = MAX(best_streak, $1) WHERE id = $2", [streak, habit_id])

    def stats(self, habit_id: int, now: datetime) -> HabitStats | None:
        habit = self.get(habit_id)
        if habit is None:
            return None
        logs = self.logs(habit_id, now)
        cur = period_key(now, habit.frequency)
        days = {day_key(log) for log in logs}
        last7 = tuple(day_key(now - timedelta(days=6 - i)) in days for i in range(7))
        return HabitStats(
            habit=habit,
            done_this_period=sum(1 for log in logs if period_key(log, habit.frequency) == cur),
            streak=compute_streak(logs, habit.frequency, habit.target, now),
            best_hour=best_hour(logs),
            last7=last7,
        )

    def all_stats(self, now: datetime) -> list[HabitStats]:
        return [s for h in self.list_rows() if (s := self.stats(h.id, now)) is not None]

    def at_risk(self, now: datetime) -> list[HabitStats]:
        """Habits with a live streak that aren't done yet this period."""
        return [s for s in self.all_stats(now) if s.streak > 0 and s.done_this_period < s.habit.target]


__all__ = ["Habit", "HabitStats", "HabitsRepo", "day_key"]
