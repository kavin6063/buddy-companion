"""CSV and Markdown formats for tasks and habits, and the lenient reading of old and hand-edited files."""

from __future__ import annotations

import math
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Final, Literal

from buddy.clock import parse_iso, to_iso
from buddy.domain.actions.entities import ActionInput, ActionType, ActionView, AlertStyle, Schedule
from buddy.domain.actions.input_ import due_of, parse_rule, repeat_of, rule_text, schedule_at, schedule_every
from buddy.domain.habits.streaks import HabitFrequency

# ---------- CSV ----------


def csv_escape(v: Any) -> str:
    s = "" if v is None else str(v)
    return '"' + s.replace('"', '""') + '"' if re.search(r'[",\n]', s) else s


def to_csv(rows: Sequence[Mapping[str, Any]], cols: Sequence[str]) -> str:
    return "\n".join([",".join(cols), *(",".join(csv_escape(r.get(c)) for c in cols) for r in rows)]) + "\n"


def parse_csv(text: str) -> list[dict[str, str]]:
    """Header row + records; quoted cells may hold commas, quotes ("") and line breaks. Blank lines are skipped."""
    rows: list[list[str]] = []
    row: list[str] = []
    cell = ""
    quoted = False
    i = 0
    while i < len(text):
        ch = text[i]
        if quoted:
            if ch == '"' and text[i + 1 : i + 2] == '"':
                cell += '"'
                i += 1
            elif ch == '"':
                quoted = False
            else:
                cell += ch
        elif ch == '"':
            quoted = True
        elif ch == ",":
            row.append(cell)
            cell = ""
        elif ch in "\n\r":
            if ch == "\r" and text[i + 1 : i + 2] == "\n":
                i += 1
            row.append(cell)
            rows.append(row)
            row, cell = [], ""
        else:
            cell += ch
        i += 1
    if cell or row:
        row.append(cell)
        rows.append(row)
    kept = [r for r in rows if any(c.strip() for c in r)]
    if not kept:
        return []
    head, *body = kept
    return [{h.strip(): (r[j] if j < len(r) else "") for j, h in enumerate(head)} for r in body]


ACTION_COLS: Final = ("type", "title", "notes", "status", "priority", "tags", "due", "repeat", "every_min", "emoji", "alert_style", "completed_at")
HABIT_COLS: Final = ("name", "description", "frequency", "target", "streak", "best_streak")


def action_row(v: ActionView) -> dict[str, Any]:
    """One action as a flat CSV row."""
    r = repeat_of(v.schedule)
    due = due_of(v)
    once_or_repeat_at = v.schedule.at if v.schedule is not None and v.schedule.kind != "interval" else ""
    return {
        "type": v.type,
        "title": v.title,
        "notes": v.notes,
        "status": v.status,
        "priority": v.priority,
        "tags": v.tags,
        "due": to_iso(due) if due else once_or_repeat_at,
        "repeat": rule_text(r) if r else "",
        "every_min": v.schedule.every_min if v.schedule is not None and v.schedule.kind == "interval" else "",
        "emoji": v.emoji or "",
        "alert_style": v.alert_style or "",
        "completed_at": v.completed_at or "",
    }


@dataclass(frozen=True, slots=True)
class ImportItem:
    input: ActionInput
    done: bool


_ALERT_STYLES: Final = ("swing", "walk", "random", "bubble")
_TYPES: Final = ("task", "reminder", "alarm")


def _opt(v: str | None) -> str | None:
    return v or None


def _positive_int(v: str | None) -> int | None:
    """A whole number of at least 1, else None (an empty or junk cell is "not given")."""
    try:
        n = float((v or "").strip())
    except ValueError:
        return None
    return int(n) if math.isfinite(n) and n.is_integer() and n >= 1 else None


def _priority(v: str | None) -> int:
    try:
        n = float((v or "").strip())
    except ValueError:
        return 2
    return int(n) if n in (1, 2, 3) else 2


def _parse_date(v: str | None) -> datetime | None:
    if not v:
        return None
    try:
        return parse_iso(v)
    except ValueError:
        return None


