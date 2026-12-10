"""/chat/send over the real app with a scripted model: what the model is told (prompt, context, tools), what the
user gets back, the draft card, slash commands with no model at all, and Ollama being down."""

from __future__ import annotations

import tempfile
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from buddy import container
from buddy.clock import FrozenClock
from buddy.config import Settings
from buddy.main import create_app
from tests.conftest import T0
from tests.fakes.ollama import ScriptedOllama, call, calls, says


@pytest.fixture
def client() -> Iterator[TestClient]:
    # a frozen clock: "tomorrow at 6 pm" would become a question if the suite ran just after midnight
    app = create_app(Settings(home=Path(tempfile.mkdtemp())), token="secret", clock=FrozenClock(T0))
    with TestClient(app, headers={"Authorization": "Bearer secret"}) as c:
        yield c


@pytest.fixture
def model(client: TestClient, fake_ollama: ScriptedOllama) -> ScriptedOllama:
    return fake_ollama


def send(client: TestClient, text: str) -> dict[str, Any]:
    r = client.post("/chat/send", json={"text": text})
    assert r.status_code == 200, r.text
    out: dict[str, Any] = r.json()
    return out


def _due_in_seconds(draft: dict[str, Any]) -> float:
    return (datetime.fromisoformat(str(draft["due"]).replace("Z", "+00:00")) - T0).total_seconds()


def test_a_message_goes_to_the_model_with_the_prompt_the_context_and_every_tool(client: TestClient, model: ScriptedOllama) -> None:
    model.script(says("Hey there! 👋 What should I call you?"))
    r = send(client, "hi")
    assert r["text"] == "Hey there! 👋 What should I call you?" and r["tools"] == [] and r["draft"] is None
    (req,) = model.requests
    system, context, user = req.messages[0], req.messages[-2], req.messages[-1]
    assert system["role"] == "system" and "Only a tool does anything" in system["content"]
    assert any(m.get("tool_calls") for m in req.messages)  # the worked example turns
    assert context["role"] == "system" and req.context.startswith("Context right now:\nNow: ") and "haven't written for a while" in req.context
    assert user == {"role": "user", "content": "hi"}
    assert {"create_task", "list_tasks", "quiet_mode", "correct_grammar", "set_user_name"} <= set(req.tool_names)
    assert "approve_draft" not in req.tool_names  # nothing open yet


def test_history_keeps_what_was_said_without_the_context(client: TestClient, model: ScriptedOllama) -> None:
    model.script(says("Hi!"), says("Sure."))
    send(client, "hi")
    send(client, "how are you")
    history = model.requests[1].messages
    assert {"role": "user", "content": "hi"} in history and {"role": "assistant", "content": "Hi!"} in history
    assert "haven't written for a while" not in model.requests[1].context


def test_a_reminder_draft_end_to_end(client: TestClient, model: ScriptedOllama) -> None:
    model.script(calls(call("create_task", kind="reminder", title="Call the bank", when="tomorrow at 6 pm")))
    r = send(client, "remind me to call the bank tomorrow at 6 pm")
    assert r["draft"]["status"] == "preview" and r["text"].startswith("Here's the plan: a reminder to call the bank tomorrow at 6:00 PM")
    assert len(model.requests) == 1  # the preview is the reply: no second call
    ok = client.post(f"/chat/drafts/{r['draft']['id']}/approve").json()
    assert ok["view"]["status"] == "approved" and ok["changed"] is True
    assert [i["title"] for i in client.get("/actions").json()] == ["Call the bank"]
    assert client.get("/chat/drafts/open").json() is None


def test_a_chip_answers_the_question_without_the_model_and_joins_the_history(client: TestClient, model: ScriptedOllama) -> None:
    model.script(calls(call("create_task", kind="task", title="Buy milk")))
    r = send(client, "add buy milk to my list")
    assert r["choices"][-1] == {"label": "No time", "value": "notime:"}
    chosen = client.post(f"/chat/drafts/{r['draft']['id']}/choose", json={"value": "notime:", "label": "No time"}).json()
    assert chosen["view"]["status"] == "preview" and chosen["view"]["draft"]["noTime"] is True and len(model.requests) == 1
    assert [m["content"] for m in client.get("/chat/messages").json()][-2] == "No time"
    # a value that wasn't offered changes nothing; an unknown draft is a 404
    assert client.post(f"/chat/drafts/{r['draft']['id']}/choose", json={"value": "at:2030-01-01T00:00:00.000Z", "label": "x"}).json()["view"]["status"] == "preview"
    assert client.post("/chat/drafts/999/choose", json={"value": "notime:", "label": "x"}).status_code == 404


