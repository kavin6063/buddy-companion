"""Thin HTTP surface over the actions service; no logic lives here."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from buddy.apps.actions.schemas import ActionIn, PausedIn, ReminderAtIn, ResolveIn, SnoozeIn
from buddy.apps.actions.service import ActionsService, view_dict
from buddy.clock import parse_iso
from buddy.container import actions_service, changed
from buddy.domain.actions.lifecycle import OccEvent
from buddy.errors import NotFoundError

router = APIRouter()

Svc = Depends(actions_service)


def _view(v: Any) -> dict[str, Any] | None:
    return view_dict(v) if v is not None else None


@router.get("/actions")
def list_actions(svc: ActionsService = Svc, status: str = "open", search: str | None = None, due_before: str | None = None, limit: int = 500) -> list[dict[str, Any]]:
    return [view_dict(v) for v in svc.list_views(status, search, due_before, limit)]


@router.get("/actions/tags")
def all_tags(svc: ActionsService = Svc) -> list[str]:
    return svc.all_tags()


@router.get("/actions/stats")
def stats(svc: ActionsService = Svc) -> dict[str, int]:
    return svc.stats()


@router.get("/actions/overdue")
def overdue(svc: ActionsService = Svc) -> list[dict[str, Any]]:
    return [view_dict(v) for v in svc.overdue()]


@router.get("/water/count")
def water_count(svc: ActionsService = Svc) -> dict[str, int]:
    return {"today": svc.water_count_today()}


@router.get("/actions/{action_id}")
def get_action(action_id: int, svc: ActionsService = Svc) -> dict[str, Any]:
    v = svc.get(action_id)
    if v is None:
        raise NotFoundError(f"action {action_id} not found")
    return view_dict(v)


@router.post("/actions", status_code=201)
def create_action(body: ActionIn, svc: ActionsService = Svc) -> dict[str, Any]:
    v = svc.create(body.to_domain())
    changed()
    return view_dict(v)


@router.put("/actions/{action_id}")
def update_action(action_id: int, body: ActionIn, svc: ActionsService = Svc) -> dict[str, Any]:
    v = svc.update(action_id, body.to_domain())
    changed()
    return view_dict(v)


@router.delete("/actions/{action_id}", status_code=204)
def delete_action(action_id: int, svc: ActionsService = Svc) -> None:
    svc.delete(action_id)
    changed()


@router.post("/actions/{action_id}/complete")
def complete(action_id: int, svc: ActionsService = Svc) -> dict[str, Any] | None:
    v = svc.complete(action_id)
    changed()
    return _view(v)


@router.post("/actions/{action_id}/reopen")
def reopen(action_id: int, svc: ActionsService = Svc) -> dict[str, Any] | None:
    v = svc.reopen(action_id)
    changed()
    return _view(v)


@router.post("/actions/{action_id}/snooze")
def snooze(action_id: int, body: SnoozeIn, svc: ActionsService = Svc) -> dict[str, Any] | None:
    v = svc.snooze(action_id, parse_iso(body.until))
    changed()
    return _view(v)


@router.post("/actions/{action_id}/paused")
def set_paused(action_id: int, body: PausedIn, svc: ActionsService = Svc) -> dict[str, Any] | None:
    v = svc.set_paused(action_id, body.paused)
    changed()
    return _view(v)


@router.post("/actions/{action_id}/reminder")
def add_reminder(action_id: int, body: ReminderAtIn, svc: ActionsService = Svc) -> dict[str, Any] | None:
    v = svc.add_reminder(action_id, parse_iso(body.at))
    changed()
    return _view(v)


@router.post("/occurrences/{occurrence_id}/resolve")
def resolve(occurrence_id: int, body: ResolveIn, svc: ActionsService = Svc) -> dict[str, Any] | None:
    v = svc.resolve_occurrence(occurrence_id, OccEvent(body.type, body.minutes))
    changed()
    return _view(v)
