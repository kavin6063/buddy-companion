"""The chat's HTTP surface: one send endpoint plus the draft-card buttons."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from buddy.apps.chat.dialog import DialogService
from buddy.apps.chat.service import ChatService
from buddy.container import changed, chat_service, dialog_service, get
from buddy.domain.chat.edit_draft import DraftPatch

router = APIRouter()

Chat = Depends(chat_service)
Dialog = Depends(dialog_service)


class SendIn(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    mode: Literal["chat", "grammar"] = "chat"


class PersistIn(BaseModel):
    text: str
    reply: str


class MessageIn(BaseModel):
    content: str = Field(min_length=1, max_length=20_000)


class ChooseIn(BaseModel):
    value: str = Field(min_length=1, max_length=100)
    label: str = Field(min_length=1, max_length=200)


class DraftPatchIn(BaseModel):
    title: str | None = None
    due: str | None = None
    rrule: str | None = None
    intervalMin: int | None = None
    remind: bool | None = None
    emoji: str | None = None
    action: bool | None = None
    # which keys were really sent (None is a meaningful value for some)
    model_config = {"extra": "forbid"}


def _changed_if(r: Any) -> None:
    if getattr(r, "changed", False):
        changed()


@router.post("/chat/send")
def send(body: SendIn, svc: ChatService = Chat) -> dict[str, Any]:
    reply = svc.send_message(body.text, body.mode)
    if reply.changed or any(t["result"]["ok"] for t in reply.tools):
        changed()
    return reply.as_dict()


@router.post("/chat/persist", status_code=204)
def persist(body: PersistIn, svc: ChatService = Chat) -> None:
    svc.persist_external(body.text, body.reply)


@router.get("/chat/messages")
def recent_messages(n: int = 10) -> list[dict[str, Any]]:
    return [m.__dict__ for m in get().chat_log.recent_messages(max(1, min(n, 200)))]


@router.post("/chat/messages", status_code=204)
def add_assistant_message(body: MessageIn) -> None:
    """A line the buddy said in chat outside a turn (a draft card's answer): kept in the history."""
    get().chat_log.add_message("assistant", body.content)


@router.delete("/chat/messages", status_code=204)
def clear_chat() -> None:
    get().chat_log.clear_chat()


@router.get("/memories")
def list_memories(limit: int = 100) -> list[dict[str, Any]]:
    """What the buddy remembers (embeddings stay server-side)."""
    return [{"id": m.id, "kind": m.kind, "content": m.content, "created_at": m.created_at} for m in get().chat_log.list_memories(None, max(1, min(limit, 500)))]


@router.delete("/memories/{memory_id}", status_code=204)
def delete_memory(memory_id: int) -> None:
    if not get().chat_log.delete_memory(memory_id):
        from buddy.errors import NotFoundError

        raise NotFoundError(f"no memory {memory_id}")


@router.get("/chat/drafts/open")
def open_draft(svc: DialogService = Dialog) -> dict[str, Any] | None:
    r = svc.open_draft()
    return {"text": r.text, "view": r.view, "choices": r.choices, "changed": r.changed} if r is not None else None


@router.post("/chat/drafts/{draft_id}/approve")
def approve(draft_id: int, svc: DialogService = Dialog) -> dict[str, Any]:
    r = svc.approve(draft_id)
    _changed_if(r)
    return {"text": r.text, "view": r.view, "choices": r.choices, "changed": r.changed}


@router.post("/chat/drafts/{draft_id}/choose")
def choose(draft_id: int, body: ChooseIn, svc: DialogService = Dialog) -> dict[str, Any]:
    """A chip on the draft's question: its value is applied as it is (no model, no reading the label again). The chip's
    label and the buddy's answer join the chat history, so the next turn sees the question answered."""
    r = svc.choose(draft_id, body.value)
    log = get().chat_log
    log.add_message("user", body.label)
    if r.text:
        log.add_message("assistant", r.text)
    _changed_if(r)
    return {"text": r.text, "view": r.view, "choices": r.choices, "changed": r.changed}


@router.post("/chat/drafts/{draft_id}/cancel")
def cancel(draft_id: int, svc: DialogService = Dialog) -> dict[str, Any]:
    r = svc.cancel(draft_id)
    return {"text": r.text, "view": r.view, "choices": r.choices, "changed": r.changed}


@router.post("/chat/drafts/{draft_id}/undo")
def undo(draft_id: int, svc: DialogService = Dialog) -> dict[str, Any]:
    r = svc.undo(draft_id)
    _changed_if(r)
    return {"text": r.text, "view": r.view, "choices": r.choices, "changed": r.changed}


@router.post("/chat/drafts/{draft_id}/edit")
def edit(draft_id: int, body: DraftPatchIn, svc: DialogService = Dialog) -> dict[str, Any]:
    sent = body.model_dump(exclude_unset=True)
    patch: DraftPatch = {}
    if "title" in sent:
        patch["title"] = sent["title"]
    if "due" in sent:
        patch["due"] = sent["due"]
    if "rrule" in sent:
        patch["rrule"] = sent["rrule"]
    if "intervalMin" in sent:
        patch["interval_min"] = sent["intervalMin"]
    if "remind" in sent and sent["remind"] is not None:
        patch["remind"] = sent["remind"]
    if "emoji" in sent:
        patch["emoji"] = sent["emoji"]
    if "action" in sent and sent["action"] is not None:
        patch["action"] = sent["action"]
    r = svc.edit(draft_id, patch)
    return {"text": r.text, "view": r.view, "choices": r.choices, "changed": r.changed}
