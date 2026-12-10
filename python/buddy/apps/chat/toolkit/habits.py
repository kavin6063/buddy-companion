"""Chat tools for habits: start tracking one, log one (picked from the user's existing habits), list them."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import Field

from buddy.apps.chat.toolkit.base import Args, NoArgs, Tool, ToolResult, TurnContext
from buddy.clock import Clock
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.repositories.habits import HabitsRepo


class CreateHabit(Args):
    name: str = Field(min_length=1, max_length=80, description="The habit, short: 'Reading', 'Drink 8 glasses of water'")
    frequency: Literal["daily", "weekly"] = Field("daily", description="How often it's meant to happen")
    target: int = Field(1, ge=1, le=50, description="Times per day or week")


class LogHabit(Args):
    name: str = Field(min_length=1, description="Which of the user's habits they did")


class HabitTools:
    def __init__(self, habits: HabitsRepo, bus: EventBus, clock: Clock) -> None:
        self._habits = habits
        self._bus = bus
        self._clock = clock

    def tools(self) -> list[Tool[Any]]:
        return [
            Tool("create_habit", "Start tracking a new habit.", CreateHabit, self.create),
            Tool(
                "log_habit",
                "Record that the user just did one of their habits ('I did my reading').",
                LogHabit,
                self.log,
                enums=lambda ctx: {"name": list(ctx.habits)},
                available=lambda ctx: bool(ctx.habits),
            ),
            Tool("list_habits", "List the user's habits with their streaks.", NoArgs, self.list_habits),
        ]

    def create(self, a: CreateHabit, ctx: TurnContext) -> ToolResult:
        h = self._habits.create(a.name, a.frequency, a.target)
        when = "every week" if h.frequency == "weekly" else "every day"
        return ToolResult(
            True,
            f'tracking habit #{h.id} "{h.name}" ({h.frequency}, target {h.target})',
            f"🌱 {h.name}",
            f"Started tracking “{h.name}” {when} 🌱 Tell me when you do it!",
            facts=[h.name],
        )

    def log(self, a: LogHabit, ctx: TurnContext) -> ToolResult:
        h = next((x for x in self._habits.list_rows() if x.name == a.name), None)
        if h is None:
            return ToolResult(False, f"no habit named {a.name!r}; offer to start tracking it", "Habit not found")
        s = self._habits.log(h.id, self._clock.now())
        n = s.streak if s is not None else 0
        self._bus.publish(BuddyEvent("habit.logged", {"habit": {"name": h.name, "id": h.id}, "streak": n}))
        say = f"Logged {h.name}! That's {n} in a row 🔥" if n > 1 else f"Logged {h.name}! Great start 🌱"
        return ToolResult(True, f'logged "{h.name}", streak now {n}', f"🔥 {h.name} · {n}", say, facts=[h.name])

    def list_habits(self, a: NoArgs, ctx: TurnContext) -> ToolResult:
        stats = self._habits.all_stats(self._clock.now())
        if not stats:
            return ToolResult(True, "no habits yet", "🌱 0 habits", "No habits yet — want to start one? 🌱")
        result = "\n".join(
            f'"{s.habit.name}": streak {s.streak}, {s.done_this_period}/{s.habit.target} this {"week" if s.habit.frequency == "weekly" else "day"}' for s in stats
        )
        say = "Your habits:\n" + "\n".join(f"- {s.habit.name}: {s.streak} day streak{' ✓' if s.done_this_period >= s.habit.target else ''}" for s in stats)
        return ToolResult(True, result, f"🌱 {len(stats)} habits", say, facts=[s.habit.name for s in stats[:8]])
