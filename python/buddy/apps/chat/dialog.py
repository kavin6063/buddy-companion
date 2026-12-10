"""The conversation around a chat draft: follow-up questions, preview, approve / edit /
cancel / undo. Drafts live in pending_actions so a double click (or two windows) can
never create a task twice. What the user says about a draft reaches it through the
chat's draft tools (`answer`, `approve`, `cancel`); a chip through `choose`."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from buddy.apps.actions.service import ActionsService
from buddy.apps.chat.dialog_text import confirmation, draft_summary, question
from buddy.clock import Clock, parse_iso
from buddy.domain.actions.input_ import due_of as view_due_of
from buddy.domain.chat import edit_draft
from buddy.domain.chat.draft import ChatDraft
from buddy.domain.chat.edit_draft import Answer, DraftPatch
from buddy.domain.chat.validate import due_of, next_slot, to_action_input
from buddy.errors import NotFoundError
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.pending_actions import PendingAction, PendingActionsRepo

# Give up (and let the user rephrase) after this many questions about one request.
MAX_QUESTIONS = 4


@dataclass
class DialogReply:
    text: str
    view: dict[str, Any]
    choices: list[dict[str, str]] = field(default_factory=list)
    """Quick replies for the open question: what the chip says, and what clicking it sets (POST …/choose)."""
    changed: bool = False


@dataclass(frozen=True)
class OpenDraft:
    id: int
    kind: str  # "create" | "delete"
    status: str  # "asking" | "preview"
    summary: str
    draft: ChatDraft | None


def _view(a: PendingAction) -> dict[str, Any]:
    """The DraftView JSON the chat card renders (same keys as the TS type)."""
    return {
        "id": a.id,
        "type": a.kind,
        "status": a.status,
        "draft": a.payload if a.kind == "create" else None,
        "del": a.payload if a.kind == "delete" else None,
        "taskId": a.task_id,
    }


class DialogService:
    def __init__(self, drafts: PendingActionsRepo, actions: ActionsService, config: ConfigRepo, clock: Clock) -> None:
        self._drafts = drafts
        self._actions = actions
        self._config = config
        self._clock = clock

    # ---------- helpers ----------

    def _reply(self, action_id: int, text: str, changed: bool = False) -> DialogReply:
        a = self._drafts.get(action_id)
        if a is None:
            raise RuntimeError(f"pending action {action_id} not found")
        choices: list[dict[str, str]] = []
        if a.status == "asking" and a.kind == "create":
            choices = [{"label": str(c.get("label", "")), "value": str(c.get("value", ""))} for c in ChatDraft.from_json(a.payload).choices]
        return DialogReply(text=text, view=_view(a), choices=choices, changed=changed)

    def _open_tasks(self) -> list[tuple[int, str]]:
        views = [v for v in self._actions.list_views("open", limit=50) if v.type == "task"]
        views.sort(key=lambda v: -v.id)
        return [(v.id, v.title) for v in views]

    def _approval_mode(self) -> str:
        return "auto" if self._config.get("task_approval") == "auto" else "ask"

    def _apply_choice(self, d: ChatDraft, choice: str) -> None:
        kind, _, value = choice.partition(":")
        if kind == "task":
            t = self._actions.get(int(value))
            if t is not None:
                d.attach_task_id = t.id
                d.title = t.title
                d.title_ref = False
        elif kind == "at":
            edit_draft.set_due(d, value, self._clock.now())
        elif kind == "every":
            d.interval_min = int(value)
        elif kind == "notime":
            d.no_time = True

    # ---------- flow ----------

    def _advance(self, action_id: int, d: ChatDraft, now: datetime, review: bool = False) -> DialogReply:
        slot = next_slot(d)
        if slot is not None:
            if d.asked >= MAX_QUESTIONS:
                self._drafts.save(action_id, now, payload=d.to_json(), status="cancelled")
                return self._reply(action_id, "I'm getting mixed up 😅 Could you say it all in one go? For example: “Remind me tomorrow at 10 AM to call Sam”.")
            q = question(d, slot, now, self._open_tasks)
            d.asking = slot
            d.choices = q["choices"]
            d.asked += 1
            self._drafts.save(action_id, now, payload=d.to_json(), status="asking")
            return self._reply(action_id, q["text"])
        d.asking = None
        d.choices = []
        dup = None if d.attach_task_id is not None else self._actions.find_duplicate(d.title or "", due=due_of(d), interval_min=d.interval_min)
        d.duplicate = {"id": dup.id, "title": dup.title} if dup is not None else None
        self._drafts.save(action_id, now, payload=d.to_json(), status="preview")
        if not review and self._approval_mode() == "auto" and d.duplicate is None:
            return self.approve(action_id)
        warn = " Heads up: you already have one like this." if d.duplicate else ""
        return self._reply(action_id, f"Here's the plan: {draft_summary(d, now)}.{warn} Approve it below, or tell me what to change.")

    def start_draft(self, d: ChatDraft) -> DialogReply:
        """Starts a new draft (any open one is dropped)."""
        now = self._clock.now()
        self._drafts.cancel_open(now)
        a = self._drafts.create("create", d.to_json(), "asking", now)
        return self._advance(a.id, d, now)

    def start_delete(self, task_id: int, title: str) -> DialogReply:
        """Deleting always asks first, whatever the approval mode."""
        now = self._clock.now()
        self._drafts.cancel_open(now)
        a = self._drafts.create("delete", {"taskId": task_id, "title": title}, "preview", now)
        return self._reply(a.id, f"Delete “{title}”? This can't be undone.")

    def answer(self, a: Answer) -> DialogReply | None:
        """The user's answer to the open draft's question, or a change to its preview. None when no draft is open."""
        now = self._clock.now()
        p = self._drafts.active(now)
        if p is None or p.kind != "create":
            return None
        d = ChatDraft.from_json(p.payload)
        unread = edit_draft.apply_answer(d, a, now)
        if unread and next_slot(d) is not None:
            self._drafts.save(p.id, now, payload=d.to_json())
            q = question(d, d.asking or next_slot(d) or "title", now, self._open_tasks)
            return self._reply(p.id, f"Sorry, I couldn't read “{unread[0]}”. {q['text']}")
        return self._advance(p.id, d, now, review=p.status == "preview")

    def choose(self, action_id: int, value: str) -> DialogReply:
        """A chip on the draft's question was clicked (its value, e.g. "at:<iso>", "notime:", "task:12")."""
        now = self._clock.now()
        p = self._drafts.get(action_id)
        if p is None:
            raise NotFoundError(f"no draft {action_id}")
        if p.kind != "create" or p.status != "asking":
            return self._reply(action_id, "")
        d = ChatDraft.from_json(p.payload)
        if not any(str(c.get("value")) == value for c in d.choices):
            return self._reply(action_id, "")
        self._apply_choice(d, value)
        return self._advance(action_id, d, now)

    def current(self) -> OpenDraft | None:
        """The draft waiting on the user, for the chat's context."""
        now = self._clock.now()
        p = self._drafts.active(now)
        if p is None:
            return None
        if p.kind == "delete":
            return OpenDraft(p.id, "delete", p.status, f"Delete “{p.payload.get('title', '')}”? (waiting for yes or no)", None)
        d = ChatDraft.from_json(p.payload)
        slot = next_slot(d)
        waiting = question(d, slot, now, self._open_tasks)["text"] if p.status == "asking" and slot else "waiting for approval or changes"
        return OpenDraft(p.id, "create", p.status, f"{draft_summary(d, now)} ({waiting})", d)

    def open_draft(self) -> DialogReply | None:
        """The draft still waiting on the user, for restoring the card when the chat reopens."""
        a = self._drafts.active(self._clock.now())
        return self._reply(a.id, "") if a is not None else None

    # ---------- buttons ----------

    def approve(self, action_id: int) -> DialogReply:
        now = self._clock.now()
        a = self._drafts.get(action_id)
        if a is None:
            raise RuntimeError("that request is gone")
        if a.status not in ("asking", "preview"):
            return self._reply(action_id, "")
        if a.kind == "delete":
            if not self._drafts.transition(action_id, ["preview"], "approved", now):
                return self._reply(action_id, "")
            self._actions.delete(int(a.payload["taskId"]))
            return self._reply(action_id, f"Deleted “{a.payload['title']}” 🗑️", changed=True)
        d = ChatDraft.from_json(a.payload)
        if next_slot(d) is not None:
            return self._advance(action_id, d, now)
        input_ = None if d.attach_task_id is not None else to_action_input(d)
        # only the caller that flips the status creates the task
        if not self._drafts.transition(action_id, ["asking", "preview"], "approved", now):
            return self._reply(action_id, "")
        task_id: int | None = None
        if input_ is not None:
            task_id = self._actions.create(input_).id
        elif d.attach_task_id is not None and d.due:
            after = self._actions.add_reminder(d.attach_task_id, parse_iso(d.due))
            task_id = after.id if after is not None else None
        self._drafts.save(action_id, now, task_id=task_id)
        return self._reply(action_id, confirmation(d, now), changed=True)

    def cancel(self, action_id: int, text: str = "Okay, scrapped it 👍") -> DialogReply:
        self._drafts.transition(action_id, ["asking", "preview"], "cancelled", self._clock.now())
        return self._reply(action_id, text)

    def edit(self, action_id: int, patch: DraftPatch) -> DialogReply:
        """Edits from the preview card's form."""
        now = self._clock.now()
        a = self._drafts.get(action_id)
        if a is None or a.kind != "create" or a.status not in ("asking", "preview"):
            return self._reply(action_id, "")
        d = ChatDraft.from_json(a.payload)
        edit_draft.apply_patch(d, patch, now)
        r = self._advance(action_id, d, now, review=True)
        if r.view["status"] == "preview":
            return DialogReply(text="Updated! Approve it below when it looks right.", view=r.view, choices=r.choices, changed=r.changed)
        return r

    def undo(self, action_id: int) -> DialogReply:
        """ "Undo" after auto-create: removes the task that was just made."""
        now = self._clock.now()
        a = self._drafts.get(action_id)
        if a is None or a.status != "approved" or a.task_id is None or a.kind != "create":
            return self._reply(action_id, "")
        d = ChatDraft.from_json(a.payload)
        if d.attach_task_id is not None:
            return self._reply(action_id, "")
        if not self._drafts.transition(action_id, ["approved"], "undone", now):
            return self._reply(action_id, "")
        self._actions.delete(a.task_id)
        return self._reply(action_id, f"Undone, “{d.title}” is gone.", changed=True)


__all__ = ["DialogReply", "DialogService", "OpenDraft", "view_due_of"]
