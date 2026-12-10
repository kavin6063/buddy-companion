"""End-to-end chat turns through the real model — ported from tests/live/live.live.ts.

Each test gets a fresh in-memory database and a fresh chat session (see the `chat` fixture)."""

from __future__ import annotations

import json
import re
from collections.abc import Callable

from buddy.apps.chat.service import ChatReply
from buddy.clock import parse_iso
from buddy.domain.actions.entities import OnceSchedule
from tests.live.conftest import LiveChat

LEAK = re.compile(r'Current local time|"name"|Status:')


def show(say: Callable[..., None], label: str, value: object) -> None:
    say(label, json.dumps(value, default=str, ensure_ascii=False)[:400])


def assert_no_leak(text: str) -> None:
    assert not LEAK.search(text), f"the reply leaks prompt text: {text!r}"


def test_hi_plain_reply_no_tools(chat: LiveChat, say: Callable[..., None]) -> None:
    r = chat.send("hi")
    show(say, "HI:", r.as_dict())
    assert r.tools == []
    assert_no_leak(r.text)


def test_reminder_one_task_clean_title_due_date_no_invented_repeat(chat: LiveChat, say: Callable[..., None]) -> None:
    chat.config.set("task_approval", "auto")
    r = chat.send("remind me to buy milk tomorrow at 9am")
    t = chat.actions.list_views()
    show(say, "TASK:", {"text": r.text, "t": [[x.title, x.next.scheduled_for if x.next else None, x.schedule.kind if x.schedule else None] for x in t]})
    assert len(t) == 1
    assert re.match(r"Buy milk", t[0].title, re.IGNORECASE)
    assert t[0].next is not None
    assert parse_iso(t[0].next.scheduled_for).astimezone().hour == 9
    assert isinstance(t[0].schedule, OnceSchedule)
    assert_no_leak(r.text)


def test_habit_is_created_then_actually_logged(chat: LiveChat, say: Callable[..., None]) -> None:
    chat.send("I want to start a habit of reading every day")
    r = chat.send("I did my reading")
    s = chat.habits.all_stats(chat.clock.now())
    show(say, "HABIT:", {"r": r.as_dict(), "s": [[x.habit.name, x.streak, x.done_this_period] for x in s]})
    assert len(s) == 1
    assert s[0].done_this_period == 1
    assert any(t["name"] == "log_habit" and t["result"]["ok"] for t in r.tools)


def test_complete_task_without_inventing_a_recurrence(chat: LiveChat, say: Callable[..., None]) -> None:
    chat.config.set("task_approval", "auto")
    chat.send("add task write the report")
    r = chat.send("I finished the report")
    everything = chat.actions.list_views("all")
    show(say, "DONE:", {"text": r.text, "all": [[x.title, x.status, x.schedule.kind if x.schedule else None] for x in everything]})
    assert len(everything) == 1
    assert everything[0].status == "done"
    assert "_" not in everything[0].title
    assert_no_leak(r.text)


def test_friendly_conversation_with_names_no_hallucinated_actions(chat: LiveChat, say: Callable[..., None]) -> None:
    chat.config.set("user_name", "Sam")
    chat.config.set("buddy_name", "Bit")
    invented = re.compile(r"I('ve| have) (added|created|set|scheduled)", re.IGNORECASE)
    invented_or_saved = re.compile(r"I('ve| have) (added|created|set|scheduled|saved)", re.IGNORECASE)

    def check_hi(r: ChatReply) -> None:
        assert "Sam" in r.text
        assert r.tools == []

    def check_tired(r: ChatReply) -> None:
        # the intro asks "How can I help you today?" (no mood question), so this is open chat for the model
        assert r.text.strip() != ""
        assert r.tools == []

    def check_name(r: ChatReply) -> None:
        assert "Bit" in r.text

    def check_fun(r: ChatReply) -> None:
        assert r.tools == []
        assert not invented.search(r.text)

    def check_pizza(r: ChatReply) -> None:
        assert r.tools == []
        assert not invented_or_saved.search(r.text)

    def check_thanks(r: ChatReply) -> None:
        assert re.search(r"Sam|help|anytime|got it", r.text, re.IGNORECASE)

    def check_reminder(r: ChatReply) -> None:
        assert r.draft is not None and r.draft["draft"] is not None
        assert r.draft["draft"]["title"] == "Call mom"
        assert re.search(r"call mom (today|tomorrow) at 6:00 PM", r.text, re.IGNORECASE)

    def check_beach(r: ChatReply) -> None:
        assert r.tools == []
        assert not re.search(r"on your screen|I (just )?(saw|found)", r.text, re.IGNORECASE)

    def check_night(r: ChatReply) -> None:
        assert re.search(r"night|sleep|dream", r.text, re.IGNORECASE)

    convo: list[tuple[str, Callable[[ChatReply], None]]] = [
        ("hi", check_hi),
        ("good, a bit tired though", check_tired),
        ("what's your name?", check_name),
        ("tell me something fun", check_fun),
        ("I had pizza for lunch today", check_pizza),
        ("thanks bit", check_thanks),
        ("remind me to call mom at 6pm", check_reminder),
        ("I went to the beach with my sister", check_beach),
        ("good night", check_night),
    ]
    for msg, check in convo:
        r = chat.send(msg)
        chips = f"  [{', '.join(t['result']['summary'] for t in r.tools)}]" if r.tools else ""
        say(f"  you: {msg}\n  bit: {r.text}{chips}")
        check(r)
    # nothing above answered a mood question, so nothing is journaled
    assert chat.log.list_memories("journal") == []
