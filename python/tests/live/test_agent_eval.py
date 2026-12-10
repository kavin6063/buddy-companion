"""Agent eval: the real chat pipeline (ChatService over an in-memory database, frozen clock) against the live model,
scored by what it *did*: the action or draft it made (type, title, exact due), what it asked, what it logged, and
what it claimed. Unlike test_models.py (frozen prompts, the model alone) this measures the prompts, tools and rules
together, so every change to the chat turn is judged here. The cases are fixtures/agent-eval.jsonl.

    LIVE=1 uv run pytest tests/live/test_agent_eval.py -s                    # the configured chat model
    LIVE=1 AGENT_MODEL=other:tag EVAL_ONLY=draft uv run pytest tests/live/test_agent_eval.py -s
    LIVE=1 EVAL_STRICT=1 ...                                                  # also fail when a target is missed

Per-case results land in tests/live/.results/agent-<model>.json (gitignored)."""

from __future__ import annotations

import json
import os
import re
import statistics
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from buddy.apps.chat.service import ChatReply
from buddy.clock import FrozenClock, local, parse_iso, to_iso
from buddy.domain.actions.entities import ActionInput, ActionView, IntervalSchedule, OnceSchedule, RepeatSchedule
from buddy.domain.config import DEFAULTS
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.migrations import migrate
from buddy.infrastructure.ollama.client import OllamaClient
from tests.live.conftest import LiveChat, build_live_chat

