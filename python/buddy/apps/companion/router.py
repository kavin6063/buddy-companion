"""HTTP surface for the companion: the gatekeeper's door and reports, DND, presence
and briefing triggers, and the instant commands."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from buddy import container

router = APIRouter()


class RequestIn(BaseModel):
    payload: dict[str, Any]
    attention: dict[str, Any] | None = None


class OutcomeIn(BaseModel):
    outcome: Literal["acted", "dismissed", "expired"]


class DiscardIn(BaseModel):
    min_priority: int | None = None
    kind: str | None = None


class PresenceIn(BaseModel):
    reason: Literal["launch", "idle", "resume"]


class DndToggleIn(BaseModel):
    source: Literal["tray", "hotkey", "menu"]


class DndPresetIn(BaseModel):
    preset: Literal["30", "60", "tomorrow"]


class DndEndIn(BaseModel):
    ended_by: Literal["manual", "hotkey", "tray", "command", "menu"] = "manual"


class QuickIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)


@router.post("/nudges/request")
def request(body: RequestIn) -> dict[str, str]:
    return {"result": container.get().nudges.request(body.payload, body.attention)}


@router.post("/nudges/attention", status_code=204)
def attention(body: dict[str, Any]) -> None:
    c = container.get()
    c.nudges.report_attention(body)
    c.nudges.flush()


@router.post("/nudges/{nudge_id}/outcome", status_code=204)
def outcome(nudge_id: str, body: OutcomeIn) -> None:
    container.get().nudges.outcome_from_overlay(nudge_id, body.outcome)


@router.post("/nudges/discard", status_code=204)
def discard(body: DiscardIn) -> None:
    container.get().nudges.discard(min_priority=body.min_priority, kind=body.kind)


@router.post("/presence", status_code=204)
def presence(body: PresenceIn) -> None:
    container.get().presence.on_return(body.reason)


@router.post("/briefing/replay", status_code=204)
def briefing_replay() -> None:
    c = container.get()
    if c.dnd.mode() is None:
        c.briefing.replay()


@router.get("/briefing/shown-today")
def briefing_shown_today() -> dict[str, bool]:
    from datetime import datetime

    from buddy.domain.lines.ambient import logical_day_key

    c = container.get()
    return {"shown": c.briefing_repo.shown(logical_day_key(datetime.now().astimezone()))}


@router.get("/dnd")
def dnd_state() -> dict[str, Any] | None:
    s = container.get().dnd.load()
    return s.as_dict() if s is not None else None


@router.post("/dnd/toggle")
def dnd_toggle(body: DndToggleIn) -> dict[str, Any] | None:
    return container.get().dnd.toggle(body.source)


@router.post("/dnd/preset")
def dnd_preset(body: DndPresetIn) -> dict[str, Any]:
    return container.get().dnd.preset(body.preset)


@router.post("/dnd/end")
def dnd_end(body: DndEndIn) -> dict[str, Any] | None:
    return container.get().dnd.end(body.ended_by)


@router.post("/quick")
def quick(body: QuickIn) -> dict[str, Any] | None:
    r = container.get().presence.run_slash(body.text)
    return {"text": r[0], "announced": r[1]} if r is not None else None
