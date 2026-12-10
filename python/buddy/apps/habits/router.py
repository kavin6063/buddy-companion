from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from buddy import container

router = APIRouter()


class HabitIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=1000)
    frequency: Literal["daily", "weekly"] = "daily"
    target: int = Field(default=1, ge=1, le=100)


class HabitPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    frequency: Literal["daily", "weekly"] | None = None
    target: int | None = Field(default=None, ge=1, le=100)
    is_archived: Literal[0, 1] | None = None


@router.get("/habits")
def list_habits() -> list[dict[str, Any]]:
    return [s.as_dict() for s in container.get().habits.all_stats()]


@router.get("/habits/find")
def find_habit(name: str) -> dict[str, Any] | None:
    h = container.get().habits.find_by_name(name)
    return dict(h.__dict__) if h else None


@router.post("/habits", status_code=201)
def create_habit(body: HabitIn) -> dict[str, Any]:
    h = container.get().habits.create(body.name, body.frequency, body.target, body.description)
    container.changed()
    return dict(h.__dict__)


@router.patch("/habits/{habit_id}")
def update_habit(habit_id: int, body: HabitPatch) -> dict[str, Any]:
    h = container.get().habits.update(habit_id, body.model_dump(exclude_none=True))
    container.changed()
    return dict(h.__dict__)


@router.delete("/habits/{habit_id}", status_code=204)
def delete_habit(habit_id: int) -> None:
    container.get().habits.delete(habit_id)
    container.changed()


@router.post("/habits/{habit_id}/log")
def log_habit(habit_id: int) -> dict[str, Any]:
    s = container.get().habits.log(habit_id)
    container.changed()
    return s.as_dict()


@router.post("/habits/{habit_id}/undo", status_code=204)
def undo_habit(habit_id: int) -> None:
    container.get().habits.undo_last(habit_id)
    container.changed()
