"""The canned line bank (PRD §3.4): format, validation and the contexts it may use.

Port of src/backend/lines/schema.ts. Lengths are measured in UTF-16 code units, like JavaScript's ``.length``.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal, get_args

LineCtx = Literal[
    "morning",
    "afternoon",
    "evening",
    "late-night",
    "idle.return",
    "task.completed",
    "click",
    "click.double",
    "click.many",
    "monday",
    "friday",
    "dnd.sleep-poke",
    "dnd.enter",
    "dnd.exit",
    "dnd.already",
    "briefing.closing",
    "battery.plugged",
    "battery.charged",
    "headphones.on",
    "music.start",
    "rain",
    "cold",
    "hot",
    "mood.prompt",
    "mood.low",
    "mood.mid",
    "mood.high",
    "checkin.evening",
]
"""Contexts shown by small talk (§3.3) plus the other Tier 1 copy that shares the bank."""

CONTEXTS: tuple[LineCtx, ...] = get_args(LineCtx)

LineAnim = Literal["hop", "cheer", "wave"]
LINE_ANIMS: tuple[LineAnim, ...] = get_args(LineAnim)

MAX_LINE_CHARS = 140
MIN_LINES_PER_CTX = 6

_VAR = re.compile(r"\{[^}]*\}")


def js_len(s: str) -> int:
    """`s.length` in JavaScript: UTF-16 code units (an astral emoji counts 2)."""
    return len(s.encode("utf-16-le")) // 2


@dataclass(frozen=True, slots=True)
class Line:
    id: str
    ctx: LineCtx
    text: str
    weight: float | None = None
    anim: LineAnim | None = None


def _is_ctx(v: object) -> bool:
    return isinstance(v, str) and v in CONTEXTS


def _is_anim(v: object) -> bool:
    return isinstance(v, str) and v in LINE_ANIMS


def _line_issues(i: int, item: object) -> list[str]:
    if not isinstance(item, dict):
        return [f"{i}: Expected object"]
    issues: list[str] = []
    for key in ("id", "text"):
        v = item.get(key)
        if not isinstance(v, str):
            issues.append(f"{i}.{key}: Expected string")
        elif not v:
            issues.append(f"{i}.{key}: String must contain at least 1 character(s)")
    if not _is_ctx(item.get("ctx")):
        issues.append(f"{i}.ctx: Invalid enum value")
    if "weight" in item and item["weight"] is not None:
        w = item["weight"]
        if isinstance(w, bool) or not isinstance(w, int | float):
            issues.append(f"{i}.weight: Expected number")
        elif not w > 0:
            issues.append(f"{i}.weight: Number must be greater than 0")
    if "anim" in item and item["anim"] is not None and not _is_anim(item["anim"]):
        issues.append(f"{i}.anim: Invalid enum value")
    return issues


def _to_line(item: dict[str, object]) -> Line:
    id_, ctx, text, weight, anim = item["id"], item["ctx"], item["text"], item.get("weight"), item.get("anim")
    if not (isinstance(id_, str) and isinstance(text, str)):
        raise ValueError("line id/text must be strings")
    ctx_v = next((c for c in CONTEXTS if c == ctx), None)
    anim_v = next((a for a in LINE_ANIMS if a == anim), None)
    if ctx_v is None:
        raise ValueError(f"unknown context {ctx!r}")
    w = float(weight) if isinstance(weight, int | float) and not isinstance(weight, bool) else None
    return Line(id=id_, ctx=ctx_v, text=text, weight=w, anim=anim_v)


def parse_lines(raw: object) -> list[Line]:
    """The shape check only (zod's ``z.array(LineSchema).parse``); raises ValueError listing every issue."""
    if not isinstance(raw, list):
        raise ValueError("line bank is malformed: Expected array")
    issues = [msg for i, item in enumerate(raw) for msg in _line_issues(i, item)]
    if issues:
        raise ValueError("line bank is malformed: " + "; ".join(issues))
    return [_to_line(item) for item in raw if isinstance(item, dict)]


def validate_lines(raw: object) -> list[str]:
    """Every problem with a line bank (the "CI step" of §3.4); empty when it is valid."""
    if not isinstance(raw, list):
        return [": Expected array"]
    shape = [msg for i, item in enumerate(raw) for msg in _line_issues(i, item)]
    if shape:
        return shape
    errors: list[str] = []
    ids: set[str] = set()
    per_ctx: dict[str, int] = {}
    for line in parse_lines(raw):
        if line.id in ids:
            errors.append(f"duplicate id {line.id}")
        ids.add(line.id)
        if js_len(line.text) > MAX_LINE_CHARS:
            errors.append(f"{line.id} is longer than {MAX_LINE_CHARS} characters")
        for v in _VAR.findall(line.text):
            if v not in ("{name}", "{buddy}"):
                errors.append(f"{line.id} uses unknown variable {v}")
        per_ctx[line.ctx] = per_ctx.get(line.ctx, 0) + 1
    for c in CONTEXTS:
        if per_ctx.get(c, 0) < MIN_LINES_PER_CTX:
            errors.append(f"context {c} has fewer than {MIN_LINES_PER_CTX} lines")
    return errors
