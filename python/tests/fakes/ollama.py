"""A stand-in for OllamaClient in hermetic tests: replies come from a script, every chat request is recorded.

Nothing reaches a model unless a test scripts the reply; an unscripted call fails like an unreachable Ollama would."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from buddy.errors import UpstreamUnavailable
from buddy.infrastructure.ollama.client import ChatResult

Reply = ChatResult | Callable[[list[dict[str, Any]]], ChatResult]


def call(tool: str, /, **arguments: Any) -> dict[str, Any]:
    """One native tool call, shaped like Ollama returns it."""
    return {"function": {"name": tool, "arguments": arguments}}


def says(text: str) -> ChatResult:
    return ChatResult(content=text)


def calls(*tool_calls: dict[str, Any]) -> ChatResult:
    return ChatResult(content="", tool_calls=list(tool_calls))


@dataclass
class Request:
    model: str
    messages: list[dict[str, Any]]
    options: dict[str, Any] = field(default_factory=dict)

    @property
    def tool_names(self) -> list[str]:
        tools = self.options.get("tools") or []
        return [str(t["function"]["name"]) for t in tools]

    @property
    def context(self) -> str:
        """The per-turn context the chat puts just before the user's message."""
        return next((str(m.get("content", "")) for m in reversed(self.messages) if m.get("role") == "system" and str(m.get("content", "")).startswith("Context")), "")

    @property
    def last_user(self) -> str:
        return next((str(m.get("content", "")) for m in reversed(self.messages) if m.get("role") == "user"), "")


class ScriptedOllama:
    def __init__(self, base_url: str = "") -> None:
        self._script: list[Reply] = []
        self.requests: list[Request] = []
        self.capabilities_by_model: dict[str, frozenset[str]] = {}

    def script(self, *replies: Reply) -> None:
        """Queues the next replies, in order."""
        self._script.extend(replies)

    @property
    def pending(self) -> int:
        return len(self._script)

    def chat(self, model: str, messages: list[dict[str, Any]], **options: Any) -> ChatResult:
        self.requests.append(Request(model, [dict(m) for m in messages], options))
        if not self._script:
            raise UpstreamUnavailable("no scripted model reply (hermetic test)")
        nxt = self._script.pop(0)
        return nxt(messages) if callable(nxt) else nxt

    def capabilities(self, model: str) -> frozenset[str]:
        return self.capabilities_by_model.get(model, frozenset({"completion", "tools"}))

    def preload(self, model: str) -> None:
        return None

    def embed(self, model: str, inputs: list[str]) -> list[list[float]]:
        raise UpstreamUnavailable("no embeddings in hermetic tests")

    def ping(self) -> bool:
        return False

    def list_models(self) -> list[dict[str, Any]]:
        return []

    def delete_model(self, name: str) -> None:
        return None

    def pull(self, name: str, on_progress: Callable[[str, int | None], None]) -> None:
        return None

    def close(self) -> None:
        return None
