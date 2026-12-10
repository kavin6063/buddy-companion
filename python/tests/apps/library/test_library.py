"""Settings, habits, avatars, memories, import/export, proactivity and the Ollama client:
the services over an in-memory database and the routes over the real app."""

from __future__ import annotations

import json
import tempfile
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from buddy.apps.actions.service import ActionsService
from buddy.apps.proactivity.service import ProactivityService
from buddy.clock import FrozenClock, local, to_iso
from buddy.config import Settings
from buddy.domain.actions.entities import ActionInput
from buddy.domain.actions.input_ import schedule_at
from buddy.domain.config import DEFAULTS
from buddy.errors import UpstreamUnavailable
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.legacy import fixup_legacy_rules
from buddy.infrastructure.db.migrations import migrate
from buddy.infrastructure.db.repositories.automation import AutomationRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.habits import HabitsRepo
from buddy.infrastructure.ollama.client import ChatResult, OllamaClient
from buddy.main import create_app
from tests.apps.sensing.test_sensing import FakeNudges


@pytest.fixture
def client() -> Iterator[TestClient]:
    app = create_app(Settings(home=Path(tempfile.mkdtemp())), token="secret")
    with TestClient(app, headers={"Authorization": "Bearer secret"}) as c:
        yield c


class TestConfig:
    def test_every_setting_has_a_default_and_unset_ones_read_as_it(self, db: Database) -> None:
        cfg = ConfigRepo(db)
        assert cfg.all() == DEFAULTS and len(DEFAULTS) >= 70
        cfg.set("buddy_name", "Bit")
        assert cfg.get("buddy_name") == "Bit" and cfg.all()["buddy_name"] == "Bit"
        db.execute("INSERT INTO config (key, value) VALUES ('retired_setting', 'x')")
        assert "retired_setting" not in cfg.all()

    def test_routes_read_write_and_announce(self, client: TestClient) -> None:
        assert client.get("/config").json()["chat_model"] == "qwen3:4b-instruct"
        with client.websocket_connect("/ws?token=secret&window=dashboard") as ws:
            assert client.put("/config/buddy_name", json={"value": "Bit"}).status_code == 204
            seen = [ws.receive_json() for _ in range(2)]
        assert {"key": "buddy_name", "value": "Bit"} in [m["payload"] for m in seen]
        assert client.get("/config").json()["buddy_name"] == "Bit"
        bad = client.put("/config/not_a_setting", json={"value": "x"})
        assert bad.status_code == 422 and "not_a_setting" in bad.json()["error"]["message"]


class TestHabits:
    def test_check_ins_keep_streaks_publish_events_and_undo(self, client: TestClient) -> None:
        h = client.post("/habits", json={"name": "Read"}).json()
        assert client.post("/habits", json={"name": ""}).status_code == 422
        s1 = client.post(f"/habits/{h['id']}/log").json()
        assert s1["streak"] == 1 and s1["doneThisPeriod"] == 1 and s1["last7"][-1] is True and len(s1["last7"]) == 7
        assert client.get("/habits").json()[0]["habit"]["best_streak"] == 1
        client.post(f"/habits/{h['id']}/undo")
        assert client.get("/habits").json()[0]["doneThisPeriod"] == 0
        assert client.get("/habits/find", params={"name": "rea"}).json()["id"] == h["id"]
        patched = client.patch(f"/habits/{h['id']}", json={"is_archived": 1, "target": 2}).json()
        assert (patched["is_archived"], patched["target"]) == (1, 2) and client.get("/habits").json() == []
        assert client.delete(f"/habits/{h['id']}").status_code == 204
        assert client.post(f"/habits/{h['id']}/log").status_code == 404

    def test_logging_reaches_recipes_over_the_bus(self, db: Database, bus: EventBus, events: list[BuddyEvent], clock: FrozenClock) -> None:
        from buddy.apps.habits.service import HabitsService

        svc = HabitsService(HabitsRepo(db), bus, clock)
        h = svc.create("Yoga", "daily", 1, "")
        svc.log(h.id)
        assert events[-1].type == "habit.logged" and events[-1].payload["habit"]["name"] == "Yoga" and events[-1].payload["streak"] == 1

    def test_streaks_count_consecutive_days(self, db: Database, clock: FrozenClock) -> None:
        repo = HabitsRepo(db)
        h = repo.create("Read")
        repo.log(h.id, clock.now() - timedelta(days=1))
        s = repo.log(h.id, clock.now())
        assert s is not None and s.streak == 2 and (repo.get(h.id) or h).best_streak == 2
        repo.undo_last_log(h.id, clock.now())
        stats = repo.stats(h.id, clock.now())
        assert stats is not None and stats.streak == 1


