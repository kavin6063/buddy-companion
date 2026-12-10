"""Chat tools for automation recipes, focus sessions and long-term memory."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, Literal

from pydantic import Field

from buddy.apps.automation.focus import FocusService
from buddy.apps.chat.toolkit.base import Args, NoArgs, Tool, ToolResult, TurnContext
from buddy.infrastructure.db.repositories.automation import AutomationRepo, validate_recipe


class CreateRecipe(Args):
    name: str = Field(min_length=1, max_length=80, description="A short name for the recipe")
    trigger: Literal["task.created", "task.completed", "habit.logged", "focus.started", "focus.ended", "time.daily"] = Field(description="When it runs")
    time: str = Field("09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$", description="For time.daily only: HH:MM, 24-hour")
    action: Literal["notify", "create_task", "open_url", "buddy_say"] = Field(description="What it does")
    text: str = Field(min_length=1, max_length=300, description="The notification text, task title, URL, or what the buddy says")


class StartFocus(Args):
    minutes: int = Field(25, ge=1, le=240, description="Length in minutes")
    label: str = Field("", max_length=80, description="What they're focusing on")


class Remember(Args):
    fact: str = Field(min_length=3, max_length=300, description="The fact, in the third person: 'Prefers tea over coffee'")


class AutomationTools:
    def __init__(self, automation: AutomationRepo, focus: FocusService, remember: Callable[[str], None]) -> None:
        self._automation = automation
        self._focus = focus
        self._remember = remember

    def tools(self) -> list[Tool[Any]]:
        return [
            Tool("create_recipe", "Create an automation recipe: when TRIGGER happens, do ACTION.", CreateRecipe, self.create_recipe),
            Tool("start_focus", "Start a focus (pomodoro) session.", StartFocus, self.start_focus),
            Tool("stop_focus", "End the current focus session.", NoArgs, self.stop_focus),
            Tool("remember", "Save a long-term fact the user told you about themselves (preferences, routines, people).", Remember, self.remember),
        ]

    def create_recipe(self, a: CreateRecipe, ctx: TurnContext) -> ToolResult:
        param_key = {"notify": "body", "create_task": "title", "open_url": "url", "buddy_say": "text"}[a.action]
        params = {param_key: a.text}
        if a.action == "notify":
            params["title"] = a.name
        error = validate_recipe(a.trigger, a.time, a.action, params)
        if error is not None:
            return ToolResult(False, error, "Couldn't create recipe")
        trigger_def: dict[str, Any] = {"type": a.trigger}
        if a.trigger == "time.daily":
            trigger_def["params"] = {"time": a.time}
        recipe_id = self._automation.create_recipe(a.name, trigger_def, [{"type": a.action, "params": params}])
        return ToolResult(True, f'created recipe #{recipe_id} "{a.name}"', f"⚙️ {a.name}", f"Recipe “{a.name}” is set up ⚙️", facts=[a.name])

    def start_focus(self, a: StartFocus, ctx: TurnContext) -> ToolResult:
        self._focus.start(a.minutes, a.label)
        return ToolResult(
            True, f"focus started for {a.minutes} minutes", f"🎯 Focus {a.minutes}m", f"Focus mode on for {a.minutes} minutes 🎯 You got this!", facts=[str(a.minutes)]
        )

    def stop_focus(self, a: NoArgs, ctx: TurnContext) -> ToolResult:
        s = self._focus.end()
        if s is None:
            return ToolResult(False, "no focus session is running", "🎯 No focus session", "There's no focus session running right now.")
        return ToolResult(True, "focus ended", "🎯 Focus ended", "Focus session done — nice work! 🙌")

    def remember(self, a: Remember, ctx: TurnContext) -> ToolResult:
        self._remember(a.fact)
        return ToolResult(True, "saved", f"🧠 {a.fact}", "Got it, I'll remember that 🧠")
