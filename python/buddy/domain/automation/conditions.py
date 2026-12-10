"""Recipe conditions: a dot path into the event payload compared with a value.
Port of src/backend/automation/conditions.ts, JavaScript comparison semantics kept
(strings compared case-insensitively, "3" equals 3, Number("") is 0)."""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Final, Literal

ConditionOp = Literal["eq", "neq", "contains", "gt", "lt", "gte", "lte"]
CONDITION_OPS: Final[tuple[ConditionOp, ...]] = ("eq", "neq", "contains", "gt", "lt", "gte", "lte")

Scalar = str | int | float


@dataclass(frozen=True, slots=True)
class Condition:
    field: str  # dot path into the event payload, e.g. "task.title"
    op: ConditionOp
    value: Scalar

    def to_json(self) -> dict[str, Any]:
        return {"field": self.field, "op": self.op, "value": self.value}


class _Missing:
    """JavaScript `undefined`: a path that isn't in the payload (unlike a JSON null, Number() of it is NaN)."""


MISSING: Final = _Missing()


def _lookup(obj: Any, path: str) -> Any:
    cur = obj
    for key in path.split("."):
        if not isinstance(cur, dict) or key not in cur:
            return MISSING
        cur = cur[key]
    return cur


def get_path(obj: Any, path: str) -> Any:
    """`task.title` → payload["task"]["title"]; None when the path isn't there."""
    v = _lookup(obj, path)
    return None if v is MISSING else v


_NUM: Final = re.compile(r"[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?")


def js_number(x: Any) -> float:
    """JavaScript `Number(x)` for payload values: null/"" → 0, booleans → 0/1, a missing field or junk → NaN."""
    if x is MISSING:
        return math.nan
    if x is None:
        return 0.0
    if isinstance(x, bool):
        return 1.0 if x else 0.0
    if isinstance(x, int | float):
        return float(x)
    if isinstance(x, str):
        t = x.strip()
        if not t:
            return 0.0
        return float(t) if _NUM.fullmatch(t) else math.nan
    return math.nan


def _js_string(x: Any) -> str:
    if x is None or x is MISSING:
        return ""
    if isinstance(x, bool):
        return "true" if x else "false"
    if isinstance(x, float) and x.is_integer():
        return str(int(x))
    return str(x)


def _loose_eq(a: Any, v: Scalar) -> bool:
    """JavaScript `a == v` for a payload value against a condition's string or number."""
    if a is None or a is MISSING:
        return False  # null == "x" and undefined == "x" are both false
    if isinstance(a, str) and isinstance(v, str):
        return a == v
    if isinstance(a, dict | list):
        return False
    return js_number(a) == js_number(v)


def eval_condition(c: Condition, payload: dict[str, Any]) -> bool:
    actual = _lookup(payload, c.field)
    a = actual.lower() if isinstance(actual, str) else actual
    v = c.value.lower() if isinstance(c.value, str) else c.value
    match c.op:
        case "eq":
            return _loose_eq(a, v)
        case "neq":
            return not _loose_eq(a, v)
        case "contains":
            return _js_string(v) in _js_string(a)
        case "gt":
            return js_number(a) > js_number(v)
        case "lt":
            return js_number(a) < js_number(v)
        case "gte":
            return js_number(a) >= js_number(v)
        case "lte":
            return js_number(a) <= js_number(v)


def eval_conditions(cs: Sequence[Condition], payload: dict[str, Any]) -> bool:
    return all(eval_condition(c, payload) for c in cs)
