"""One chat turn as a tool-calling loop: the model reads the message with every tool it can use this turn,
calls tools (validated, then run against the services), reads their results, and writes the reply.

The reply is checked before it's shown:
- after a tool did something, the model's wording has to carry the result's facts (the title, the time);
  otherwise the confirmation built from the saved data is shown instead;
- a reply that claims something was done when no tool did it gets one correction step, then a fallback;
- a draft's question or preview, a command's own line and a grammar correction are shown as they are."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from buddy.apps.chat.toolkit.base import ToolResult, TurnContext
from buddy.apps.chat.toolkit.registry import ToolRegistry, dedupe_calls
from buddy.infrastructure.ollama.client import OllamaClient

#: Model calls per turn: decide (and call tools), then reply, plus one more for a repair or a follow-up call.
MAX_STEPS = 3
#: Long enough for a tool call or a short list, short enough that a rambling reply can't hold the chat up.
MAX_TOKENS = 200

# Saying it did something: only a tool's result can back this up.
ACTION_CLAIM = re.compile(
    r"\b(I('ve| have| just)?|I'll|I will|I've gone ahead and|Done[,!]? I)\s+"
    r"(added|created|set( up)?|scheduled|logged|remind(ed)?|saved|deleted|removed|updated|booked|noted|put|made|marked|snoozed|started|turned)\b"
    r"|\b(added (it |that )?to your|(reminder|alarm|task|habit)s? (is |are |has been )?(now )?(set|created|added|scheduled|saved|logged)"
    r"|(is|are|has been) (now )?(set|scheduled|logged|saved|added|noted)\b)",
    re.I,
)
# Lines parroted from the context block or the system prompt, and raw tool-call JSON.
LEAK_LINE = re.compile(r"^\s*(Context right now:|Now: \w+day|Open tasks \(id|Open draft,|Their list:|Rules:|Examples of good turns|You are \w+, an? )", re.I)

NO_CLAIM = "You didn't call a tool, so nothing was done. If the user asked for something, call the tool now; otherwise reply without saying you did it."
NO_CLAIM_DRAFT = (
    "You didn't call a tool, so nothing was done. A draft is waiting on the user: if they agreed, call approve_draft; if they said no, call"
    " cancel_draft; if they changed something, call update_draft."
)
FALLBACK = "Hmm, I lost my train of thought 😅 Could you say that again?"
FAILED = "Sorry, that didn't work 😕 Could you say it a bit differently?"


def clean_reply(content: str) -> str:
    """Drops raw tool-call JSON, role labels and lines parroted from the prompt."""
    t = content.strip()
    if re.match(r'^\s*\{[\s\S]*"(name|function|parameters|arguments)"[\s\S]*\}\s*$', t):
        return ""
    keep = [
        line
        for line in t.split("\n")
        if not LEAK_LINE.search(line) and not re.match(r"^\s*(assistant|user|system)\s*:?\s*$", line, re.I) and not re.match(r"^\s*<tool_call>", line)
    ]
    return "\n".join(keep).strip()


def _squash(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", s.lower())


def mentions(reply: str, fact: str) -> bool:
    """The reply carries the fact: a time ("6:00 PM" ~ "6:00pm") or every word of a title, in any order."""
    flat = _squash(reply)
    words = [w for w in re.findall(r"[a-z0-9]+", fact.lower()) if len(w) > 2 or w.isdigit()]
    if re.search(r"\d{1,2}:\d{2}", fact):
        return _squash(fact) in flat
    return all(w in flat for w in words) if words else True


@dataclass
class AgentTurn:
    text: str
    results: list[tuple[str, ToolResult]] = field(default_factory=list)
    steps: int = 0
    prompt_tokens: int = 0
    output_tokens: int = 0
    model_ms: int = 0
    fell_back: bool = False


class Agent:
    def __init__(self, ollama: OllamaClient, registry: ToolRegistry) -> None:
        self._ollama = ollama
        self._registry = registry

    def run(self, model: str, messages: list[dict[str, Any]], ctx: TurnContext) -> AgentTurn:
        turn = AgentTurn(text="")
        tools = self._registry.schemas(ctx)
        corrected = False
        text = ""
        while turn.steps < MAX_STEPS:
            res = self._ollama.chat(model, messages, tools=tools, max_tokens=MAX_TOKENS)
            turn.steps += 1
            turn.prompt_tokens += res.prompt_tokens
            turn.output_tokens += res.output_tokens
            turn.model_ms += res.total_ms
            calls = dedupe_calls(res.tool_calls)
            if not calls:
                text = clean_reply(res.content)
                acted = any(r.ok for _, r in turn.results)
                if not acted and ACTION_CLAIM.search(text) and not corrected and turn.steps < MAX_STEPS:
                    corrected = True
                    hint = NO_CLAIM_DRAFT if ctx.draft is not None else NO_CLAIM
                    messages.extend([{"role": "assistant", "content": res.content}, {"role": "system", "content": hint}])
                    continue
                break
            messages.append({"role": "assistant", "content": res.content, "tool_calls": calls})
            for c in calls:
                fn = c["function"]
                r = self._registry.run(str(fn["name"]), fn["arguments"], ctx)
                turn.results.append((str(fn["name"]), r))
                messages.append({"role": "tool", "tool_name": str(fn["name"]), "content": r.result})
            if any(r.final for _, r in turn.results):
                break  # a question, a preview, a command's line or a correction: shown as it is, no second call
        turn.text = self._final(text, turn)
        return turn

    def _final(self, text: str, turn: AgentTurn) -> str:
        """The reply to show, after checking the model's wording against what really happened."""
        finals = [r.say for _, r in turn.results if r.final and r.say]
        if finals:
            return "\n".join(finals)
        ok = [r for _, r in turn.results if r.ok]
        if ok:
            if text and all(mentions(text, f) for r in ok for f in r.facts):
                return text
            turn.fell_back = True
            return "\n".join(r.say or r.summary for r in ok)
        if turn.results:
            # every call failed: the model's own explanation is fine as long as it doesn't claim success
            if text and not ACTION_CLAIM.search(text):
                return text
            turn.fell_back = True
            return FAILED
        if not text or ACTION_CLAIM.search(text):
            turn.fell_back = True
            return FALLBACK
        return text
