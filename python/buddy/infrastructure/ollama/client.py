"""The Ollama HTTP client: chat (with native tool calls), embeddings, model management, cosine.
Everything the model returns is untrusted until the caller validates it."""

from __future__ import annotations

import json
import math
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx

from buddy.errors import UpstreamUnavailable

#: One context size for every caller: Ollama reloads the model whenever a request asks for a different one.
#: Fits the system prompt, every tool schema and the recent turns (measured with prompt_eval_count).
NUM_CTX = 8192
KEEP_ALIVE = "30m"


@dataclass
class ChatResult:
    content: str
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    """Each `{"function": {"name": str, "arguments": dict}}`; string arguments are already decoded."""
    prompt_tokens: int = 0
    output_tokens: int = 0
    load_ms: int = 0
    total_ms: int = 0


def _ms(ns: object) -> int:
    return int(ns) // 1_000_000 if isinstance(ns, int | float) else 0


def _tool_calls(raw: object) -> list[dict[str, Any]]:
    """Ollama's `tool_calls`, with `arguments` always a dict (some templates hand back a JSON string)."""
    out: list[dict[str, Any]] = []
    for c in raw if isinstance(raw, list) else []:
        fn = c.get("function") if isinstance(c, dict) else None
        if not isinstance(fn, dict):
            continue
        args: object = fn.get("arguments")
        if isinstance(args, str):
            try:
                args = json.loads(args)
            except ValueError:
                args = {"_raw": args}
        out.append({"function": {"name": str(fn.get("name") or ""), "arguments": args if isinstance(args, dict) else {}}})
    return out


