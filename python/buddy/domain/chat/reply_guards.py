"""Post-processing for model replies: keeps them short and honest. Pure functions, no I/O."""

from __future__ import annotations

import re
from dataclasses import dataclass

_ACTION_CLAIM = re.compile(
    r"\b(I('ve| have| just)?|I'll|I will|I've gone ahead and|Done[,!]? I)\s+"
    r"(added|created|set( up)?|scheduled|logged|reminded|saved|deleted|removed|updated|booked|noted|put|made)\b",
    re.I,
)

# Claims the buddy can't know: things it "saw", or facts about the user it wasn't told.
_PERCEIVE = re.compile(
    r"\b(on your (screen|desktop|computer|mac|laptop|phone)|I (just )?(saw|found|noticed|watched|heard|spotted|read)\b"
    r"|I remember(ed)? (that|when|you)|you (told|said) me)\b",
    re.I,
)


def invents_things(text: str, user: str) -> bool:
    """Claims the buddy can't know: things it "saw", or facts about the user it wasn't told."""
    if _PERCEIVE.search(text):
        return True
    return bool(user) and re.search(rf"\b{re.escape(user)}\s+(can|is|was|has|loves|likes|did|went|used to|always|never)\b", text, re.I) is not None


def failure_text(tool: str, result: str) -> str:
    if re.search(r"not found", result, re.I):
        if "habit" in tool:
            return "Hmm, I couldn't find that habit 🤔 Want me to start tracking it?"
        return "Hmm, I couldn't find that task 🤔 Can you tell me its name?"
    if re.search(r"required", result, re.I):
        return "I didn't quite catch that 🤔 Try something like “remind me to call mom at 6pm”."
    return "Sorry, that didn't work 😕 Could you say it a bit differently?"


# Approximation of the TS \p{Extended_Pictographic}: the symbol/emoji blocks plus variation selector.
_EMOJI = r"[←-⯿〰〽㊗㊙️\U0001f000-\U0001fbff]"
_SENTENCE = re.compile(r"[^.!?]+[.!?]+[\"')\]]*\s*(?:" + _EMOJI + r"\s*)*|[^.!?]+$")

_GREET_NAME = re.compile(r"^((?:[Hh]i|[Hh]ey|[Hh]ello|[Gg]ood (?:morning|afternoon|evening))[,!]?\s+)([^\W\d_]{2,})\b")
_KEEP_NAMES = frozenset(["There", "Again", "Buddy", "Friend", "How", "What", "I", "It"])


@dataclass(frozen=True)
class GuardCtx:
    user: str
    buddy: str
    tools_ran: bool


def guard_reply(text: str, ctx: GuardCtx) -> str:
    """Keeps replies short and honest: no fake actions, no invented names, no AI disclaimers."""
    t = re.sub(r"\bAs an AI[^.!?]*[.!?]\s*", "", text, flags=re.I)
    t = re.sub(r"\[(name|user|user'?s name|your name)\]", lambda _: ctx.user or "friend", t, flags=re.I)
    t = t.strip()
    # max two sentences
    sentences = _SENTENCE.findall(t) or [t]
    t = "".join(sentences[:2]).strip()
    if not ctx.tools_ran and _ACTION_CLAIM.search(t):
        return "I haven't actually done anything yet 🙂 If you want, say something like “remind me to … at 6pm” and I'll set it up."

    # greeting with a made-up name → use the real one
    def fix_name(m: re.Match[str]) -> str:
        lead, name = m.group(1), m.group(2)
        # the TS matched \p{Lu}\p{Ll}+: an uppercase letter followed by lowercase ones
        if not (name[:1].isupper() and name[1:].islower()):
            return m.group(0)
        if name in (ctx.user, ctx.buddy) or name in _KEEP_NAMES:
            return m.group(0)
        return f"{lead}{ctx.user}" if ctx.user else lead.rstrip()

    return _GREET_NAME.sub(fix_name, t, count=1)