class TestAvatarsAndMemories:
    def test_avatars_store_list_without_the_blob_and_delete(self, client: TestClient) -> None:
        new = client.post("/avatars", json={"name": "  ", "sprite": "data:image/png;base64,AAAA", "score": 94}).json()["id"]
        (a,) = client.get("/avatars").json()
        assert a["name"] == "My avatar" and a["score"] == 94 and "sprite" not in a
        assert client.get(f"/avatars/{new}/sprite").json() == {"sprite": "data:image/png;base64,AAAA"}
        assert client.delete(f"/avatars/{new}").status_code == 204
        assert client.get(f"/avatars/{new}/sprite").status_code == 404

    def test_chat_history_and_memories(self, client: TestClient) -> None:
        client.post("/chat/messages", json={"content": "Saved it! 🎉"})
        assert [m["content"] for m in client.get("/chat/messages", params={"n": 5}).json()] == ["Saved it! 🎉"]
        assert client.delete("/chat/messages").status_code == 204 and client.get("/chat/messages").json() == []
        assert client.get("/memories").json() == [] and client.delete("/memories/99").status_code == 404


class TestImportExport:
    def test_round_trips_tasks_through_markdown_and_csv_and_habits_through_csv(self, client: TestClient) -> None:
        client.post("/actions", json={"type": "task", "title": "One", "priority": 3, "tags": "work", "schedule": None})
        client.post("/actions", json={"type": "task", "title": "Two, with comma", "schedule": None})
        md = client.get("/io/export", params={"what": "tasks", "kind": "md"}).json()["text"]
        csv = client.get("/io/export", params={"what": "tasks", "kind": "csv"}).json()["text"]
        assert client.post("/io/import", json={"what": "tasks", "kind": "md", "text": md}).json() == {"count": 2}
        assert client.post("/io/import", json={"what": "tasks", "kind": "csv", "text": csv}).json() == {"count": 2}
        titles = sorted(a["title"] for a in client.get("/actions", params={"status": "all"}).json())
        assert titles == ["One", "One", "One", "Two, with comma", "Two, with comma", "Two, with comma"]
        client.post("/habits", json={"name": "Read", "frequency": "weekly", "target": 3})
        habits_csv = client.get("/io/export", params={"what": "habits", "kind": "csv"}).json()["text"]
        assert client.post("/io/import", json={"what": "habits", "text": habits_csv}).json() == {"count": 1}
        assert len(client.get("/habits").json()) == 2


class TestLegacyFixup:
    def test_old_repeat_rules_get_their_interval_and_weekdays_back_once(self) -> None:
        db = Database(":memory:")
        migrate(db, up_to=9)
        due = to_iso(local(2026, 10, 26, 9))
        db.execute("INSERT INTO tasks (id, title, due_date, remind_at, recurring) VALUES (2, 'Standup', $1, $1, 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE')", [due])
        migrate(db)
        cfg = ConfigRepo(db)
        assert fixup_legacy_rules(db, cfg) == 1 and fixup_legacy_rules(db, cfg) == 0
        row = db.select("SELECT freq, every, byday FROM schedules WHERE action_id = 2")[0]
        assert (row["freq"], row["every"], row["byday"]) == ("weekly", 2, "MO,WE")


class FakeOllama:
    def __init__(self, reply: str | Exception = "You've got this! 🌟") -> None:
        self.reply = reply

    def chat(self, model: str, messages: list[dict[str, Any]], **_: Any) -> ChatResult:
        if isinstance(self.reply, Exception):
            raise self.reply
        return ChatResult(content=f'"{self.reply}"')


