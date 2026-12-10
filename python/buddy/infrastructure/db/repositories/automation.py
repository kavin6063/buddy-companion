"""Recipes, their run log and focus sessions (port of db/models/recipes.ts and
automation/focus.ts). Recipe definitions come back as stored JSON: they are checked
by `parse_recipe_def` where they are used, since an old or hand-edited row may not fit."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal

from buddy.clock import to_iso
from buddy.domain.automation.actions import ACTION_TYPES
from buddy.domain.automation.recipe import TRIGGER_TYPES
from buddy.infrastructure.db.connection import Database

RunStatus = Literal["success", "skipped", "error", "dry_run"]


def validate_recipe(trigger: str, time: str, action: str, params: dict[str, str]) -> str | None:
    """The chat tool's slice of automation/recipes.ts validateRecipe; the error text or None."""
    if trigger not in TRIGGER_TYPES:
        return f"trigger: unknown type {trigger!r}"
    if action not in ACTION_TYPES:
        return f"action: unknown type {action!r}"
    if trigger == "time.daily" and not time:
        return "trigger: time.daily needs a time"
    if not any(params.values()):
        return "action: needs its text"
    return None


@dataclass(frozen=True)
class FocusSession:
    id: int
    started_at: str
    ends_at: str
    ended_at: str | None
    label: str

    def as_dict(self) -> dict[str, Any]:
        return dict(self.__dict__)


@dataclass(frozen=True)
class Recipe:
    id: int
    name: str
    trigger: Any
    conditions: Any
    actions: Any
    is_enabled: int
    run_count: int
    last_run_at: str | None
    created_at: str

    def definition(self) -> dict[str, Any]:
        return {"trigger": self.trigger, "conditions": self.conditions, "actions": self.actions}

    def as_dict(self) -> dict[str, Any]:
        return dict(self.__dict__)


@dataclass(frozen=True)
class RecipeRun:
    id: int
    recipe_id: int
    status: str
    detail: str
    ran_at: str

    def as_dict(self) -> dict[str, Any]:
        return dict(self.__dict__)


def _json(raw: Any, fallback: Any) -> Any:
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return fallback


def _recipe(r: dict[str, Any]) -> Recipe:
    return Recipe(
        id=int(r["id"]),
        name=str(r["name"]),
        trigger=_json(r["trigger_json"], {}),
        conditions=_json(r["conditions_json"], []),
        actions=_json(r["actions_json"], []),
        is_enabled=int(r["is_enabled"]),
        run_count=int(r["run_count"]),
        last_run_at=r["last_run_at"],
        created_at=str(r["created_at"]),
    )


class AutomationRepo:
    def __init__(self, db: Database) -> None:
        self._db = db

    # ---------- recipes ----------

    def list_recipes(self, only_enabled: bool = False) -> list[Recipe]:
        where = "WHERE is_enabled = 1" if only_enabled else ""
        return [_recipe(r) for r in self._db.select(f"SELECT * FROM recipes {where} ORDER BY id")]

    def get_recipe(self, recipe_id: int) -> Recipe | None:
        rows = self._db.select("SELECT * FROM recipes WHERE id = $1", [recipe_id])
        return _recipe(rows[0]) if rows else None

    def create_recipe(
        self, name: str, trigger: dict[str, Any], actions: list[dict[str, Any]], conditions: list[dict[str, Any]] | None = None, enabled: bool = True
    ) -> int:
        r = self._db.execute(
            "INSERT INTO recipes (name, trigger_json, conditions_json, actions_json, is_enabled) VALUES ($1, $2, $3, $4, $5)",
            [name, json.dumps(trigger), json.dumps(conditions or []), json.dumps(actions), 1 if enabled else 0],
        )
        return r.last_insert_id

    def update_recipe(self, recipe_id: int, name: str, trigger: dict[str, Any], conditions: list[dict[str, Any]], actions: list[dict[str, Any]]) -> bool:
        r = self._db.execute(
            "UPDATE recipes SET name = $1, trigger_json = $2, conditions_json = $3, actions_json = $4 WHERE id = $5",
            [name, json.dumps(trigger), json.dumps(conditions), json.dumps(actions), recipe_id],
        )
        return r.rows_affected > 0

    def set_enabled(self, recipe_id: int, enabled: bool) -> bool:
        return self._db.execute("UPDATE recipes SET is_enabled = $1 WHERE id = $2", [1 if enabled else 0, recipe_id]).rows_affected > 0

    def delete_recipe(self, recipe_id: int) -> bool:
        self._db.execute("DELETE FROM recipe_runs WHERE recipe_id = $1", [recipe_id])
        return self._db.execute("DELETE FROM recipes WHERE id = $1", [recipe_id]).rows_affected > 0

    def log_run(self, recipe_id: int, status: RunStatus, detail: str, at: str) -> None:
        self._db.execute("INSERT INTO recipe_runs (recipe_id, status, detail, ran_at) VALUES ($1, $2, $3, $4)", [recipe_id, status, detail, at])
        if status == "success":
            self._db.execute("UPDATE recipes SET run_count = run_count + 1, last_run_at = $1 WHERE id = $2", [at, recipe_id])

    def runs(self, recipe_id: int | None = None, limit: int = 50) -> list[RecipeRun]:
        if recipe_id is not None:
            rows = self._db.select("SELECT * FROM recipe_runs WHERE recipe_id = $1 ORDER BY id DESC LIMIT $2", [recipe_id, limit])
        else:
            rows = self._db.select("SELECT * FROM recipe_runs ORDER BY id DESC LIMIT $1", [limit])
        return [RecipeRun(id=int(r["id"]), recipe_id=int(r["recipe_id"]), status=str(r["status"]), detail=str(r["detail"]), ran_at=str(r["ran_at"])) for r in rows]

    # ---------- focus sessions ----------

    def active_focus(self) -> FocusSession | None:
        rows = self._db.select("SELECT * FROM focus_sessions WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1")
        return FocusSession(**rows[0]) if rows else None

    def start_focus(self, now: datetime, minutes: int = 25, label: str = "") -> FocusSession:
        if self.active_focus() is not None:
            self.end_focus(now)
        ends = now + timedelta(minutes=minutes)
        r = self._db.execute(
            "INSERT INTO focus_sessions (started_at, ends_at, label) VALUES ($1, $2, $3)",
            [to_iso(now), to_iso(ends), label],
        )
        return FocusSession(id=r.last_insert_id, started_at=to_iso(now), ends_at=to_iso(ends), ended_at=None, label=label)

    def end_focus(self, now: datetime) -> FocusSession | None:
        cur = self.active_focus()
        if cur is None:
            return None
        self._db.execute("UPDATE focus_sessions SET ended_at = $1 WHERE id = $2", [to_iso(now), cur.id])
        return cur
