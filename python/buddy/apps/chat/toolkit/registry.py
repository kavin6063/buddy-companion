"""All chat tools in one place: the schemas offered to the model for a turn, and running a call the model made.

A call is validated against the tool's arguments model first. When it doesn't fit, the model gets the
validation errors back as the tool's result, so it can correct the call on its next step."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from pydantic import ValidationError

from buddy import log
from buddy.apps.chat.toolkit.base import Args, Tool, ToolResult, TurnContext, args_schema


def _errors(e: ValidationError) -> str:
    return "; ".join(f"{'.'.join(str(p) for p in err['loc']) or 'arguments'}: {err['msg']}" for err in e.errors())


class ToolRegistry:
    def __init__(self, tools: Sequence[Tool[Any]]) -> None:
        self._tools: dict[str, Tool[Any]] = {}
        for t in tools:
            if t.name in self._tools:
                raise ValueError(f"two chat tools are named {t.name}")
            self._tools[t.name] = t

    @property
    def names(self) -> list[str]:
        return list(self._tools)

    def offered(self, ctx: TurnContext) -> list[Tool[Any]]:
        return [t for t in self._tools.values() if t.available(ctx)]

    def schemas(self, ctx: TurnContext) -> list[dict[str, Any]]:
        """The tools this turn can use, as Ollama function definitions."""
        return [
            {"type": "function", "function": {"name": t.name, "description": t.description, "parameters": args_schema(t.args, t.enums(ctx))}} for t in self.offered(ctx)
        ]

    def run(self, name: str, raw: Any, ctx: TurnContext) -> ToolResult:
        tool = self._tools.get(name)
        if tool is None or not tool.available(ctx):
            names = ", ".join(t.name for t in self.offered(ctx))
            return ToolResult(False, f"there is no tool called {name!r} right now; the tools are: {names}", f"Unknown tool {name}")
        try:
            args: Args = tool.args.model_validate(raw if isinstance(raw, dict) else {})
        except ValidationError as e:
            return ToolResult(False, f"the arguments for {name} were not valid ({_errors(e)}); call it again with corrected arguments", f"⚠️ {name}")
        allowed = tool.enums(ctx)
        for key, values in allowed.items():
            value = getattr(args, key, None)
            if value is not None and value != "" and value not in values:
                return ToolResult(False, f"{key}={value!r} is not one of {values}; call {name} again with one of them", f"⚠️ {name}")
        try:
            return tool.run(args, ctx)
        except Exception as e:  # a failing tool must not end the turn; the model is told and the error is logged
            log.log("chat", level="error", where="tool", tool=name, error=str(e))
            return ToolResult(False, f"error: {e}", f"⚠️ {name} failed")


def dedupe_calls(calls: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The same call twice in one reply runs once."""
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for c in calls:
        fn = c.get("function")
        fn = fn if isinstance(fn, dict) else {}
        key = f"{fn.get('name')}{fn.get('arguments')}"
        if key not in seen:
            seen.add(key)
            out.append(c)
    return out