class TestProactivity:
    def make(self, db: Database, service: ActionsService, clock: FrozenClock, reply: str | Exception = "ok") -> tuple[ProactivityService, FakeNudges]:
        nudges = FakeNudges()
        return ProactivityService(service, HabitsRepo(db), AutomationRepo(db), ConfigRepo(db), FakeOllama(reply), nudges, clock), nudges  # type: ignore[arg-type]

    def test_an_overdue_task_comes_first_with_a_chat_prompt_to_accept(self, db: Database, service: ActionsService, clock: FrozenClock) -> None:
        service.create(ActionInput("task", "Pay rent", schedule_at(clock.now() - timedelta(hours=2), None, None)))
        svc, _ = self.make(db, service, clock)
        first = svc.suggestions()[0]
        assert first["kind"] == "task" and "Pay rent" in first["text"] and first["accept"] == 'Snooze "Pay rent" by 60 minutes'

    def test_a_streak_waiting_late_in_the_day_and_a_nudge_recipe_for_a_steady_habit(self, db: Database, service: ActionsService, clock: FrozenClock) -> None:
        repo = HabitsRepo(db)
        h = repo.create("Read")
        for d in (3, 2, 1):
            repo.log(h.id, clock.now() - timedelta(days=d))
        late = FrozenClock(local(2026, 10, 24, 21))
        svc, _ = self.make(db, service, late)
        kinds = [s["kind"] for s in svc.suggestions()]
        assert kinds[0] == "habit" and "recipe" in kinds
        AutomationRepo(db).create_recipe("Read nudge", {"type": "time.daily"}, [{"type": "buddy_say", "params": {"text": "Time for Read!"}}])
        assert "recipe" not in [s["kind"] for s in svc.suggestions()]

    def test_nothing_ticked_off_by_the_afternoon_suggests_the_first_open_task(self, db: Database, service: ActionsService, clock: FrozenClock) -> None:
        service.create(ActionInput("task", "Write report", None))
        afternoon = FrozenClock(local(2026, 10, 24, 14))
        svc, _ = self.make(db, service, afternoon)
        assert svc.suggestions()[0]["text"].endswith('start with "Write report"?')
        assert self.make(db, service, FrozenClock(local(2026, 10, 24, 9)))[0].suggestions() == []

    def test_the_summary_is_the_models_line_or_the_plain_facts(self, db: Database, service: ActionsService, clock: FrozenClock) -> None:
        assert self.make(db, service, clock, "You've got this! 🌟")[0].summarize_day() == "You've got this! 🌟"
        down = self.make(db, service, clock, UpstreamUnavailable("off"))[0].summarize_day()
        assert down.startswith("Open tasks: 0, overdue: 0, done today: 0.")

    def test_says_the_first_suggestion_on_its_cadence(self, db: Database, service: ActionsService, clock: FrozenClock) -> None:
        service.create(ActionInput("task", "Pay rent", schedule_at(clock.now() - timedelta(hours=2), None, None)))
        svc, nudges = self.make(db, service, clock)
        svc.maybe_suggest()  # launched "50 minutes ago" at a 2 h cadence: not yet
        assert nudges.requests == []
        svc._last -= 3_600_000 * 2
        svc.maybe_suggest()
        (said,) = nudges.requests
        assert said["nudge"]["kind"] == "suggestion" and said["nudge"]["priority"] == 2 and said["suggestion"]["kind"] == "task"
        ConfigRepo(db).set("proactivity_hours", "0")
        svc._last -= 3_600_000 * 9
        svc.maybe_suggest()
        assert len(nudges.requests) == 1


