"""HTTP surface for recipes (the Recipes page), focus sessions (Home, the command bar)
and webview-originated bus events."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from buddy import container
from buddy.apps.automation.engine import validate
from buddy.errors import NotFoundError
from buddy.events import BuddyEvent

router = APIRouter()


class RecipeIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    definition: dict[str, Any] = Field(alias="def")
    enabled: bool = True


class EnabledIn(BaseModel):
    enabled: bool


class DefIn(BaseModel):
    definition: Any = Field(alias="def")


class TestIn(BaseModel):
    definition: Any = Field(alias="def")
    payload: dict[str, Any] = Field(default_factory=dict)
    live: bool = False


class FocusIn(BaseModel):
    minutes: int = Field(default=25, ge=1, le=600)
    label: str = Field(default="", max_length=200)


class EventIn(BaseModel):
    type: str = Field(min_length=1, max_length=64)
    payload: dict[str, Any] = Field(default_factory=dict)


# ---------- recipes ----------


@router.get("/recipes")
def list_recipes() -> list[dict[str, Any]]:
    return [r.as_dict() for r in container.get().automation.list_recipes()]


@router.get("/recipes/runs")
def recipe_runs(recipe_id: int | None = None, limit: int = 50) -> list[dict[str, Any]]:
    return [r.as_dict() for r in container.get().automation.runs(recipe_id, max(1, min(limit, 500)))]


@router.post("/recipes/validate")
def validate_recipe(body: DefIn) -> dict[str, Any]:
    """The definition normalised (the JSON tab → the builder), or a 422 listing every problem."""
    return validate(body.definition).to_json()


@router.post("/recipes/test")
def test_recipe(body: TestIn) -> dict[str, Any]:
    return container.get().recipes.test(body.definition, body.payload, body.live).to_json()


@router.post("/recipes", status_code=201)
def create_recipe(body: RecipeIn) -> dict[str, Any]:
    c = container.get()
    d = validate(body.definition).to_json()
    recipe_id = c.automation.create_recipe(body.name.strip(), d["trigger"], d["actions"], d["conditions"], body.enabled)
    container.changed()
    return _recipe(recipe_id)


@router.put("/recipes/{recipe_id}")
def update_recipe(recipe_id: int, body: RecipeIn) -> dict[str, Any]:
    d = validate(body.definition).to_json()
    if not container.get().automation.update_recipe(recipe_id, body.name.strip(), d["trigger"], d["conditions"], d["actions"]):
        raise NotFoundError(f"no recipe {recipe_id}")
    container.changed()
    return _recipe(recipe_id)


@router.post("/recipes/{recipe_id}/enabled", status_code=204)
def set_enabled(recipe_id: int, body: EnabledIn) -> None:
    if not container.get().automation.set_enabled(recipe_id, body.enabled):
        raise NotFoundError(f"no recipe {recipe_id}")
    container.changed()


@router.delete("/recipes/{recipe_id}", status_code=204)
def delete_recipe(recipe_id: int) -> None:
    if not container.get().automation.delete_recipe(recipe_id):
        raise NotFoundError(f"no recipe {recipe_id}")
    container.changed()


def _recipe(recipe_id: int) -> dict[str, Any]:
    r = container.get().automation.get_recipe(recipe_id)
    if r is None:
        raise NotFoundError(f"no recipe {recipe_id}")
    return r.as_dict()


# ---------- focus ----------


@router.get("/focus")
def active_focus() -> dict[str, Any] | None:
    s = container.get().focus.active()
    return s.as_dict() if s else None


@router.post("/focus/start")
def start_focus(body: FocusIn) -> dict[str, Any]:
    s = container.get().focus.start(body.minutes, body.label.strip())
    container.changed()
    return s.as_dict()


@router.post("/focus/end")
def end_focus() -> dict[str, Any] | None:
    s = container.get().focus.end()
    container.changed()
    return s.as_dict() if s else None


# ---------- events from the webview ----------


@router.post("/events", status_code=204)
def publish_event(body: EventIn) -> None:
    """Events that still start in the webview (a habit check-in) join the bus here, so recipes hear them."""
    container.publish(BuddyEvent(body.type, body.payload))
