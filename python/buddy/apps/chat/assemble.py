"""Builds the chat: its tools, the agent and the service, in one place (container.py and the live tests share it)."""

from __future__ import annotations

from buddy.apps.actions.service import ActionsService
from buddy.apps.automation.focus import FocusService
from buddy.apps.chat.agent import Agent
from buddy.apps.chat.dialog import DialogService
from buddy.apps.chat.grammar import GrammarService
from buddy.apps.chat.memory import MemoryService
from buddy.apps.chat.service import ChatService, journal_line
from buddy.apps.chat.toolkit.automation import AutomationTools
from buddy.apps.chat.toolkit.companion import CompanionTools
from buddy.apps.chat.toolkit.drafts import DraftTools
from buddy.apps.chat.toolkit.habits import HabitTools
from buddy.apps.chat.toolkit.registry import ToolRegistry
from buddy.apps.chat.toolkit.tasks import TaskTools
from buddy.apps.companion.presence import PresenceService
from buddy.clock import Clock
from buddy.events import EventBus
from buddy.infrastructure.db.repositories.automation import AutomationRepo
from buddy.infrastructure.db.repositories.chatlog import ChatLogRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.habits import HabitsRepo
from buddy.infrastructure.ollama.client import OllamaClient


def build_chat(
    *,
    actions: ActionsService,
    habits: HabitsRepo,
    automation: AutomationRepo,
    focus: FocusService,
    dialog: DialogService,
    presence: PresenceService,
    memory: MemoryService,
    chat_log: ChatLogRepo,
    config: ConfigRepo,
    ollama: OllamaClient,
    bus: EventBus,
    clock: Clock,
) -> ChatService:
    grammar = GrammarService(ollama, config)

    def journal(entry: str) -> None:
        chat_log.add_memory("journal", journal_line(clock.now(), entry), None)

    registry = ToolRegistry(
        [
            *TaskTools(actions, dialog, clock).tools(),
            *DraftTools(dialog).tools(),
            *HabitTools(habits, bus, clock).tools(),
            *AutomationTools(automation, focus, memory.remember).tools(),
            *CompanionTools(presence, config, grammar, journal).tools(),
        ]
    )

    return ChatService(
        actions,
        habits,
        automation,
        dialog,
        Agent(ollama, registry),
        grammar,
        memory,
        chat_log,
        config,
        clock,
        slash=presence.run_slash,
    )
