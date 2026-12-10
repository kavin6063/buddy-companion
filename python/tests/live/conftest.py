"""Live tests: the real Ollama, the real model. They only run with `LIVE=1` (they are slow, need a pulled model and are not
deterministic), so a plain `pytest` / `npm run py:verify` skips them without touching the network.

    LIVE=1 uv run pytest tests/live -q -s                                   # the agent eval, chat turns, grammar mode, the benchmark
    LIVE=1 uv run pytest tests/live/test_agent_eval.py -s                    # the agent eval alone (the measure for chat changes)
    LIVE=1 MODELS=qwen3:4b-instruct,other:tag uv run pytest tests/live/test_models.py -s   # compare models before switching
"""

from __future__ import annotations

import os
import threading
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path

import pytest

from buddy.apps.actions.service import ActionsService
from buddy.apps.automation.focus import FocusService
from buddy.apps.chat.assemble import build_chat
from buddy.apps.chat.dialog import DialogService
from buddy.apps.chat.memory import MemoryService
from buddy.apps.chat.service import ChatReply, ChatService
from buddy.apps.companion.briefing import BriefingService
from buddy.apps.companion.dnd import DndService
from buddy.apps.companion.nudges import NudgeService
from buddy.apps.companion.presence import PresenceService
from buddy.clock import Clock, SystemClock
from buddy.config import Settings
from buddy.events import EventBus
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.repositories.automation import AutomationRepo
from buddy.infrastructure.db.repositories.chatlog import ChatLogRepo
from buddy.infrastructure.db.repositories.companion import BriefingRepo, DndLogRepo, NudgeLogRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.habits import HabitsRepo
from buddy.infrastructure.db.repositories.pending_actions import PendingActionsRepo
from buddy.infrastructure.ollama.client import OllamaClient
from buddy.infrastructure.ws.hub import Hub

HERE = Path(__file__).parent
LIVE = os.environ.get("LIVE") == "1"


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    """Marks every test here that needs the real model (it uses the `ollama` fixture, directly or through `chat`) as `live`, and
    skips those unless LIVE=1. The few hermetic checks in this directory (the eval fixture parses) run with the normal suite."""
    skip = pytest.mark.skip(reason="live Ollama test: set LIVE=1 to run it")
    for item in items:
        if HERE not in Path(str(item.path)).parents or "ollama" not in getattr(item, "fixturenames", ()):
            continue
        item.add_marker(pytest.mark.live)
        if not LIVE:
            item.add_marker(skip)


@pytest.fixture(scope="session")
def ollama() -> Iterator[OllamaClient]:
    """One client for the run; fails loudly (rather than scoring every line as an error) when Ollama is down."""
    url = Settings().ollama_url
    client = OllamaClient(url)
    if not client.ping():
        client.close()
        pytest.fail(f"LIVE=1 but Ollama isn't reachable at {url}. Start it with `ollama serve`.")
    yield client
    client.close()


@pytest.fixture
def say(capsys: pytest.CaptureFixture[str]) -> Callable[..., None]:
    """Prints a line to the terminal even without `-s` (the TS live tests used console.log)."""

    def _say(*parts: object) -> None:
        with capsys.disabled():
            print(*parts, flush=True)

    return _say


@dataclass
class LiveChat:
    """A ChatService over an in-memory database, talking to the real Ollama (same wiring as container.init)."""

    service: ChatService
    actions: ActionsService
    habits: HabitsRepo
    config: ConfigRepo
    log: ChatLogRepo
    clock: Clock
    dnd: DndService

    def send(self, text: str, mode: str = "chat") -> ChatReply:
        """One chat turn. The service does its memory upkeep (fact extraction, summaries) on a background thread; waiting for it
        keeps turns ordered (a fact learned on one turn is there for the next) and the database open until it is done."""
        before = set(threading.enumerate())
        reply = self.service.send_message(text, mode)
        for t in set(threading.enumerate()) - before:
            t.join(timeout=120)
        return reply


def build_live_chat(db: Database, ollama: OllamaClient, clock: Clock) -> LiveChat:
    """The chat stack over `db` and the real model, wired by the same build_chat as the app (the agent eval builds one per case)."""
    bus = EventBus()
    hub = Hub()  # not bound to a loop: what the buddy would say out loud goes nowhere
    actions = ActionsService(db, bus, clock)
    config = ConfigRepo(db)
    habits = HabitsRepo(db)
    automation = AutomationRepo(db)
    chat_log = ChatLogRepo(db)
    nudges = NudgeService(hub, bus, NudgeLogRepo(db), config)
    dnd = DndService(hub, config, DndLogRepo(db), nudges)
    presence = PresenceService(hub, bus, config, nudges, dnd, BriefingService(BriefingRepo(db), config, nudges, sleep=lambda _s: None))
    service = build_chat(
        actions=actions,
        habits=habits,
        automation=automation,
        focus=FocusService(automation, bus, clock),
        dialog=DialogService(PendingActionsRepo(db), actions, config, clock),
        presence=presence,
        memory=MemoryService(chat_log, config, ollama),
        chat_log=chat_log,
        config=config,
        ollama=ollama,
        bus=bus,
        clock=clock,
    )
    return LiveChat(service, actions, habits, config, chat_log, clock, dnd)


@pytest.fixture
def chat(db: Database, ollama: OllamaClient) -> LiveChat:
    return build_live_chat(db, ollama, SystemClock())
