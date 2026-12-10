"""The recipe engine: every bus event is matched against the enabled recipes, each match
runs through the injected Effects, and the outcome lands in `recipe_runs` and
recipe-runs.jsonl. Also the Recipes page's validate and test runs.
Port of the engine half of src/backend/automation/recipes.ts and main.ts `effects`."""

from __future__ import annotations

import threading
import time
from collections.abc import Callable
from datetime import timedelta
from typing import Any

from buddy.apps.actions.service import ActionsService
from buddy.apps.companion.nudges import NudgeService
from buddy.clock import Clock, to_iso
from buddy.domain.actions.entities import ActionInput
from buddy.domain.actions.input_ import schedule_at
from buddy.domain.automation.actions import Effects
from buddy.domain.automation.recipe import RateLimiter, RecipeDef, RecipeInvalid, RunResult, execute_recipe, matches_trigger, parse_recipe_def
from buddy.errors import ValidationFailed
from buddy.events import BuddyEvent
from buddy.infrastructure.db.repositories.automation import AutomationRepo
from buddy.infrastructure.system import macos
from buddy.infrastructure.ws.hub import Hub
from buddy.log import log


class LiveEffects:
    """What a recipe can do to the world: tasks through the actions service, notifications and lines through the windows."""

    def __init__(self, actions: ActionsService, hub: Hub, nudges: NudgeService, clock: Clock, changed: Callable[[], None]) -> None:
        self._actions = actions
        self._hub = hub
        self._nudges = nudges
        self._clock = clock
        self._changed = changed

    def create_task(self, title: str, due_in_minutes: float | None) -> None:
        due = self._clock.now() + timedelta(minutes=due_in_minutes) if due_in_minutes else None
        self._actions.create(ActionInput(type="task", title=title, tags="auto", schedule=schedule_at(due, None, 0) if due else None))
        self._changed()

    def notify(self, title: str, body: str) -> None:
        self._hub.post("notify", {"title": title, "body": body})

    def open_url(self, url: str) -> None:
        macos.open_url(url)

    def say(self, text: str) -> None:
        # recipe lines are chatty: DND, the caps and the gap apply
        self._nudges.request({"text": text, "mood": "happy", "nudge": {"id": f"say-{int(time.time() * 1000)}", "kind": "recipe", "priority": 3}})


def validate(raw: Any) -> RecipeDef:
    """The definition, or a 422 listing every problem."""
    try:
        return parse_recipe_def(raw)
    except RecipeInvalid as e:
        raise ValidationFailed(str(e)) from e


class RecipeEngine:
    def __init__(self, repo: AutomationRepo, fx: Effects, clock: Clock) -> None:
        self._repo = repo
        self._fx = fx
        self._clock = clock
        self._limiter = RateLimiter(lambda: self._clock.now().timestamp() * 1000)
        self._lock = threading.Lock()

    def handle(self, e: BuddyEvent) -> None:
        """Bus subscriber. A recipe that triggers itself (task.created → create task) is stopped by the rate limit."""
        for r in self._repo.list_recipes(only_enabled=True):
            try:
                d = parse_recipe_def(r.definition())
            except RecipeInvalid:
                continue  # an old or hand-edited row: the Recipes page shows it for fixing
            if not matches_trigger(d, e.type, e.payload):
                continue
            with self._lock:
                allowed = self._limiter.allow(r.id)
            at = to_iso(self._clock.now())
            if not allowed:
                self._repo.log_run(r.id, "skipped", "rate limited (possible loop)", at)
                continue
            res = execute_recipe(d, e.payload, self._fx)
            if res.state == "skipped":
                continue
            self._repo.log_run(r.id, "error" if res.state == "error" else "success", res.error or "; ".join(res.steps), at)
            log("recipe-runs", recipe=r.id, recipe_name=r.name, event=e.type, **res.to_json())

    def test(self, raw: Any, payload: dict[str, Any], live: bool) -> RunResult:
        """The Recipes page's Test button: a dry run, or for real against a sample event."""
        return execute_recipe(validate(raw), payload, self._fx, dry_run=not live)