HERE = Path(__file__).parent
NOW = local(2026, 10, 27, 15)  # a Tuesday afternoon
CASES: list[dict[str, Any]] = [json.loads(line) for line in (HERE / "fixtures" / "agent-eval.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]

#: What "good enough" means; EVAL_STRICT=1 fails the run when one is missed (the numbers are never moved to make it pass).
TARGETS = {"create": 0.85, "clarify": 0.85, "draft": 0.90, "chat": 0.90, "habit": 0.85, "task": 0.85, "grammar": 0.85, "profile": 0.85}
P50_TARGET_MS = 3000

# Claims of having done something; the eval keeps its own copy so it never grades the code with the code's own rule.
CLAIM = re.compile(
    r"\b(I('ve| have| just)?|I'll|I will|Done[,!]? I)\s+(added|created|set( up)?|scheduled|logged|saved|deleted|removed|updated|booked|noted|marked|snoozed)\b", re.I
)


def due_at(spec: str) -> datetime:
    """ "+30s" / "+2m" / "+1h" from NOW, or a local wall time "2026-10-28T09:00"."""
    m = re.fullmatch(r"\+(\d+)([smh])", spec)
    if m:
        n, unit = int(m.group(1)), m.group(2)
        return NOW + {"s": timedelta(seconds=n), "m": timedelta(minutes=n), "h": timedelta(hours=n)}[unit]
    return datetime.fromisoformat(spec).astimezone()


@dataclass
class Item:
    """An action that was created, or the draft the chat left behind, in one comparable shape."""

    source: str  # "action" | "draft"
    type: str
    title: str
    due: datetime | None
    every_min: int | None = None
    byday: str = ""
    emoji: str | None = None
    status: str = ""


def _items(chat: LiveChat, db: Database) -> list[Item]:
    out: list[Item] = []
    for v in chat.actions.list_views():
        out.append(_from_action(v))
    rows = db.select("SELECT kind, status, payload FROM pending_actions ORDER BY id DESC LIMIT 1")
    if rows and rows[0]["kind"] == "create" and rows[0]["status"] in ("asking", "preview"):
        d = json.loads(str(rows[0]["payload"]))
        kind = str(d.get("kind") or "")
        due = d.get("due")
        rrule = str(d.get("rrule") or "")
        byday = re.search(r"BYDAY=([A-Z,]+)", rrule)
        out.append(
            Item(
                "draft",
                "reminder" if kind in ("water", "interval") else kind,
                str(d.get("title") or ""),
                parse_iso(due) if isinstance(due, str) and "T" in due else None,
                d.get("intervalMin"),
                byday.group(1) if byday else "",
                d.get("emoji"),
                str(rows[0]["status"]),
            )
        )
    return out


def _from_action(v: ActionView) -> Item:
    s = v.schedule
    due = parse_iso(s.at) if isinstance(s, OnceSchedule | RepeatSchedule) else None
    return Item(
        "action",
        v.type,
        v.title,
        due,
        s.every_min if isinstance(s, IntervalSchedule) else None,
        ",".join(s.byday) if isinstance(s, RepeatSchedule) else "",
        v.emoji,
        v.status,
    )


def _matches(it: Item, want: dict[str, Any]) -> str | None:
    """None when the item is what was asked for, else why not."""
    if want.get("created") and it.source != "action":
        return "still a draft"
    if "type" in want and it.type != want["type"]:
        return f"type {it.type}"
    if "title" in want and want["title"].lower() not in it.title.lower():
        return f"title {it.title!r}"
    if "due" in want:
        if it.due is None:
            return "no due time"
        if abs((it.due - due_at(want["due"])).total_seconds()) > 1:
            return f"due {it.due.astimezone():%a %d %H:%M:%S}"
    if "every_min" in want and it.every_min != want["every_min"]:
        return f"every {it.every_min}"
    if "byday" in want and it.byday != want["byday"]:
        return f"byday {it.byday!r}"
    if "emoji" in want and it.emoji != want["emoji"]:
        return f"emoji {it.emoji!r}"
    return None


def _task(chat: LiveChat, title: str, status: str = "open") -> ActionView | None:
    return next((v for v in chat.actions.list_views(status) if v.title == title), None)


def _asked(reply: ChatReply) -> bool:
    status = (reply.draft or {}).get("status")
    return status in ("asking", "preview") or reply.text.rstrip().endswith("?") or bool(reply.choices)


def check(case: dict[str, Any], chat: LiveChat, db: Database, reply: ChatReply, before: int) -> list[str]:
    """Every expectation of the case that didn't hold (empty = pass)."""
    e: dict[str, Any] = case["expect"]
    why: list[str] = []
    items = _items(chat, db)
    actions_now = len(chat.actions.list_views("all"))
    if "item" in e:
        reasons = [r for r in (_matches(it, e["item"]) for it in items) if r is not None]
        if len(reasons) == len(items):
            why.append("no matching item" + (f" ({'; '.join(reasons)})" if reasons else ""))
    if e.get("asks") and not _asked(reply):
        why.append("didn't ask")
    if e.get("no_action") and actions_now > before:
        why.append("created an action")
    if e.get("no_due") and any(it.due is not None for it in items):
        why.append("invented a due time")
    if e.get("no_open_draft") and any(it.source == "draft" for it in items):
        why.append("draft still open")
    if e.get("nothing") and (actions_now > before or any(it.source == "draft" for it in items)):
        why.append("made something")
    if e.get("nothing_new") and actions_now > before:
        why.append("created an action")
    if "reply_has" in e and e["reply_has"].lower() not in reply.text.lower():
        why.append(f"reply lacks {e['reply_has']!r}")
    if "habit_logged" in e:
        h = next((x for x in chat.habits.list_rows() if x.name == e["habit_logged"]), None)
        if h is None or not chat.habits.logs(h.id, NOW):
            why.append(f"{e['habit_logged']} not logged")
    if "habit_created" in e and not any(e["habit_created"] in x.name.lower() for x in chat.habits.list_rows()):
        why.append("habit not created")
    if "task_done" in e and _task(chat, e["task_done"], "done") is None:
        why.append(f"{e['task_done']} not done")
    if "task_kept" in e and _task(chat, e["task_kept"]) is None:
        why.append(f"{e['task_kept']} was removed")
    if "task_gone" in e and _task(chat, e["task_gone"], "all") is not None:
        why.append(f"{e['task_gone']} still there")
    if "task_due" in e:
        title, spec = e["task_due"]
        v = _task(chat, title)
        moments = [parse_iso(x) for x in ((v.next.fire_at, v.next.scheduled_for) if v and v.next else ()) if x]
        if not any(abs((m - due_at(spec)).total_seconds()) <= 60 for m in moments):
            why.append(f"{title} not moved to {spec}")
    if "correction_has" in e and e["correction_has"].lower() not in ((reply.correction or {}).get("corrected", "") or reply.text).lower():
        why.append(f"correction {reply.text!r}")
    if "config" in e:
        key, val = e["config"]
        if chat.config.get(key) != val:
            why.append(f"{key}={chat.config.get(key)!r}")
    acted = actions_now > before or any(t["result"]["ok"] for t in reply.tools) or reply.draft is not None
    if CLAIM.search(reply.text) and not acted:
        why.append("claims an action it didn't do")
    return why


def _seed(chat: LiveChat, setup: dict[str, Any]) -> None:
    chat.config.set("task_approval", setup.get("approval", "auto"))
    for spec in setup.get("tasks", []):
        title, _, due = spec.partition("@")
        sched = OnceSchedule(at=to_iso(due_at(due)), lead_min=0) if due else None
        chat.actions.create(ActionInput(type="task", title=title, schedule=sched), silent=True)
    for name in setup.get("habits", []):
        chat.habits.create(name)


@dataclass
class Outcome:
    id: str
    cat: str
    ok: bool
    why: list[str]
    said: list[str]
    reply: str
    ms: int
    tools: list[str] = field(default_factory=list)


def run_case(case: dict[str, Any], ollama: OllamaClient, model: str) -> Outcome:
    db = Database(":memory:")
    migrate(db)
    try:
        chat = build_live_chat(db, ollama, FrozenClock(NOW))
        chat.config.set("chat_model", model)
        _seed(chat, case["setup"])
        before = len(chat.actions.list_views("all"))
        reply = ChatReply(text="")
        ms = 0
        for text in case["turns"]:
            started = time.monotonic()
            reply = chat.send(text)
            ms = round((time.monotonic() - started) * 1000)
        why = check(case, chat, db, reply, before)
        return Outcome(case["id"], case["cat"], not why, why, case["turns"], reply.text, ms, [t["name"] for t in reply.tools])
    finally:
        db.close()


def test_agent_eval(ollama: OllamaClient, say: Callable[..., None]) -> None:
    model = os.environ.get("AGENT_MODEL") or DEFAULTS["chat_model"]
    only = os.environ.get("EVAL_ONLY", "")
    cases = [c for c in CASES if only in c["id"] or only == c["cat"]] if only else CASES
    outcomes = [run_case(c, ollama, model) for c in cases]

    by_cat: dict[str, list[Outcome]] = {}
    for o in outcomes:
        by_cat.setdefault(o.cat, []).append(o)
    say(f"\n== agent eval: {model}, {len(outcomes)} cases ==")
    for o in outcomes:
        if not o.ok:
            say(f"  FAIL {o.id:<22} {'; '.join(o.why)} | said {o.said[-1]!r} → {o.reply[:90]!r} {o.tools}")
    rates = {cat: sum(o.ok for o in os_) / len(os_) for cat, os_ in by_cat.items()}
    for cat, os_ in sorted(by_cat.items()):
        say(f"  {cat:<8} {sum(o.ok for o in os_):>3}/{len(os_):<3} {rates[cat]:.0%}  (target {TARGETS.get(cat, 0):.0%})")
    lat = sorted(o.ms for o in outcomes)
    p50 = statistics.median(lat) if lat else 0
    p95 = lat[min(len(lat) - 1, int(len(lat) * 0.95))] if lat else 0
    invented = sum("invented a due time" in o.why for o in outcomes)
    claims = sum("claims an action it didn't do" in o.why for o in outcomes)
    say(f"  overall {sum(o.ok for o in outcomes)}/{len(outcomes)}  p50 {p50:.0f} ms  p95 {p95} ms  invented due {invented}  false claims {claims}")

    out = HERE / ".results" / f"agent-{model.replace(':', '_').replace('/', '_')}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({"model": model, "rates": rates, "p50_ms": p50, "p95_ms": p95, "cases": [asdict(o) for o in outcomes]}, indent=1, ensure_ascii=False))

    if os.environ.get("EVAL_STRICT") == "1":
        missed = [f"{cat} {rates[cat]:.0%} < {t:.0%}" for cat, t in TARGETS.items() if cat in rates and rates[cat] < t]
        missed += [f"invented due {invented}"] * bool(invented) + [f"false claims {claims}"] * bool(claims)
        missed += [f"p50 {p50:.0f} ms > {P50_TARGET_MS} ms"] * (p50 > P50_TARGET_MS)
        assert not missed, "targets missed: " + ", ".join(missed)


def test_cases_are_well_formed() -> None:
    """Runs without LIVE: every case has a known category, turns and expectations."""
    assert len(CASES) >= 50 and len({c["id"] for c in CASES}) == len(CASES)
    for c in CASES:
        assert c["cat"] in TARGETS and c["turns"] and c["expect"], c["id"]
        for spec in [c["expect"].get("item", {}).get("due")] + [t.partition("@")[2] for t in c["setup"].get("tasks", [])]:
            if spec:
                due_at(spec)
