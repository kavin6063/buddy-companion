"""Chat tools for the draft waiting on the user (a question to answer, a preview to approve or change, a delete
to confirm). They're only offered while one is open, and the model is shown what it is."""

from __future__ import annotations

from typing import Any

from pydantic import Field

from buddy.apps.chat.dialog import DialogService
from buddy.apps.chat.toolkit.base import Args, NoArgs, Tool, ToolResult, TurnContext, draft_result
from buddy.clock import parse_iso
from buddy.domain.chat.edit_draft import Answer
from buddy.domain.chat.time_ import describe_when


class UpdateDraft(Args):
    title: str = Field("", max_length=200, description="The new or missing title, if the user gave one")
    when: str = Field("", max_length=120, description="The time exactly as the user said it ('tomorrow at 5pm', 'in 20 minutes', 'pm'), if they gave one")
    repeat: str = Field("", max_length=80, description="A repeat the user asked for ('every monday', 'daily')")
    no_repeat: bool = Field(False, description="True if the user wants it only once")
    every_minutes: int | None = Field(None, ge=1, le=1440, description="For repeating-every-N-minutes reminders: the new interval")
    no_time: bool = Field(False, description="True if the user says a to-do has no time or due date")


def _open(ctx: TurnContext) -> bool:
    return ctx.draft is not None


def _create_open(ctx: TurnContext) -> bool:
    return ctx.draft is not None and ctx.draft.kind == "create"


class DraftTools:
    def __init__(self, dialog: DialogService) -> None:
        self._dialog = dialog

    def tools(self) -> list[Tool[Any]]:
        return [
            Tool(
                "update_draft",
                "Answer the open draft's question or change it, with what the user just said (a time, a title, a repeat).",
                UpdateDraft,
                self.update,
                available=_create_open,
            ),
            Tool("approve_draft", "The user agrees to the open draft (yes, ok, do it, delete it).", NoArgs, self.approve, available=_open),
            Tool("cancel_draft", "The user doesn't want the open draft (no, cancel, never mind, keep it).", NoArgs, self.cancel, available=_open),
        ]

    def _facts(self, view: dict[str, Any], ctx: TurnContext) -> list[str]:
        d = view.get("draft") or view.get("del") or {}
        facts = [str(d["title"])] if d.get("title") else []
        if isinstance(d.get("due"), str):
            facts.append(describe_when(parse_iso(d["due"]), ctx.now).rsplit(" at ", 1)[-1])
        return facts

    def update(self, a: UpdateDraft, ctx: TurnContext) -> ToolResult:
        r = self._dialog.answer(Answer(a.title, a.when, a.repeat, a.no_repeat, a.every_minutes, a.no_time))
        if r is None:
            return ToolResult(False, "there is no open draft any more", "No open draft")
        return draft_result(r, self._facts(r.view, ctx))

    def approve(self, a: NoArgs, ctx: TurnContext) -> ToolResult:
        if ctx.draft is None:
            return ToolResult(False, "there is no open draft any more", "No open draft")
        r = self._dialog.approve(ctx.draft.id)
        return draft_result(r, self._facts(r.view, ctx))

    def cancel(self, a: NoArgs, ctx: TurnContext) -> ToolResult:
        if ctx.draft is None:
            return ToolResult(False, "there is no open draft any more", "No open draft")
        keep = "Okay, I'll keep it 👍" if ctx.draft.kind == "delete" else "Okay, scrapped it 👍"
        r = self._dialog.cancel(ctx.draft.id, keep)
        return ToolResult(True, "cancelled", "", keep, draft=r.view)
