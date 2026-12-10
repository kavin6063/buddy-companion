"""Rule-based suggestions first (cheap, reliable); the model only phrases the one-line day summary.
Every `proactivity_hours` the buddy says the first suggestion, as a P2 nudge. Port of src/backend/proactivity.ts
and the cadence half of main.ts."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime
from typing import Any, Final

from buddy.apps.actions.service import ActionsService
from buddy.apps.companion.nudges import NudgeService, now_ms
from buddy.clock import Clock
from buddy.infrastructure.db.repositories.automation import AutomationRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.habits import HabitsRepo
from buddy.infrastructure.ollama.client import OllamaClient
from buddy.log import log

TICK_S: Final = 30.0
# The first nudge comes ~10 minutes after launch at the default cadence.
FIRST_OFFSET_MS: Final = 50 * 60_000


def _suggestion(kind: str, text: str, accept: str | None = None) -> dict[str, Any]:
    return {"kind": kind, "text": text} | ({"accept": accept} if accept else {})


class ProactivityService:
    def __init__(
        self, actions: ActionsService, habits: HabitsRepo, automation: AutomationRepo, config: ConfigRepo, ollama: OllamaClient, nudges: NudgeService, clock: Clock
    ) -> None:
        self._actions = actions
        self._habits = habits
        self._automation = automation
        self._config = config
        self._ollama = ollama
        self._nudges = nudges
        self._clock = clock
        self._last = now_ms() - FIRST_OFFSET_MS

    def suggestions(self, now: datetime | None = None) -> list[dict[str, Any]]:
        now = (now or self._clock.now()).astimezone()
        out: list[dict[str, Any]] = []
        overdue = self._actions.overdue()
        if overdue:
            one = len(overdue) == 1
            out.append(
                _suggestion(
                    "task",
                    f'"{overdue[0].title}" is overdue. Snooze it or knock it out?' if one else f"{len(overdue)} tasks are overdue — want to triage them?",
                    f'Snooze "{overdue[0].title}" by 60 minutes' if one else "List my overdue tasks",
                )
            )
        for s in self._habits.at_risk(now):
            if (s.best_hour is not None and now.hour >= s.best_hour) or now.hour >= 20:
                usual = f" (you usually do it around {s.best_hour}:00)" if s.best_hour is not None else ""
                out.append(_suggestion("habit", f'Your {s.streak}-day "{s.habit.name}" streak is waiting for today{usual}.', f"Log habit {s.habit.name}"))
        out += self._recipe_suggestion()
        if not out:
            open_tasks = [v for v in self._actions.list_views("open", limit=20) if v.type == "task"]
            if open_tasks and self._actions.stats()["doneToday"] == 0 and now.hour >= 11:
                out.append(_suggestion("task", f'Nothing ticked off yet today. Maybe start with "{open_tasks[0].title}"?'))
        return out

    def _recipe_suggestion(self) -> list[dict[str, Any]]:
        """A daily nudge for the first consistent habit that no recipe mentions yet."""
        recipes_text = ""
        for s in self._habits.all_stats(self._clock.now()):
            if s.habit.frequency != "daily" or s.best_hour is None or s.streak < 3:
                continue
            recipes_text = recipes_text or json.dumps([r.actions for r in self._automation.list_recipes()]).lower()
            if s.habit.name.lower() in recipes_text:
                continue
            hh = f"{max(0, s.best_hour - 1):02d}"
            name = s.habit.name
            return [
                _suggestion(
                    "recipe",
                    f'You do "{name}" around {s.best_hour}:00. Want a daily nudge at {hh}:00?',
                    f'Create a recipe named "{name} nudge": trigger time.daily at {hh}:00, action buddy_say "Time for {name}!"',
                )
            ]
        return []

    def summarize_day(self) -> str:
        """A short encouraging status from the model; the plain facts when it can't be reached."""
        stats = self._actions.stats()
        habits = ", ".join(f"{s.habit.name} streak {s.streak}" for s in self._habits.all_stats(self._clock.now())) or "none"
        now = self._clock.now().astimezone()
        facts = f"Open tasks: {stats['open']}, overdue: {stats['overdue']}, done today: {stats['doneToday']}. Habits: {habits}. Time: {now:%a %H:%M}."
        try:
            reply = self._ollama.chat(
                self._config.get("chat_model"),
                [
                    {"role": "system", "content": "You are a friendly desktop buddy. In ONE short sentence (max 20 words), give an encouraging, specific status nudge."},
                    {"role": "user", "content": facts},
                ],
                temperature=0.7,
            )
        except Exception as e:
            log("proactivity", level="warn", error=repr(e))
            return facts
        text = reply.content.strip().strip('"')
        log("proactivity", facts=facts, text=text)
        return text or facts

    def maybe_suggest(self) -> None:
        """Says the first suggestion when `proactivity_hours` have passed since the last one (0 = off)."""
        try:
            hours = float(self._config.get("proactivity_hours") or 0)
        except ValueError:
            return
        if hours <= 0 or now_ms() - self._last < hours * 3_600_000:
            return
        self._last = now_ms()
        first = next(iter(self.suggestions()), None)
        if first is not None:
            self._nudges.request(
                {"text": first["text"], "mood": "curious", "suggestion": first, "nudge": {"id": f"suggest-{int(now_ms())}", "kind": "suggestion", "priority": 2}}
            )

    async def run_forever(self) -> None:
        while True:
            try:
                await asyncio.to_thread(self.maybe_suggest)
            except Exception as e:
                log("server", level="error", where="proactivity", error=repr(e))
            await asyncio.sleep(TICK_S)