def action_from_csv_row(raw: Mapping[str, str]) -> ImportItem:
    """One row of a CSV export, current or pre-actions (description / due_date / recurring / kind / water_interval_min).
    Missing or invalid cells fall back to the defaults."""
    every = _positive_int(raw.get("every_min")) or _positive_int(raw.get("water_interval_min"))
    due = _parse_date(_opt(raw.get("due")) or _opt(raw.get("due_date")))
    declared = raw.get("type")
    type_: ActionType = declared if declared in _TYPES else "alarm" if raw.get("kind") == "alarm" else "reminder" if every else "task"  # type: ignore[assignment]
    schedule: Schedule | None
    if every:
        schedule = schedule_every(every, None)
    elif due:
        schedule = schedule_at(due, parse_rule(_opt(raw.get("repeat")) or _opt(raw.get("recurring"))), 0)
    else:
        schedule = None
    style = raw.get("alert_style")
    alert: AlertStyle | None = style if style in _ALERT_STYLES else None  # type: ignore[assignment]
    return ImportItem(
        ActionInput(
            type=type_,
            title=raw.get("title", ""),
            notes=_opt(raw.get("notes")) or _opt(raw.get("description")) or "",
            priority=_priority(raw.get("priority")),
            tags=raw.get("tags", ""),
            emoji=_opt(raw.get("emoji")),
            alert_style=alert,
            schedule=schedule,
        ),
        done=raw.get("status") == "done",
    )


# ---------- Markdown ----------


def tasks_to_markdown(tasks: Sequence[ActionView]) -> str:
    lines = ["# Tasks", ""]
    for t in tasks:
        due = due_of(t)
        rule = repeat_of(t.schedule)
        tags = " ".join(f"#{x.strip()}" for x in t.tags.split(",") if x) if t.tags else ""
        meta = [
            m
            for m in (
                f"due:{due.astimezone().strftime('%Y-%m-%dT%H:%M')}" if due else "",
                "!high" if t.priority == 3 else "!low" if t.priority == 1 else "",
                f"every:{rule_text(rule)}" if rule else "",
                tags,
            )
            if m
        ]
        lines.append(f"- [{'x' if t.status == 'done' else ' '}] {t.title}{' ' + ' '.join(meta) if meta else ''}")
        if t.notes:
            lines.append("  " + t.notes.replace("\n", "\n  "))
    return "\n".join(lines) + "\n"


def habits_to_markdown(habits: Sequence[Mapping[str, Any]]) -> str:
    rows = [f"- {h['name']} ({h['frequency']}, target {h['target']}) — streak {h['streak']}, best {h['best_streak']}" for h in habits]
    return "\n".join(["# Habits", "", *rows]) + "\n"


@dataclass(frozen=True, slots=True)
class ParsedMdTask:
    title: str
    done: bool
    due: datetime | None
    priority: Literal[1, 2, 3]
    recurring: str | None
    tags: str


_MD_TASK: Final = re.compile(r"^\s*[-*]\s+\[( |x|X)\]\s+(.+)$")


def parse_markdown_tasks(md: str) -> list[ParsedMdTask]:
    out: list[ParsedMdTask] = []
    for line in re.split(r"\r?\n", md):
        m = _MD_TASK.match(line)
        if not m:
            continue
        rest = m.group(2)
        due: datetime | None = None
        recurring: str | None = None
        priority: Literal[1, 2, 3] = 2
        d = re.search(r"\bdue:(\S+)", rest)
        if d:
            due = _parse_date(d.group(1))
            rest = rest.replace(d.group(0), "", 1)
        r = re.search(r"\bevery:(\S+)", rest)
        if r:
            recurring = r.group(1)
            rest = rest.replace(r.group(0), "", 1)
        if re.search(r"!high\b", rest):
            priority = 3
            rest = re.sub(r"!high\b", "", rest, count=1)
        if re.search(r"!low\b", rest):
            priority = 1
            rest = re.sub(r"!low\b", "", rest, count=1)
        tags = [t.group(2) for t in re.finditer(r"(^|\s)#([\w-]+)", rest)]
        rest = re.sub(r"(^|\s)#([\w-]+)", r"\1", rest)
        out.append(ParsedMdTask(re.sub(r"\s+", " ", rest).strip(), m.group(1).lower() == "x", due, priority, recurring, ",".join(tags)))
    return out


def md_task_input(t: ParsedMdTask) -> ImportItem:
    schedule = schedule_at(t.due, parse_rule(t.recurring), 0) if t.due else None
    return ImportItem(ActionInput(type="task", title=t.title, priority=t.priority, tags=t.tags, schedule=schedule), done=t.done)


@dataclass(frozen=True, slots=True)
class HabitImport:
    name: str
    description: str
    frequency: HabitFrequency
    target: int


def habit_from_csv_row(r: Mapping[str, str]) -> HabitImport | None:
    if not r.get("name"):
        return None
    try:
        target = int(float(r.get("target", "")))
    except ValueError:
        target = 0
    return HabitImport(r["name"], r.get("description", ""), "weekly" if r.get("frequency") == "weekly" else "daily", target or 1)
