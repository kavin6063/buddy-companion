"""HTTP surface for settings, avatars and Ollama model management."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from buddy import container
from buddy.domain.config import is_config_key
from buddy.errors import NotFoundError, ValidationFailed

router = APIRouter()


class ValueIn(BaseModel):
    value: str = Field(max_length=100_000)


class AvatarIn(BaseModel):
    name: str = Field(max_length=100)
    sprite: str = Field(min_length=1, max_length=20_000_000)
    score: int = Field(ge=0, le=100)


class ModelIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)


# ---------- config ----------


@router.get("/config")
def get_config() -> dict[str, str]:
    return container.get().config.all()


@router.put("/config/{key}", status_code=204)
def set_config(key: str, body: ValueIn) -> None:
    c = container.get()
    if not is_config_key(key):
        raise ValidationFailed(f"unknown setting {key!r}")
    c.config.set(key, body.value)
    # the weather service reads its settings per tick; this makes a change show right away
    if key.startswith("weather_"):
        c.weather.refresh_now()
    c.hub.post("config-changed", {"key": key, "value": body.value})


# ---------- avatars ----------


@router.get("/avatars")
def list_avatars() -> list[dict[str, Any]]:
    return [a.as_dict() for a in container.get().avatars.list_rows()]


@router.get("/avatars/{avatar_id}/sprite")
def avatar_sprite(avatar_id: int) -> dict[str, str]:
    sprite = container.get().avatars.sprite(avatar_id)
    if sprite is None:
        raise NotFoundError(f"no avatar {avatar_id}")
    return {"sprite": sprite}


@router.post("/avatars", status_code=201)
def create_avatar(body: AvatarIn) -> dict[str, int]:
    new_id = container.get().avatars.create(body.name, body.sprite, body.score)
    container.changed()
    return {"id": new_id}


@router.delete("/avatars/{avatar_id}", status_code=204)
def delete_avatar(avatar_id: int) -> None:
    if not container.get().avatars.delete(avatar_id):
        raise NotFoundError(f"no avatar {avatar_id}")
    container.changed()


# ---------- ollama models ----------


@router.get("/ollama/status")
def ollama_status() -> dict[str, Any]:
    o = container.get().ollama
    online = o.ping()
    return {"online": online, "models": o.list_models() if online else []}


@router.post("/ollama/pull", status_code=204)
def ollama_pull(body: ModelIn) -> None:
    """Downloads a model; progress is pushed as `ollama.pull` while this call stays open."""
    c = container.get()
    c.ollama.pull(body.name, lambda status, pct: c.hub.post("ollama.pull", {"name": body.name, "status": status, "pct": pct}))


@router.post("/ollama/delete", status_code=204)
def ollama_delete(body: ModelIn) -> None:
    container.get().ollama.delete_model(body.name)
