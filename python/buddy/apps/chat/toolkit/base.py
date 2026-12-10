"""The pieces every chat tool is made of: its typed arguments, what it returns, and the turn it runs in.

A tool's arguments are a Pydantic model: the one definition that becomes the JSON schema the model sees and
validates what the model sends back. Facts about the user's data that change every turn (which tasks are
open, which habits exist) are offered to the model as `enum`s on top of that schema, so it picks real ids
and names instead of guessing them."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict

from buddy.apps.chat.dialog import DialogReply, OpenDraft


class Args(BaseModel):
    """Base for tool arguments: unknown keys a model adds are ignored, values are trimmed."""

    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)


class NoArgs(Args):
    pass


@dataclass(frozen=True)
class OpenTask:
    id: int
    title: str
    when: str  # "due tomorrow at 9:00 AM", "every 30 minutes", "" (no time)


@dataclass(frozen=True)
class TurnContext:
    """What the tools (and the prompt) may rely on for one chat turn."""

    now: datetime
    user_text: str
    open_tasks: tuple[OpenTask, ...] = ()
    habits: tuple[str, ...] = ()
    draft: OpenDraft | None = None
    checkin_pending: bool = False
    """The buddy asked how the user's day went and this message may be the answer."""


@dataclass
class ToolResult:
    ok: bool
    result: str
    """What the model reads back."""
    summary: str
    """The chip shown under the reply."""
    say: str | None = None
    """The confirmation built from the saved data: the fallback whenever the model's own wording can't be trusted."""
    draft: dict[str, Any] | None = None
    choices: list[dict[str, str]] = field(default_factory=list)
    facts: list[str] = field(default_factory=list)
    """What a reply about this result has to mention (a title, a time) for it to be shown instead of `say`."""
    final: bool = False
    """`say` is the reply as it is: a draft's question or preview (its chips depend on it), a command's own line, a correction."""
    correction: dict[str, str] | None = None

    def as_dict(self) -> dict[str, Any]:
        return {"ok": self.ok, "result": self.result, "summary": self.summary, "say": self.say}


def draft_result(r: DialogReply, facts: list[str] | None = None) -> ToolResult:
    """Wraps a dialog step as a tool result so the chat shows its question / preview card."""
    created = r.view["status"] == "approved"
    return ToolResult(
        ok=True,
        result=f"done: {r.text}" if created else f"waiting for the user: {r.text}",
        summary="",
        say=r.text,
        draft=r.view,
        choices=r.choices,
        facts=facts or [],
        final=not created,
    )


def _no_enums(_ctx: TurnContext) -> dict[str, list[Any]]:
    return {}


def _always(_ctx: TurnContext) -> bool:
    return True


@dataclass(frozen=True)
class Tool[A: Args]:
    name: str
    description: str
    args: type[A]
    run: Callable[[A, TurnContext], ToolResult]
    enums: Callable[[TurnContext], dict[str, list[Any]]] = _no_enums
    """Per-turn allowed values for some arguments (open task ids, habit names)."""
    available: Callable[[TurnContext], bool] = _always
    """Offered only when it can do something (no habits → no log_habit)."""


def args_schema(args: type[Args], enums: dict[str, list[Any]]) -> dict[str, Any]:
    """The arguments model as a compact JSON schema for the model: no Pydantic titles, optional fields as plain
    types (not `anyOf … null`), and this turn's allowed values as `enum`s."""
    raw = args.model_json_schema()
    props: dict[str, Any] = {}
    for name, spec in raw.get("properties", {}).items():
        s = dict(spec)
        s.pop("title", None)
        options = s.pop("anyOf", None)
        if isinstance(options, list):
            real = [o for o in options if o.get("type") != "null"]
            if len(real) == 1:
                s.update(real[0])
        if s.get("default", "") in (None, ""):
            s.pop("default", None)
        if name in enums:
            s["enum"] = enums[name]
        props[name] = s
    return {"type": "object", "properties": props, "required": list(raw.get("required", []))}
