"""Wiring: one place that builds the singletons and hands them to routers.
`init()` runs once at startup (and per-test with a fresh in-memory database)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from buddy.apps.actions.service import ActionsService
from buddy.apps.activity.service import ActivityService
from buddy.apps.automation.engine import LiveEffects, RecipeEngine
from buddy.apps.automation.focus import FocusService
from buddy.apps.automation.git_push import GitPushService
from buddy.apps.chat.assemble import build_chat
from buddy.apps.chat.dialog import DialogService
from buddy.apps.chat.memory import MemoryService
from buddy.apps.chat.service import ChatService
from buddy.apps.companion.briefing import BriefingService
from buddy.apps.companion.dnd import DndService
from buddy.apps.companion.nudges import NudgeService
from buddy.apps.companion.presence import PresenceService
from buddy.apps.habits.service import HabitsService
from buddy.apps.proactivity.service import ProactivityService
from buddy.apps.sensing.audio import AudioService
from buddy.apps.sensing.mood import MoodService
from buddy.apps.sensing.power import PowerService
from buddy.apps.sensing.weather import WeatherService
from buddy.apps.sync.service import SyncService
from buddy.clock import Clock, SystemClock
from buddy.config import Settings
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.repositories.activity import ActivityRepo
from buddy.infrastructure.db.repositories.automation import AutomationRepo
from buddy.infrastructure.db.repositories.avatars import AvatarsRepo
from buddy.infrastructure.db.repositories.chatlog import ChatLogRepo
from buddy.infrastructure.db.repositories.companion import BriefingRepo, DndLogRepo, NudgeLogRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.habits import HabitsRepo
from buddy.infrastructure.db.repositories.occurrences import SqliteOccurrencesRepo
from buddy.infrastructure.db.repositories.pending_actions import PendingActionsRepo
from buddy.infrastructure.db.repositories.tier2 import AudioOverridesRepo, MoodRepo, WeatherCacheRepo
from buddy.infrastructure.ollama.client import OllamaClient
from buddy.infrastructure.weather_http import OpenMeteo
from buddy.infrastructure.ws.hub import Hub


@dataclass
class Container:
    settings: Settings
    db: Database
    bus: EventBus
    hub: Hub
    clock: Clock
    actions: ActionsService
    config: ConfigRepo
    dialog: DialogService
    chat: ChatService
    nudges: NudgeService
    dnd: DndService
    briefing: BriefingService
    briefing_repo: BriefingRepo
    presence: PresenceService
    nudge_log: NudgeLogRepo
    power: PowerService
    audio: AudioService
    overrides: AudioOverridesRepo
    weather: WeatherService
    mood: MoodService
    automation: AutomationRepo
    focus: FocusService
    recipes: RecipeEngine
    git_push: GitPushService
    chat_log: ChatLogRepo
    memory: MemoryService
    habits: HabitsService
    avatars: AvatarsRepo
    ollama: OllamaClient
    proactivity: ProactivityService
    sync: SyncService
    activity: ActivityService

    def loops(self) -> list[Any]:
        """Every service that runs a background loop (`run_forever`), in the order they start. main.py starts exactly these."""
        return [
            self.power,
            self.audio,
            self.weather,
            self.mood,
            self.focus,
            self.git_push,
            self.proactivity,
            self.activity,
            self.memory,
        ]


_container: Container | None = None


def init(settings: Settings, db: Database | None = None, clock: Clock | None = None) -> Container:
    global _container
    db = db or Database(settings.db_path)
    bus = EventBus()
    hub = Hub()
    clock = clock or SystemClock()
    actions = ActionsService(db, bus, clock)
    config = ConfigRepo(db)
    ollama = OllamaClient(settings.ollama_url)
    chat_log = ChatLogRepo(db)
    habits_repo = habits = HabitsRepo(db)
    automation = AutomationRepo(db)
    nudge_log = NudgeLogRepo(db)
    nudges = NudgeService(hub, bus, nudge_log, config)
    dnd = DndService(hub, config, DndLogRepo(db), nudges)
    briefing_repo = BriefingRepo(db)
    briefing = BriefingService(briefing_repo, config, nudges)
    overrides = AudioOverridesRepo(db)
    weather_cache = WeatherCacheRepo(db)
    power = PowerService(hub, config, nudges, dnd)
    audio = AudioService(hub, config, nudges, dnd, overrides)
    weather = WeatherService(hub, config, nudges, dnd, weather_cache, OpenMeteo())
    mood = MoodService(hub, bus, config, nudges, MoodRepo(db), briefing_repo, SqliteOccurrencesRepo(db), weather_cache, overrides)
    briefing.extras_provider = weather.briefing_extras
    presence = PresenceService(hub, bus, config, nudges, dnd, briefing, audio=audio, weather=weather, mood=mood)
    dialog = DialogService(PendingActionsRepo(db), actions, config, clock)
    focus = FocusService(automation, bus, clock)
    memory = MemoryService(chat_log, config, ollama)
    chat = build_chat(
        actions=actions,
        habits=habits,
        automation=automation,
        focus=focus,
        dialog=dialog,
        presence=presence,
        memory=memory,
        chat_log=chat_log,
        config=config,
        ollama=ollama,
        bus=bus,
        clock=clock,
    )
    recipes = RecipeEngine(automation, LiveEffects(actions, hub, nudges, clock, lambda: hub.post("data-changed", {})), clock)
    git_push = GitPushService(bus, nudges, dnd, config, ollama, settings.home / "inbox" / "git-push.jsonl")
    _container = Container(
        settings=settings,
        db=db,
        bus=bus,
        hub=hub,
        clock=clock,
        actions=actions,
        config=config,
        dialog=dialog,
        chat=chat,
        nudges=nudges,
        dnd=dnd,
        briefing=briefing,
        briefing_repo=briefing_repo,
        presence=presence,
        nudge_log=nudge_log,
        power=power,
        audio=audio,
        overrides=overrides,
        weather=weather,
        mood=mood,
        automation=automation,
        focus=focus,
        recipes=recipes,
        git_push=git_push,
        chat_log=chat_log,
        memory=memory,
        habits=HabitsService(habits_repo, bus, clock),
        avatars=AvatarsRepo(db),
        ollama=ollama,
        proactivity=ProactivityService(actions, habits_repo, automation, config, ollama, nudges, clock),
        sync=SyncService(actions, habits_repo),
        activity=ActivityService(nudges, ActivityRepo(db), clock),
    )
    # every bus event reaches the windows too (the buddy's mood, the push sound) and the recipes
    bus.subscribe(lambda e: hub.post("buddy-event", e.as_dict()))
    bus.subscribe(recipes.handle)
    return _container


def get() -> Container:
    if _container is None:
        raise RuntimeError("container not initialised")
    return _container


def actions_service() -> ActionsService:
    return get().actions


def chat_service() -> ChatService:
    return get().chat


def dialog_service() -> DialogService:
    return get().dialog


def changed() -> None:
    """Tell every window that data it may be showing has changed."""
    get().hub.post("data-changed", {})


def publish(event: BuddyEvent) -> None:
    get().bus.publish(event)
