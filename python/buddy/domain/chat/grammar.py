"""Grammar mode: the user sends a sentence, the buddy sends it back corrected (meaning, names and tone kept).

Pure half of src/backend/ai/grammar.ts — the application service owns the model call."""

from __future__ import annotations

import json
import re

SYSTEM = (
    "You correct English grammar, spelling and punctuation. Keep the meaning, names, tone and language level. "
    'Do not answer, explain or add anything. Reply with JSON only: {"corrected": "<the corrected text>"}.'
)

# Few-shot pairs in everyday Indian-English style: the tiny default model copies these more than it follows rules.
EXAMPLES: list[tuple[str, str]] = [
    ("hi i want leave today sir", "Hi sir, I want to take leave today."),
    ("i am going to home now", "I am going home now."),
    ("he don't know about the meeting", "He doesn't know about the meeting."),
    ("can you send me the file yesterday itself i asked", "Can you send me the file? I asked for it yesterday."),
    ("what is your good name", "What is your name?"),
]


def grammar_prompt(text: str) -> list[dict[str, str]]:
    """The messages sent to the model for one correction."""
    msgs: list[dict[str, str]] = [{"role": "system", "content": SYSTEM}]
    for bad, good in EXAMPLES:
        msgs.append({"role": "user", "content": bad})
        msgs.append({"role": "assistant", "content": json.dumps({"corrected": good})})
    msgs.append({"role": "user", "content": text})
    return msgs


def parse_correction(content: str) -> str | None:
    """The corrected text from the model's JSON reply, or None when it isn't the expected shape."""
    try:
        data: object = json.loads(content)
    except ValueError:
        return None
    if not isinstance(data, dict):
        return None
    corrected = data.get("corrected")
    if not isinstance(corrected, str):
        return None
    c = corrected.strip()
    m = re.fullmatch('["“](.*)["”]', c, re.S)
    return (m.group(1) if m else c).strip()


_CHATTY = re.compile(r"^(?:sure|of course|here(?:'s| is)|the correct(?:ed)?|corrected|i(?:'m| am) sorry|as an ai|i can(?:not|'t))\b", re.I)


def plausible_correction(original: str, corrected: str) -> bool:
    """Rejects replies that answer instead of correcting, or rewrite far more than a correction would."""
    o = original.strip()
    c = corrected.strip()
    if not c:
        return False
    if _CHATTY.search(c) and not _CHATTY.search(o):
        return False
    return len(c) <= len(o) * 2 + 20 and len(c) >= len(o) * 0.5 - 5


_EN_DASH = chr(0x2013)
_LEAD = re.compile(
    rf"^\s*(?:please\s+)?(?:(?:correct|fix|check)\s+(?:the\s+|my\s+)?(?:grammar|spelling|sentence)(?:\s+(?:of|in|for))?\s*[:\-{_EN_DASH}]?"
    rf"|(?:grammar|correct this|fix this)\s*[:\-{_EN_DASH}])\s*",
    re.I,
)


def grammar_request(text: str) -> str | None:
    """ "correct grammar: hi i want leave" → "hi i want leave"; None for anything else."""
    m = _LEAD.search(text)
    if not m:
        return None
    rest = text[m.end() :].strip()
    qm = re.fullmatch("[\"“'](.*)[\"”']", rest, re.S)
    rest = (qm.group(1) if qm else rest).strip()
    return rest or None


# A link is a long run of characters the small model tends to latch onto: with one in the sentence it often returns just the
# link and the last few words, which `plausible_correction` rightly refuses. Shielding links behind short words and putting
# them back afterwards lets the rest of the sentence be corrected.
_LINK = re.compile(r"(?:https?://|www\.)\S*[^\s.,;:!?)\]]", re.I)


def _placeholder(i: int) -> str:
    return f"LINK{i}"


def shield_links(text: str) -> tuple[str, list[str]]:
    """The text with each link swapped for LINK1, LINK2…, and the links in order. Unchanged (no links) when the text already
    contains such a word, since it couldn't be told apart afterwards."""
    links = _LINK.findall(text)
    if not links or re.search(r"\bLINK\d+\b", text):
        return text, []
    out = text
    for i, link in enumerate(links, 1):
        out = out.replace(link, _placeholder(i), 1)
    return out, links


def restore_links(corrected: str, links: list[str]) -> str | None:
    """Puts the links back; None when the model dropped or mangled a placeholder (the correction can't be trusted then)."""
    out = corrected
    for i, link in enumerate(links, 1):
        if len(re.findall(rf"\b{_placeholder(i)}\b", out)) != 1:
            return None
        out = re.sub(rf"\b{_placeholder(i)}\b", link.replace("\\", "\\\\"), out)
    return out
