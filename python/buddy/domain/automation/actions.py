"""What a recipe does: create a task, notify, open a URL, or have the buddy say something.
Side effects go through the injected `Effects`, so recipes can be dry-run and tested.
Port of src/backend/automation/actions.ts."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Final, Literal, Protocol

from buddy.domain.automation.conditions import Scalar, get_path, js_number

ActionType = Literal["create_task", "notify", "open_url", "buddy_say"]
ACTION_TYPES: Final[tuple[ActionType, ...]] = ("create_task", "notify", "open_url", "buddy_say")


@dataclass(frozen=True, slots=True)
class RecipeAction:
    type: ActionType
    params: dict[str, Scalar]

    def to_json(self) -> dict[str, Any]:
        return {"type": self.type, "params": dict(self.params)}


class Effects(Protocol):
    def create_task(self, title: str, due_in_minutes: float | None) -> None: ...
    def notify(self, title: str, body: str) -> None: ...
    def open_url(self, url: str) -> None: ...
    def say(self, text: str) -> None: ...


_PLACEHOLDER: Final = re.compile(r"\{\{\s*([\w.]+)\s*\}\}")
_HTTP: Final = re.compile(r"^https?://", re.IGNORECASE)


def _text(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def template(s: Scalar | None, payload: dict[str, Any]) -> str:
    """Replaces {{path}} placeholders with values from the event payload ("" when missing)."""
    return _PLACEHOLDER.sub(lambda m: _text(get_path(payload, m.group(1))), _text(s))


def describe_action(a: RecipeAction, payload: dict[str, Any] | None = None) -> str:
    p = payload or {}

    def arg(k: str) -> str:
        return template(a.params.get(k), p)

    match a.type:
        case "create_task":
            return f'create task "{arg("title")}"'
        case "notify":
            return f'notify "{arg("title")}"'
        case "open_url":
            return f"open {arg('url')}"
        case "buddy_say":
            return f'say "{arg("text")}"'


def run_action(a: RecipeAction, payload: dict[str, Any], fx: Effects) -> str:
    """Performs one action; raises on failure (a non-http URL included). Returns what was done."""

    def arg(k: str) -> str:
        return template(a.params.get(k), payload)

    match a.type:
        case "create_task":
            mins = js_number(a.params.get("due_in_minutes"))
            fx.create_task(arg("title"), mins if mins > 0 and mins != float("inf") else None)
        case "notify":
            fx.notify(arg("title") or "Buddy", arg("body"))
        case "open_url":
            url = arg("url")
            if not _HTTP.match(url):
                raise ValueError(f"refusing non-http url: {url}")
            fx.open_url(url)
        case "buddy_say":
            fx.say(arg("text"))
    return describe_action(a, payload)