class OllamaClient:
    def __init__(self, base_url: str) -> None:
        self._base = base_url.rstrip("/")
        self._client = httpx.Client(timeout=httpx.Timeout(120, connect=5))
        self._caps: dict[str, frozenset[str]] = {}

    def _post(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        try:
            res = self._client.post(f"{self._base}{path}", json=body)
        except httpx.HTTPError as e:
            raise UpstreamUnavailable(f"Can't reach Ollama at {self._base}. Is it running? ({e})") from e
        if res.status_code >= 400:
            raise UpstreamUnavailable(f"Ollama {path} {res.status_code}: {res.text[:300]}")
        data: Any = res.json()
        return data if isinstance(data, dict) else {}

    def chat(
        self,
        model: str,
        messages: list[dict[str, Any]],
        *,
        tools: list[dict[str, Any]] | None = None,
        json_format: bool = False,
        schema: dict[str, Any] | None = None,
        temperature: float | None = None,
        max_tokens: int | None = None,
        stop: list[str] | None = None,
    ) -> ChatResult:
        """One non-streamed turn. Sampling not given here comes from the model's own Modelfile parameters;
        `schema` constrains the reply to that JSON schema (Ollama structured outputs)."""
        options: dict[str, Any] = {"num_ctx": NUM_CTX}
        if temperature is not None:
            options["temperature"] = temperature
        if max_tokens is not None:
            options["num_predict"] = max_tokens
        if stop:
            options["stop"] = stop
        body: dict[str, Any] = {"model": model, "messages": messages, "stream": False, "keep_alive": KEEP_ALIVE, "options": options}
        if tools:
            body["tools"] = tools
        if schema is not None:
            body["format"] = schema
        elif json_format:
            body["format"] = "json"
        if "thinking" in self.capabilities(model):
            body["think"] = False  # replies are short and live; reasoning tokens would only add latency
        data = self._post("/api/chat", body)
        if data.get("error"):
            raise UpstreamUnavailable(str(data["error"]))
        message = data.get("message")
        msg: dict[str, Any] = message if isinstance(message, dict) else {}
        return ChatResult(
            content=str(msg.get("content") or ""),
            tool_calls=_tool_calls(msg.get("tool_calls")),
            prompt_tokens=int(data.get("prompt_eval_count") or 0),
            output_tokens=int(data.get("eval_count") or 0),
            load_ms=_ms(data.get("load_duration")),
            total_ms=_ms(data.get("total_duration")),
        )

    def capabilities(self, model: str) -> frozenset[str]:
        """What the model declares (`completion`, `tools`, `thinking`…), read once per model from /api/show.
        Empty when Ollama can't say (offline, unknown model); nothing is cached then, so it's asked again."""
        if model in self._caps:
            return self._caps[model]
        try:
            res = self._client.post(f"{self._base}/api/show", json={"model": model}, timeout=5)
        except httpx.HTTPError:
            return frozenset()
        data: Any = res.json() if res.is_success else {}
        raw = data.get("capabilities") if isinstance(data, dict) else None
        if not isinstance(raw, list):
            return frozenset()
        caps = frozenset(str(c) for c in raw)
        self._caps[model] = caps
        return caps

    def preload(self, model: str) -> None:
        """Loads the model into memory (an empty chat request) so the first real message doesn't wait for it."""
        body: dict[str, Any] = {"model": model, "messages": [], "keep_alive": KEEP_ALIVE, "options": {"num_ctx": NUM_CTX}}
        self._post("/api/chat", body)

    def embed(self, model: str, inputs: list[str]) -> list[list[float]]:
        data = self._post("/api/embed", {"model": model, "input": inputs, "keep_alive": "30m"})
        embeddings = data.get("embeddings")
        if not isinstance(embeddings, list):
            raise UpstreamUnavailable("Ollama /api/embed returned no embeddings")
        return [[float(x) for x in row] for row in embeddings if isinstance(row, list)]

    def ping(self) -> bool:
        try:
            return self._client.get(f"{self._base}/api/version", timeout=3).is_success
        except httpx.HTTPError:
            return False

    def list_models(self) -> list[dict[str, Any]]:
        """Installed models as `{name, size, details}`; empty when Ollama is off (the picker shows that as offline)."""
        try:
            res = self._client.get(f"{self._base}/api/tags", timeout=5)
        except httpx.HTTPError:
            return []
        data: Any = res.json() if res.is_success else {}
        raw = data.get("models") if isinstance(data, dict) else None
        out: list[dict[str, Any]] = []
        for m in raw if isinstance(raw, list) else []:
            if isinstance(m, dict) and isinstance(m.get("name"), str):
                size = m.get("size")
                details = m.get("details")
                out.append({"name": m["name"], "size": size if isinstance(size, int | float) else 0, "details": details if isinstance(details, dict) else {}})
        return out

    def delete_model(self, name: str) -> None:
        self._caps.pop(name, None)
        try:
            res = self._client.request("DELETE", f"{self._base}/api/delete", json={"model": name})
        except httpx.HTTPError as e:
            raise UpstreamUnavailable(f"Can't reach Ollama at {self._base}. Is it running? ({e})") from e
        if res.status_code >= 400:
            raise UpstreamUnavailable(f"Ollama couldn't delete {name}: {res.text[:200]}")

    def pull(self, name: str, on_progress: Callable[[str, int | None], None]) -> None:
        """Downloads a model, reporting `(status, percent or None)` as Ollama streams it. Can run for minutes."""
        try:
            with self._client.stream("POST", f"{self._base}/api/pull", json={"model": name, "stream": True}, timeout=httpx.Timeout(None, connect=5)) as res:
                if res.status_code >= 400:
                    raise UpstreamUnavailable(f"Ollama /api/pull {res.status_code}: {res.read().decode(errors='replace')[:300]}")
                for line in res.iter_lines():
                    if not line.strip():
                        continue
                    try:
                        chunk = json.loads(line)
                    except ValueError:
                        continue
                    if not isinstance(chunk, dict):
                        continue
                    if chunk.get("error"):
                        raise UpstreamUnavailable(str(chunk["error"]))
                    total, done = chunk.get("total"), chunk.get("completed")
                    pct = round((done or 0) / total * 100) if isinstance(total, int | float) and total else None
                    on_progress(str(chunk.get("status") or ""), pct)
        except httpx.HTTPError as e:
            raise UpstreamUnavailable(f"Can't reach Ollama at {self._base}. Is it running? ({e})") from e

    def close(self) -> None:
        self._client.close()


def cosine(a: list[float], b: list[float]) -> float:
    n = min(len(a), len(b))
    dot = sum(a[i] * b[i] for i in range(n))
    na = sum(x * x for x in a[:n])
    nb = sum(x * x for x in b[:n])
    return dot / math.sqrt(na * nb) if na and nb else 0.0
