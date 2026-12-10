"""Weighted, no-repeat line picker (PRD §3.5). Randomness and the recent buffer are injected for tests.

Port of src/backend/lines/pick.ts.
"""

from __future__ import annotations

import json
import random
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Protocol

from buddy.domain.lines.schema import Line, LineCtx, parse_lines

LINES_PATH = Path(__file__).parent / "lines.json"

LINES: list[Line] = parse_lines(json.loads(LINES_PATH.read_text(encoding="utf-8")))

RECENT_SIZE = 20


@dataclass(frozen=True, slots=True)
class LineVars:
    name: str
    buddy: str


class _HasId(Protocol):
    @property
    def id(self) -> str: ...


class RecentLines:
    """Ring buffer of recently shown line ids, shared by every context."""

    def __init__(self) -> None:
        self._ids: list[str] = []

    def has(self, id_: str) -> bool:
        return id_ in self._ids

    def _index(self, id_: str) -> int:
        return self._ids.index(id_) if id_ in self._ids else -1

    def oldest[T: _HasId](self, items: Sequence[T]) -> T | None:
        """The candidate shown longest ago (candidates not in the buffer count as oldest)."""
        ordered = sorted(items, key=lambda x: self._index(x.id))
        return ordered[0] if ordered else None

    def add(self, id_: str) -> None:
        self._ids = [x for x in self._ids if x != id_]
        self._ids.append(id_)
        if len(self._ids) > RECENT_SIZE:
            self._ids.pop(0)


_recent_default = RecentLines()


VarsLike = LineVars | Mapping[str, str | None]


def as_vars(v: VarsLike) -> LineVars:
    """`LineVars` from itself or a ``{"name": ..., "buddy": ...}`` mapping (missing/None become "")."""
    if isinstance(v, LineVars):
        return v
    return LineVars(name=v.get("name") or "", buddy=v.get("buddy") or "")


def fill_vars(text: str, v: LineVars) -> str:
    """Fills ``{name}`` and ``{buddy}``."""
    return text.replace("{name}", v.name).replace("{buddy}", v.buddy)


def _weight(line: Line) -> float:
    return line.weight if line.weight is not None else 1


def pick_line(
    ctx: LineCtx,
    vars: VarsLike,
    rng: Callable[[], float] = random.random,
    recent: RecentLines | None = None,
    bank: Sequence[Line] | None = None,
) -> Line | None:
    """A line for `ctx`, avoiding the last 20 shown; when the pool is exhausted the least recently shown one repeats.
    Lines with ``{name}`` are skipped when no name is set. None when the context has no usable lines."""
    vars = as_vars(vars)
    recent = _recent_default if recent is None else recent
    bank = LINES if bank is None else bank
    all_ = [line for line in bank if line.ctx == ctx and (vars.name or "{name}" not in line.text)]
    if not all_:
        return None
    fresh = [line for line in all_ if not recent.has(line.id)]
    r = rng() * sum(_weight(line) for line in fresh)
    chosen: Line | None = None
    for line in fresh:
        r -= _weight(line)
        if r <= 0:
            chosen = line
            break
    if chosen is None:
        chosen = fresh[0] if fresh else recent.oldest(all_)
    if chosen is None:
        chosen = all_[0]
    recent.add(chosen.id)
    return replace(chosen, text=fill_vars(chosen.text, vars))


def line_text(ctx: LineCtx, vars: VarsLike, fallback: str = "") -> str:
    """Just the text of `pick_line`, with a fallback when the context is empty."""
    picked = pick_line(ctx, vars)
    return picked.text if picked is not None else fallback
