from __future__ import annotations

from typing import Any

from buddy.clock import Clock
from buddy.domain.habits.streaks import HabitFrequency
from buddy.errors import NotFoundError, ValidationFailed
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.repositories.habits import Habit, HabitsRepo, HabitStats


class HabitsService:
    def __init__(self, repo: HabitsRepo, bus: EventBus, clock: Clock) -> None:
        self._repo = repo
        self._bus = bus
        self._clock = clock

    def all_stats(self) -> list[HabitStats]:
        return self._repo.all_stats(self._clock.now())

    def create(self, name: str, frequency: HabitFrequency, target: int, description: str) -> Habit:
        if not name.strip():
            raise ValidationFailed("a habit needs a name")
        return self._repo.create(name.strip(), frequency, target, description)

    def update(self, habit_id: int, patch: dict[str, Any]) -> Habit:
        h = self._repo.update(habit_id, patch)
        if h is None:
            raise NotFoundError(f"no habit {habit_id}")
        return h

    def delete(self, habit_id: int) -> None:
        if not self._repo.delete(habit_id):
            raise NotFoundError(f"no habit {habit_id}")

    def log(self, habit_id: int) -> HabitStats:
        stats = self._repo.log(habit_id, self._clock.now())
        if stats is None:
            raise NotFoundError(f"no habit {habit_id}")
        self._bus.publish(BuddyEvent("habit.logged", {"habit": dict(stats.habit.__dict__), "streak": stats.streak}))
        return stats

    def undo_last(self, habit_id: int) -> None:
        if self._repo.get(habit_id) is None:
            raise NotFoundError(f"no habit {habit_id}")
        self._repo.undo_last_log(habit_id, self._clock.now())

    def find_by_name(self, name: str) -> Habit | None:
        return self._repo.find_by_name(name)
