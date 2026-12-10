"""Chat drafts: what the buddy has understood so far from "remind me…" / "set an alarm…" requests.

Port of src/backend/ai/intent/types.ts. Field names are snake_case in Python but keep the
TypeScript interface's camelCase on the wire (to_json / from_json), because the frontend's
TaskDraftCard reads those exact keys."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal, TypedDict

DraftKind = Literal["task", "reminder", "alarm", "interval", "water"]

# Something the buddy still has to ask about.
Slot = Literal["title", "title_ref", "when", "meridiem", "day", "interval"]


class Choice(TypedDict):
    """A quick-reply chip (label → value)."""

    label: str
    value: str


class Duplicate(TypedDict):
    """An open task that looks like the same request."""

    id: int
    title: str


@dataclass
class ChatDraft:
    kind: DraftKind
    # What the user originally said.
    source: str
    title: str | None = None
    # Fully resolved due/ring time (ISO).
    due: str | None = None
    # A date without a time yet ("on friday"), local "YYYY-MM-DD"; combined with the next time answer.
    day: str | None = None
    # Remind at the due time (tasks may be plain to-dos).
    remind: bool = False
    rrule: str | None = None
    interval_min: int | None = None
    # "Remind me at 4 to finish this task" → put a reminder on an existing task instead of creating one.
    attach_task_id: int | None = None
    # The user referred to an existing task ("this task", "it") that still has to be picked.
    title_ref: bool = False
    # Ambiguous clock time ("at 5"): the AM/PM candidates (ISO), soonest first.
    meridiem_options: list[str] | None = None
    # Ambiguous day ("tomorrow" said at 1 AM): candidates (ISO).
    day_options: list[str] | None = None
    # The time the user gave is already over.
    past: bool = False
    # A task the user said has no time ("No time" when asked): don't ask again.
    no_time: bool = False
    # The current question and its quick-reply chips.
    asking: Slot | None = None
    choices: list[Choice] = field(default_factory=list)
    asked: int = 0
    misses: int = 0
    duplicate: Duplicate | None = None
    # What the buddy holds when it reminds (emoji or "obj:bottle"); None = guess from the title / avatar default.
    emoji: str | None = None
    # Action reminder: the buddy swings in with `emoji` instead of a plain bubble. None on older drafts → kind default.
    action: bool | None = None

    def to_json(self) -> dict[str, Any]:
        """The TS wire shape: camelCase for intervalMin, attachTaskId, titleRef, meridiemOptions, dayOptions."""
        return {
            "kind": self.kind,
            "title": self.title,
            "due": self.due,
            "day": self.day,
            "remind": self.remind,
            "rrule": self.rrule,
            "intervalMin": self.interval_min,
            "attachTaskId": self.attach_task_id,
            "titleRef": self.title_ref,
            "meridiemOptions": self.meridiem_options,
            "dayOptions": self.day_options,
            "past": self.past,
            "noTime": self.no_time,
            "asking": self.asking,
            "choices": self.choices,
            "asked": self.asked,
            "misses": self.misses,
            "duplicate": self.duplicate,
            "source": self.source,
            "emoji": self.emoji,
            "action": self.action,
        }

    @staticmethod
    def from_json(data: dict[str, Any]) -> ChatDraft:
        return ChatDraft(
            kind=data["kind"],
            source=data.get("source", ""),
            title=data.get("title"),
            due=data.get("due"),
            day=data.get("day"),
            remind=bool(data.get("remind", False)),
            rrule=data.get("rrule"),
            interval_min=data.get("intervalMin"),
            attach_task_id=data.get("attachTaskId"),
            title_ref=bool(data.get("titleRef", False)),
            meridiem_options=data.get("meridiemOptions"),
            day_options=data.get("dayOptions"),
            past=bool(data.get("past", False)),
            no_time=bool(data.get("noTime", False)),
            asking=data.get("asking"),
            choices=list(data.get("choices") or []),
            asked=int(data.get("asked", 0)),
            misses=int(data.get("misses", 0)),
            duplicate=data.get("duplicate"),
            emoji=data.get("emoji"),
            action=data.get("action"),
        )


def default_action(kind: DraftKind) -> bool:
    """Water reminders and alarms come as a buddy scene unless the user turns it off."""
    return kind in ("water", "alarm")


def empty_draft(kind: DraftKind, source: str) -> ChatDraft:
    return ChatDraft(kind=kind, source=source, remind=kind != "task", action=default_action(kind))
