"""Recipes: "when <trigger>, if <conditions>, do <actions>". Validation of the stored or
typed definition (it is JSON from the UI, a file or the database, so untrusted), trigger
matching, one run with retries, and the loop guard. Port of src/backend/automation/recipes.ts."""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Final, Literal, TypeGuard

from buddy.domain.automation.actions import ACTION_TYPES, ActionType, Effects, RecipeAction, describe_action, run_action
from buddy.domain.automation.conditions import CONDITION_OPS, Condition, ConditionOp, Scalar, eval_conditions

TRIGGER_TYPES: Final = (
    "task.created",
    "task.completed",
    "task.overdue",
    "habit.logged",
    "habit.streak_broken",
    "focus.started",
    "focus.ended",
    "time.daily",
    "git.pushed",
)


@dataclass(frozen=True, slots=True)
class Trigger:
    type: str
    params: dict[str, Scalar] = field(default_factory=dict)

    def to_json(self) -> dict[str, Any]:
        return {"type": self.type, "params": dict(self.params)} if self.params else {"type": self.type}


@dataclass(frozen=True, slots=True)
class RecipeDef:
    trigger: Trigger
    conditions: tuple[Condition, ...]
    actions: tuple[RecipeAction, ...]

    def to_json(self) -> dict[str, Any]:
        return {
            "trigger": self.trigger.to_json(),
            "conditions": [c.to_json() for c in self.conditions],
            "actions": [a.to_json() for a in self.actions],
        }


class RecipeInvalid(ValueError):
    """The definition doesn't fit the schema; the message lists every problem as "path: what"."""


def _scalar(v: Any) -> TypeGuard[Scalar]:
    return isinstance(v, str | int | float) and not isinstance(v, bool) and not (isinstance(v, float) and not math.isfinite(v))


def _params(v: Any, path: str, errors: list[str]) -> dict[str, Scalar]:
    if not isinstance(v, dict):
        errors.append(f"{path}: expected an object")
        return {}
    out: dict[str, Scalar] = {}
    for k, x in v.items():
        if _scalar(x):
            out[str(k)] = x
        else:
            errors.append(f"{path}.{k}: expected a string or a number")
    return out


def _is_op(v: Any) -> TypeGuard[ConditionOp]:
    return v in CONDITION_OPS


def _is_action_type(v: Any) -> TypeGuard[ActionType]:
    return v in ACTION_TYPES


def parse_recipe_def(raw: Any) -> RecipeDef:
    """The definition, or RecipeInvalid listing what is wrong (same wording as the old Zod schema)."""
    errors: list[str] = []
    if not isinstance(raw, dict):
        raise RecipeInvalid(": expected an object")
    t = raw.get("trigger")
    trigger = Trigger(type="")
    if not isinstance(t, dict):
        errors.append("trigger: expected an object")
    elif t.get("type") not in TRIGGER_TYPES:
        errors.append(f"trigger.type: unknown trigger {t.get('type')!r}")
    else:
        trigger = Trigger(type=str(t["type"]), params=_params(t["params"], "trigger.params", errors) if t.get("params") is not None else {})
    conditions: list[Condition] = []
    cs = raw.get("conditions")
    if not isinstance(cs, list):
        errors.append("conditions: expected an array")
    else:
        for i, c in enumerate(cs):
            if not isinstance(c, dict):
                errors.append(f"conditions.{i}: expected an object")
                continue
            f, op, value = c.get("field"), c.get("op"), c.get("value")
            if not isinstance(f, str) or not f:
                errors.append(f"conditions.{i}.field: pick a field")
            elif not _is_op(op):
                errors.append(f"conditions.{i}.op: unknown operator {op!r}")
            elif not _scalar(value):
                errors.append(f"conditions.{i}.value: expected a string or a number")
            else:
                conditions.append(Condition(field=f, op=op, value=value))
    actions: list[RecipeAction] = []
    acts = raw.get("actions")
    if not isinstance(acts, list):
        errors.append("actions: expected an array")
    else:
        if not acts:
            errors.append("actions: Add at least one action")
        for i, a in enumerate(acts):
            if not isinstance(a, dict):
                errors.append(f"actions.{i}: expected an object")
            elif not _is_action_type(a.get("type")):
                errors.append(f"actions.{i}.type: unknown action {a.get('type')!r}")
            else:
                actions.append(RecipeAction(type=a["type"], params=_params(a.get("params"), f"actions.{i}.params", errors)))
    if errors:
        raise RecipeInvalid("; ".join(errors))
    return RecipeDef(trigger=trigger, conditions=tuple(conditions), actions=tuple(actions))


def matches_trigger(d: RecipeDef, event_type: str, payload: dict[str, Any]) -> bool:
    if d.trigger.type != event_type:
        return False
    if d.trigger.type == "time.daily":
        return str(d.trigger.params.get("time", "")) == str(payload.get("time", ""))
    return True


RunState = Literal["skipped", "success", "error", "dry_run"]


@dataclass(frozen=True, slots=True)
class RunResult:
    """Recipe lifecycle: matched → (skipped | running → success | error), or a dry run."""

    state: RunState
    steps: tuple[str, ...]
    error: str | None = None

    def to_json(self) -> dict[str, Any]:
        out: dict[str, Any] = {"state": self.state, "steps": list(self.steps)}
        if self.error is not None:
            out["error"] = self.error
        return out


def execute_recipe(d: RecipeDef, payload: dict[str, Any], fx: Effects, *, dry_run: bool = False, retries: int = 1) -> RunResult:
    """Runs the actions in order; each failed action is retried `retries` times before the run stops with an error."""
    if not eval_conditions(d.conditions, payload):
        return RunResult("skipped", ("conditions not met",))
    if dry_run:
        return RunResult("dry_run", tuple(f"would {describe_action(a, payload)}" for a in d.actions))
    steps: list[str] = []
    for a in d.actions:
        attempt = 0
        while True:
            try:
                steps.append(run_action(a, payload, fx))
                break
            except Exception as e:
                if attempt >= retries:
                    return RunResult("error", tuple(steps), f"{describe_action(a, payload)} failed: {e}")
                attempt += 1
    return RunResult("success", tuple(steps))


# Guards against recipes that trigger themselves (e.g. task.created → create_task).
RATE_WINDOW_MS: Final = 60_000
RATE_MAX: Final = 5


class RateLimiter:
    """At most RATE_MAX runs of one recipe per RATE_WINDOW_MS."""

    def __init__(self, now_ms: Callable[[], float]) -> None:
        self._now = now_ms
        self._recent: dict[int, list[float]] = {}

    def allow(self, recipe_id: int) -> bool:
        now = self._now()
        times = [t for t in self._recent.get(recipe_id, []) if now - t < RATE_WINDOW_MS]
        if len(times) >= RATE_MAX:
            self._recent[recipe_id] = times
            return False
        times.append(now)
        self._recent[recipe_id] = times
        return True
