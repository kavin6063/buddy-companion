"""The automation services over an in-memory database: recipes reacting to bus events
(logged runs, the loop guard, broken rows), focus sessions and their events, the git
push watcher (inbox tailing, coalescing, DND, the model and its fallback), and the routes."""

from __future__ import annotations

import asyncio
import json
import tempfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from buddy.apps.actions.service import ActionsService
from buddy.apps.automation.engine import LiveEffects, RecipeEngine
from buddy.apps.automation.focus import FocusService
from buddy.apps.automation.git_push import GitPushService
from buddy.clock import FrozenClock
from buddy.config import Settings
from buddy.domain.actions.entities import ActionInput
from buddy.errors import UpstreamUnavailable
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.repositories.automation import AutomationRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.ollama.client import ChatResult
from buddy.main import create_app
from tests.apps.companion.test_companion import RecordingHub
from tests.apps.sensing.test_sensing import FakeDnd, FakeNudges
from tests.domain.automation.test_recipes import FakeFx, recipe


@pytest.fixture
def repo(db: Database) -> AutomationRepo:
    return AutomationRepo(db)


def add(repo: AutomationRepo, d: dict[str, Any], name: str = "celebrate") -> int:
    return repo.create_recipe(name, d["trigger"], d["actions"], d["conditions"])


class TestEngine:
    def test_runs_matching_recipes_and_logs_runs(self, repo: AutomationRepo, clock: FrozenClock) -> None:
        rid = add(repo, recipe())
        fx = FakeFx()
        engine = RecipeEngine(repo, fx, clock)
        engine.handle(BuddyEvent("task.completed", {"task": {"title": "other"}}))
        engine.handle(BuddyEvent("task.completed", {"task": {"title": "Q3 report"}}))
        engine.handle(BuddyEvent("task.created", {"task": {"title": "Q3 report"}}))
        assert fx.calls == ["say:yay Q3 report"]
        (run,) = repo.runs(rid)
        assert run.status == "success"
        r = repo.get_recipe(rid)
        assert r is not None and r.run_count == 1 and r.last_run_at

    def test_disabled_and_broken_recipes_never_run(self, repo: AutomationRepo, clock: FrozenClock, db: Database) -> None:
        repo.set_enabled(add(repo, recipe(conditions=[])), False)
        db.execute("INSERT INTO recipes (name, trigger_json, actions_json) VALUES ('broken', '{oops', '[]')")
        fx = FakeFx()
        RecipeEngine(repo, fx, clock).handle(BuddyEvent("task.completed", {"task": {"title": "x"}}))
        assert fx.calls == []
        assert [r.name for r in repo.list_recipes()] == ["celebrate", "broken"]

    def test_a_recipe_that_triggers_itself_is_stopped(self, repo: AutomationRepo, db: Database, bus: EventBus, clock: FrozenClock, service: ActionsService) -> None:
        rid = add(repo, recipe(trigger={"type": "task.created"}, conditions=[], actions=[{"type": "create_task", "params": {"title": "again"}}]))
        hub = RecordingHub()
        engine = RecipeEngine(repo, LiveEffects(service, hub, FakeNudges(), clock, lambda: hub.post("data-changed", {})), clock)  # type: ignore[arg-type]
        bus.subscribe(engine.handle)
        service.create(ActionInput(type="task", title="first", schedule=None))
        statuses = [r.status for r in repo.runs(rid)]
        assert statuses.count("success") == 5 and "skipped" in statuses
        assert hub.of("data-changed")

    def test_live_effects_reach_the_windows(self, clock: FrozenClock, service: ActionsService) -> None:
        hub, nudges = RecordingHub(), FakeNudges()
        fx = LiveEffects(service, hub, nudges, clock, lambda: None)  # type: ignore[arg-type]
        fx.notify("Focus done", "Stretch")
        fx.say("Nice!")
        fx.create_task("Plan", 30)
        assert hub.of("notify") == [{"title": "Focus done", "body": "Stretch"}]
        assert nudges.requests[0]["nudge"]["kind"] == "recipe" and nudges.requests[0]["nudge"]["priority"] == 3
        (task,) = service.list_views()
        assert task.title == "Plan" and task.tags == "auto" and task.schedule is not None


class TestFocus:
    def test_start_end_and_expiry_publish_events(self, repo: AutomationRepo, bus: EventBus, events: list[BuddyEvent], clock: FrozenClock) -> None:
        focus = FocusService(repo, bus, clock)
        focus.start(25, "Deep work")
        clock.advance(minutes=10)
        focus.start(5, "")  # replaces the running one
        assert [e.type for e in events] == ["focus.started", "focus.ended", "focus.started"]
        assert events[1].payload == {"minutes": 10, "label": "Deep work"}
        clock.advance(minutes=4)
        focus.check_expiry()
        assert focus.active() is not None
        clock.advance(minutes=1)
        focus.check_expiry()
        assert focus.active() is None and events[-1].type == "focus.ended"
        assert focus.end() is None


class FakeOllama:
    def __init__(self, reply: str | Exception) -> None:
        self.reply = reply
        self.prompts: list[str] = []

    def chat(self, model: str, messages: list[dict[str, Any]], **_: Any) -> ChatResult:
        self.prompts.append(messages[0]["content"])
        if isinstance(self.reply, Exception):
            raise self.reply
        return ChatResult(content=self.reply)