def test_an_open_draft_is_in_the_context_and_yes_approves_it(client: TestClient, model: ScriptedOllama) -> None:
    model.script(calls(call("create_task", kind="reminder", title="Stretch", when="in 2 hours")))
    send(client, "remind me to stretch in 2 hours")
    model.script(calls(call("approve_draft")), says("Done! I'll remind you to stretch at {time}."))
    r = send(client, "yes")
    req = model.requests[1]
    assert "Open draft, waiting on the user: a reminder to stretch" in req.context and {"update_draft", "approve_draft", "cancel_draft"} <= set(req.tool_names)
    assert r["draft"]["status"] == "approved" and r["changed"] is True
    # the model's wording lacked the real time, so the confirmation from the saved data is shown
    assert r["text"].startswith("Got it! I'll remind you to stretch")


def test_the_models_confirmation_is_shown_when_it_has_the_facts(client: TestClient, model: ScriptedOllama) -> None:
    client.put("/config/task_approval", json={"value": "auto"})
    model.script(
        calls(call("create_task", kind="alarm", when="in 30 seconds")), lambda msgs: says(f"Alarm set ⏰ It rings at {msgs[-1]['content'].split('at ')[-1].rstrip('.')}")
    )
    r = send(client, "Create alarm in 30 seconds")
    assert r["draft"]["status"] == "approved" and 0 < _due_in_seconds(r["draft"]["draft"]) <= 31
    assert r["text"].startswith("Alarm set ⏰ It rings at ")


def test_a_time_without_a_subject_asks_what_to_remind_about(client: TestClient, model: ScriptedOllama) -> None:
    model.script(calls(call("create_task", kind="reminder", when="in one minute")))
    r = send(client, "Create a task to remind me in one minute")
    assert r["draft"]["status"] == "asking" and r["draft"]["draft"]["asking"] == "title"
    assert 0 < _due_in_seconds(r["draft"]["draft"]) <= 61


def test_slash_commands_run_without_the_model(client: TestClient, model: ScriptedOllama) -> None:
    r = send(client, "/shh for 1 hour")
    assert r["text"] and model.requests == []
    assert container.get().dnd.mode() is not None
    assert send(client, "/wake")["text"] and container.get().dnd.mode() is None


def test_quiet_mode_in_words_goes_through_the_same_command(client: TestClient, model: ScriptedOllama) -> None:
    model.script(calls(call("quiet_mode", on=True, duration="1 hour")))
    r = send(client, "please be quiet for an hour, I'm presenting")
    assert container.get().dnd.mode() is not None and r["tools"][0]["name"] == "quiet_mode" and len(model.requests) == 1


def test_names_are_saved(client: TestClient, model: ScriptedOllama) -> None:
    model.script(calls(call("set_user_name", name="sam")), says("Nice to meet you, Sam! 😊"))
    r = send(client, "call me sam")
    assert r["text"] == "Nice to meet you, Sam! 😊" and client.get("/config").json()["user_name"] == "Sam"


def test_the_evening_check_in_answer_lands_in_the_journal(client: TestClient, model: ScriptedOllama) -> None:
    container.get().chat.evening_checkin()
    model.script(calls(call("save_journal", entry="Long day but shipped the release")), says("That's a big win, well done! 🎉"))
    r = send(client, "long day but we shipped the release")
    assert "save_journal" in model.requests[0].tool_names and "You just asked how their day went" in model.requests[0].context
    assert r["text"] == "That's a big win, well done! 🎉"
    assert [m.kind for m in container.get().chat_log.list_memories("journal", 5)] == ["journal"]
    # the check-in is answered once; the next message doesn't offer it
    model.script(says("Sure!"))
    send(client, "ok")
    assert "save_journal" not in model.requests[-1].tool_names


def test_correct_grammar_in_words(client: TestClient, model: ScriptedOllama) -> None:
    model.script(calls(call("correct_grammar", sentence="she dont like the movies")), says('{"corrected": "She doesn\'t like the movies."}'))
    r = send(client, "correct grammar: she dont like the movies")
    assert r["text"] == "She doesn't like the movies." and r["correction"] == {"original": "she dont like the movies", "corrected": "She doesn't like the movies."}


def test_ollama_down_is_a_clear_error(client: TestClient, model: ScriptedOllama) -> None:
    r = client.post("/chat/send", json={"text": "hi"})
    assert r.status_code == 502 and "scripted" in r.json()["error"]["message"]


def test_a_turn_persisted_from_the_webview_lands_in_the_history(client: TestClient, model: ScriptedOllama) -> None:
    client.post("/chat/persist", json={"text": "/task buy milk", "reply": "Added “buy milk”"})
    assert [m["content"] for m in client.get("/chat/messages").json()][-2:] == ["/task buy milk", "Added “buy milk”"]