class TestOllamaClient:
    def make(self, handler: Any) -> OllamaClient:
        c = OllamaClient("http://ollama.test")
        c._client = httpx.Client(transport=httpx.MockTransport(handler))
        return c

    def test_lists_models_and_reports_offline(self) -> None:
        tags = {"models": [{"name": "llama3.2:3b", "size": 2_000_000_000, "details": {"parameter_size": "3B"}}, {"nope": 1}]}
        c = self.make(lambda r: httpx.Response(200, json=tags if r.url.path == "/api/tags" else {"version": "0.9"}))
        assert c.ping() and c.list_models() == [{"name": "llama3.2:3b", "size": 2_000_000_000, "details": {"parameter_size": "3B"}}]

        def down(_: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("refused")

        off = self.make(down)
        assert not off.ping() and off.list_models() == []

    def test_pull_reports_progress_and_surfaces_errors(self) -> None:
        stream = "\n".join(json.dumps(x) for x in ({"status": "pulling manifest"}, {"status": "downloading", "total": 200, "completed": 50}, {"status": "success"}))
        seen: list[tuple[str, int | None]] = []
        self.make(lambda _: httpx.Response(200, content=stream)).pull("tiny", lambda s, p: seen.append((s, p)))
        assert seen == [("pulling manifest", None), ("downloading", 25), ("success", None)]
        with pytest.raises(UpstreamUnavailable, match="no such model"):
            self.make(lambda _: httpx.Response(200, content=json.dumps({"error": "no such model"}))).pull("x", lambda *_: None)

    def test_chat_sends_one_context_size_the_schema_and_no_thinking_for_thinking_models(self) -> None:
        sent: list[dict[str, Any]] = []

        def handler(r: httpx.Request) -> httpx.Response:
            if r.url.path == "/api/show":
                return httpx.Response(200, json={"capabilities": ["completion", "tools", "thinking"]})
            sent.append(json.loads(r.content))
            return httpx.Response(
                200, json={"message": {"content": "{}"}, "prompt_eval_count": 812, "eval_count": 9, "load_duration": 5_000_000, "total_duration": 900_000_000}
            )

        c = self.make(handler)
        schema = {"type": "object", "properties": {"corrected": {"type": "string"}}}
        r = c.chat("qwen3:4b-instruct", [{"role": "user", "content": "hi"}], schema=schema)
        c.chat("qwen3:4b-instruct", [{"role": "user", "content": "hi"}], temperature=0.3, max_tokens=40)
        assert sent[0]["format"] == schema and sent[0]["think"] is False
        # sampling the caller doesn't set is left to the model's Modelfile
        assert sent[0]["options"] == {"num_ctx": 8192}
        assert sent[1]["options"] == {"num_ctx": 8192, "temperature": 0.3, "num_predict": 40}
        assert (r.prompt_tokens, r.output_tokens, r.load_ms, r.total_ms) == (812, 9, 5, 900)

    def test_tool_call_arguments_are_always_dicts(self) -> None:
        calls = [
            {"function": {"name": "create_task", "arguments": {"title": "Milk"}}},
            {"function": {"name": "log_habit", "arguments": '{"name": "Reading"}'}},
            {"function": {"name": "broken", "arguments": "not json"}},
            {"nope": 1},
        ]

        def handler(r: httpx.Request) -> httpx.Response:
            if r.url.path == "/api/show":
                return httpx.Response(200, json={"capabilities": ["completion", "tools"]})
            assert "think" not in json.loads(r.content)
            return httpx.Response(200, json={"message": {"content": "", "tool_calls": calls}})

        r = self.make(handler).chat("m", [])
        assert r.tool_calls == [
            {"function": {"name": "create_task", "arguments": {"title": "Milk"}}},
            {"function": {"name": "log_habit", "arguments": {"name": "Reading"}}},
            {"function": {"name": "broken", "arguments": {"_raw": "not json"}}},
        ]

    def test_capabilities_are_read_once_and_not_cached_when_unknown(self) -> None:
        shows: list[str] = []

        def handler(r: httpx.Request) -> httpx.Response:
            shows.append(json.loads(r.content)["model"])
            return httpx.Response(200, json={"capabilities": ["tools"]}) if shows[-1] == "known" else httpx.Response(404)

        c = self.make(handler)
        assert c.capabilities("known") == c.capabilities("known") == frozenset({"tools"})
        assert c.capabilities("ghost") == frozenset() and c.capabilities("ghost") == frozenset()
        assert shows == ["known", "ghost", "ghost"]

    def test_delete_model(self) -> None:
        self.make(lambda _: httpx.Response(200)).delete_model("tiny")
        with pytest.raises(UpstreamUnavailable):
            self.make(lambda _: httpx.Response(404, text="not found")).delete_model("ghost")
