"""Benchmarks Ollama models on 105 held-out everyday commands, greetings and grammar lines (casual Indian English with
typos). It measures the model alone, with frozen prompts (tests/live/test_agent_eval.py measures the whole chat turn); rerun it before switching models:

    LIVE=1 MODELS=qwen3:4b-instruct,other:tag uv run pytest tests/live/test_models.py -s

Per-line results land in tests/live/.results/<model>.json (gitignored). Ported from tests/live/models.live.ts."""

from __future__ import annotations

import json
import os
import re
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Literal

import pytest
from pydantic import BaseModel

from buddy.domain.chat.grammar import grammar_prompt, parse_correction, plausible_correction
from buddy.errors import UpstreamUnavailable
from buddy.infrastructure.ollama.client import OllamaClient

HERE = Path(__file__).parent
MODELS = [m for m in os.environ.get("MODELS", "qwen3:4b-instruct").split(",") if m]


class Function(BaseModel):
    name: str
    arguments: dict[str, Any]


class Call(BaseModel):
    function: Function


class Message(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str | None = None
    tool_calls: list[Call] | None = None


class ToolFunction(BaseModel):
    name: str
    description: str
    parameters: dict[str, Any]


class Tool(BaseModel):
    type: Literal["function"]
    function: ToolFunction


class Line(BaseModel):
    messages: list[Message]
    tools: list[Tool] | None = None


def load_lines() -> list[Line]:
    text = (HERE / "fixtures" / "model-eval.jsonl").read_text(encoding="utf-8")
    return [Line.model_validate_json(raw) for raw in text.split("\n") if raw.strip()]


LINES = load_lines()
GRAMMAR_SYSTEM = grammar_prompt("x")[0]["content"]

Kind = Literal["grammar", "tool", "clarify", "greet_first", "chat"]
KINDS: tuple[Kind, ...] = ("tool", "clarify", "greet_first", "chat", "grammar")


def kind_of(line: Line) -> Kind:
    gold = line.messages[-1]
    if line.messages[0].content == GRAMMAR_SYSTEM:
        return "grammar"
    if gold.tool_calls:
        return "tool"
    if line.tools:
        return "clarify"
    return "greet_first" if re.search(r"first message", line.messages[0].content or "") else "chat"


def norm(s: str) -> str:
    """Lower-cased letters, digits and single spaces only."""
    kept = "".join(c for c in s.lower() if c.isalpha() or c.isnumeric() or c == " ")
    return re.sub(r"\s+", " ", kept).strip()


def args_of(raw: Any) -> dict[str, Any]:
    """The call's arguments as the app reads them (the client already decodes JSON-string arguments; anything else is none)."""
    return raw if isinstance(raw, dict) else {}


@dataclass
class Result:
    kind: Kind
    user: str
    ok: bool
    why: str
    got: str
    seconds: float


def score(client: OllamaClient, model: str, line: Line) -> Result:
    kind = kind_of(line)
    gold = line.messages[-1]
    user = next((m.content or "" for m in line.messages if m.role == "user"), "")
    name_match = re.search(r"user's name is (\w+)", line.messages[0].content or "", re.ASCII)
    user_name = name_match.group(1) if name_match else ""
    started = time.monotonic()

    def done(ok: bool, why: str, got: str) -> Result:
        return Result(kind, user, ok, why, got, time.monotonic() - started)

    if kind == "grammar":
        expected = parse_correction(gold.content or "") or ""
        # same single request as ChatService._grammar_turn
        res = client.chat(model, grammar_prompt(user), json_format=True, temperature=0, max_tokens=200)
        fixed = parse_correction(res.content)
        if fixed and plausible_correction(user, fixed):
            return done(True, "exact" if norm(fixed) == norm(expected) else "plausible", fixed)
        return done(False, "implausible" if fixed else "bad json", res.content)

    history: list[dict[str, Any]] = [{"role": m.role, "content": m.content or ""} for m in line.messages[:-1]]
    tools = [t.model_dump() for t in line.tools] if line.tools else None
    # ChatService sets no cap on tool calls, but a weak model can ramble for minutes; 400 tokens fits any real call. 80 for plain replies, like the service.
    try:
        res = client.chat(model, history, tools=tools, temperature=0, max_tokens=400 if tools else 80)
    except UpstreamUnavailable as e:
        # e.g. Ollama's tool parser rejecting a model's output format: a failed line, not a failed run
        return done(False, f"ollama error: {str(e)[:60]}", "")
    # only native tool_calls count: the service no longer reads tool calls printed as JSON text
    call = res.tool_calls[0] if res.tool_calls else None
    fn = call.get("function") if call else None
    fn = fn if isinstance(fn, dict) else {}
    called = str(fn.get("name", ""))
    got = f"{called} {json.dumps(args_of(fn.get('arguments')), separators=(',', ':'), ensure_ascii=False)}" if call else res.content.strip()

    if kind != "tool":
        if call:
            return done(False, "called a tool", got)
        if not res.content.strip():
            return done(False, "empty", got)
        named = user_name in res.content
        return done(named, "ok" if named else "no name", got)
    want = gold.tool_calls[0].function if gold.tool_calls else None
    if want is None:
        return done(False, "no gold", got)
    if call is None:
        return done(False, "no tool call", got)
    if called != want.name:
        return done(False, f"wrong tool ({called})", got)
    args = args_of(fn.get("arguments"))
    for k, v in want.arguments.items():
        g = args.get(k)
        if g is None or g == "":
            return done(False, f"missing {k}", got)
        if k in ("title", "name") and norm(str(g)) != norm(str(v)):
            return done(False, f'{k} "{g}"', got)
    return done(True, "ok", got)


def pct(rs: list[Result]) -> str:
    return f"{int(100 * sum(r.ok for r in rs) / max(len(rs), 1) + 0.5)}%".rjust(4)


def secs(rs: list[Result]) -> str:
    return f"{sum(r.seconds for r in rs) / max(len(rs), 1):.1f}"


def summary(model: str, results: list[Result]) -> str:
    lines = [f"== {model}: {pct(results)} of {len(results)}, {secs(results)}s per reply"]
    for k in KINDS:
        rs = [r for r in results if r.kind == k]
        extra = f", exact {sum(r.why == 'exact' for r in rs)}" if k == "grammar" else ""
        lines.append(f"  {k:<12} {pct(rs)} of {len(rs):>3}  {secs(rs)}s{extra}")
    return "\n".join(lines)


def test_fixture_is_the_105_line_eval_set() -> None:
    """No model needed: the held-out set is intact and every line has a known kind."""
    assert len(LINES) == 105
    assert {kind_of(line) for line in LINES} == set(KINDS)


@pytest.mark.parametrize("model", MODELS)
def test_benchmark(model: str, ollama: OllamaClient, say: Callable[..., None]) -> None:
    installed = {m["name"] for m in ollama.list_models()}
    if (model if ":" in model else f"{model}:latest") not in installed:
        pytest.fail(f"model {model} isn't installed in Ollama (ollama pull {model}); installed: {sorted(installed)}")
    results = [score(ollama, model, line) for line in LINES]
    out = HERE / ".results"
    out.mkdir(exist_ok=True)
    (out / f"{re.sub(r'[:/]', '_', model)}.json").write_text(json.dumps([asdict(r) for r in results], indent=2, ensure_ascii=False), encoding="utf-8")
    say("\n" + summary(model, results))
    assert len(results) == len(LINES)