class TestGitPush:
    def make(self, db: Database, bus: EventBus, tmp: Path, reply: str | Exception = "Shipped! 🚀") -> tuple[GitPushService, FakeNudges, FakeDnd, Path]:
        inbox = tmp / "inbox" / "git-push.jsonl"
        nudges, dnd = FakeNudges(), FakeDnd()
        svc = GitPushService(bus, nudges, dnd, ConfigRepo(db), FakeOllama(reply), inbox)  # type: ignore[arg-type]
        return svc, nudges, dnd, inbox

    def push(self, inbox: Path, line: str) -> None:
        inbox.parent.mkdir(parents=True, exist_ok=True)
        with inbox.open("a") as f:
            f.write(line + "\n")

    def test_old_pushes_are_not_replayed(self, db: Database, bus: EventBus, tmp_path: Path) -> None:
        svc, *_, inbox = self.make(db, bus, tmp_path)
        self.push(inbox, json.dumps({"repo": "old", "branch": "main"}))
        assert svc.new_lines() == []
        self.push(inbox, json.dumps({"repo": "buddy", "branch": "main"}))
        assert len(svc.new_lines()) == 1

    def test_publishes_the_event_and_cheers_once_per_burst(self, db: Database, bus: EventBus, events: list[BuddyEvent], tmp_path: Path) -> None:
        svc, nudges, *_ = self.make(db, bus, tmp_path)
        line = json.dumps({"repo": "buddy", "branch": "main", "commits": 2})
        push = svc.accept(line)
        assert push is not None and svc.accept(line) is None  # coalesced
        assert [e.type for e in events] == ["git.pushed", "git.pushed"]
        asyncio.run(svc.cheer(push))
        assert nudges.requests == [{"text": "Shipped! 🚀", "mood": "happy"}]  # reactive: no nudge

    def test_stays_quiet_in_dnd_and_skips_junk(self, db: Database, bus: EventBus, events: list[BuddyEvent], tmp_path: Path) -> None:
        svc, _, dnd, _ = self.make(db, bus, tmp_path)
        assert svc.accept("{not json") is None and svc.accept("[1]") is None
        assert svc.accept(json.dumps({"repo": "buddy"})) is None  # published for recipes, but no cheer
        dnd.on = "soft"
        assert svc.accept(json.dumps({"repo": "buddy", "branch": "main"})) is None
        assert len(events) == 2

    def test_falls_back_to_a_preset_when_the_model_is_down(self, db: Database, bus: EventBus, tmp_path: Path) -> None:
        svc, nudges, *_ = self.make(db, bus, tmp_path, UpstreamUnavailable("ollama is off"))
        push = svc.accept(json.dumps({"repo": "buddy", "branch": "main"}))
        assert push is not None
        asyncio.run(svc.cheer(push))
        assert nudges.requests[0]["text"] and nudges.requests[0]["mood"] == "happy"


@pytest.fixture
def client() -> Iterator[TestClient]:
    app = create_app(Settings(home=Path(tempfile.mkdtemp())), token="secret")
    with TestClient(app, headers={"Authorization": "Bearer secret"}) as c:
        yield c


class TestRoutes:
    def test_recipe_crud_validation_and_test_runs(self, client: TestClient) -> None:
        bad = client.post("/recipes/validate", json={"def": {"trigger": {"type": "lunch"}, "conditions": [], "actions": []}})
        assert bad.status_code == 422 and "trigger.type" in bad.json()["error"]["message"]
        created = client.post("/recipes", json={"name": "Cheer", "def": recipe()})
        assert created.status_code == 201
        rid = created.json()["id"]
        assert client.put(f"/recipes/{rid}", json={"name": "Cheer up", "def": recipe(conditions=[])}).json()["conditions"] == []
        assert client.post(f"/recipes/{rid}/enabled", json={"enabled": False}).status_code == 204
        assert client.get("/recipes").json()[0]["is_enabled"] == 0
        dry = client.post("/recipes/test", json={"def": recipe(), "payload": {"task": {"title": "a report"}}})
        assert dry.json() == {"state": "dry_run", "steps": ['would say "yay a report"']}
        assert client.delete(f"/recipes/{rid}").status_code == 204
        assert client.delete(f"/recipes/{rid}").status_code == 404

    def test_focus_and_webview_events(self, client: TestClient) -> None:
        assert client.get("/focus").json() is None
        assert client.post("/focus/start", json={"minutes": 25, "label": "Deep work"}).json()["label"] == "Deep work"
        assert client.get("/focus").json()["ends_at"]
        assert client.post("/focus/end").json()["label"] == "Deep work"
        client.post(
            "/recipes",
            json={"name": "Habit", "def": recipe(trigger={"type": "habit.logged"}, conditions=[], actions=[{"type": "notify", "params": {"title": "{{habit.name}}"}}])},
        )
        assert client.post("/events", json={"type": "habit.logged", "payload": {"habit": {"name": "Read"}}}).status_code == 204
        assert client.get("/recipes/runs").json()[0]["status"] == "success"
