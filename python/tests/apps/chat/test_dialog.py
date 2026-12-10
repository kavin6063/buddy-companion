"""The chat draft flow against the real services and an in-memory database, driven the way the agent drives it:
tool calls with slots (what the model understood) and chip clicks. No model involved."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest

from buddy.apps.actions.service import ActionsService
from buddy.apps.automation.focus import FocusService
from buddy.apps.chat.dialog import DialogService
from buddy.apps.chat.toolkit.automation import AutomationTools
from buddy.apps.chat.toolkit.base import ToolResult, TurnContext
from buddy.apps.chat.toolkit.drafts import DraftTools
from buddy.apps.chat.toolkit.habits import HabitTools
from buddy.apps.chat.toolkit.registry import ToolRegistry
from buddy.apps.chat.toolkit.tasks import TaskTools, open_tasks
from buddy.clock import FrozenClock, local, to_iso
from buddy.domain.actions.entities import ActionInput, IntervalSchedule
from buddy.events import EventBus
from buddy.infrastructure.db.connection import Database
from buddy.infrastructure.db.repositories.automation import AutomationRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.habits import HabitsRepo
from buddy.infrastructure.db.repositories.pending_actions import PendingActionsRepo

NOW = local(2026, 10, 24, 10)  # Sat 24 Oct 2026, 10:00


@pytest.fixture
def clock() -> FrozenClock:
    return FrozenClock(NOW)


@pytest.fixture
def actions(db: Database, bus: EventBus, clock: FrozenClock) -> ActionsService:
    return ActionsService(db, bus, clock)


@pytest.fixture
def dialog(db: Database, actions: ActionsService, clock: FrozenClock) -> DialogService:
    return DialogService(PendingActionsRepo(db), actions, ConfigRepo(db), clock)


class Chat:
    """Runs tools the way the agent does: with this turn's context (open tasks, habits, the open draft)."""

    def __init__(self, db: Database, bus: EventBus, clock: FrozenClock, actions: ActionsService, dialog: DialogService) -> None:
        automation = AutomationRepo(db)
        self.habits = HabitsRepo(db)
        self.remembered: list[str] = []
        self.registry = ToolRegistry(
            [
                *TaskTools(actions, dialog, clock).tools(),
                *DraftTools(dialog).tools(),
                *HabitTools(self.habits, bus, clock).tools(),
                *AutomationTools(automation, FocusService(automation, bus, clock), self.remembered.append).tools(),
            ]
        )
        self.actions, self.dialog, self.clock = actions, dialog, clock

    def ctx(self, said: str = "") -> TurnContext:
        now = self.clock.now()
        return TurnContext(now, said, open_tasks(self.actions, now), tuple(h.name for h in self.habits.list_rows()), self.dialog.current())

    def run(self, tool: str, **args: Any) -> ToolResult:
        return self.registry.run(tool, args, self.ctx())

    def offered(self) -> list[str]:
        return [t.name for t in self.registry.offered(self.ctx())]


@pytest.fixture
def chat(db: Database, bus: EventBus, clock: FrozenClock, actions: ActionsService, dialog: DialogService) -> Chat:
    return Chat(db, bus, clock, actions, dialog)


def set_auto(db: Database) -> None:
    ConfigRepo(db).set("task_approval", "auto")


def status(r: ToolResult) -> str:
    assert r.draft is not None
    return str(r.draft["status"])


def draft_id(r: ToolResult) -> int:
    assert r.draft is not None
    return int(r.draft["id"])


class TestApprovalMode:
    def test_asks_for_missing_details_previews_then_creates_exactly_once(self, chat: Chat, actions: ActionsService, dialog: DialogService) -> None:
        r1 = chat.run("create_task", kind="reminder", title="Call the bank")
        assert status(r1) == "asking" and r1.final and r1.say == "When should I remind you?"
        r2 = chat.run("update_draft", when="tomorrow at 6 pm")
        assert status(r2) == "preview" and actions.list_views() == []
        ok = chat.run("approve_draft")
        assert status(ok) == "approved" and not ok.final and ok.facts == ["Call the bank", "6:00 PM"]
        (item,) = actions.list_views()
        assert item.next is not None and item.next.fire_at == to_iso(local(2026, 10, 25, 18))
        # a second approve (a double click on the card) creates nothing
        assert dialog.approve(draft_id(r2)).changed is False
        assert len(actions.list_views()) == 1

    def test_draft_tools_are_offered_only_while_a_draft_is_open(self, chat: Chat) -> None:
        assert "approve_draft" not in chat.offered() and "update_draft" not in chat.offered()
        chat.run("create_task", kind="reminder", title="Stretch")
        assert {"update_draft", "approve_draft", "cancel_draft"} <= set(chat.offered())
        chat.run("cancel_draft")
        assert "approve_draft" not in chat.offered()

    def test_cancel_mid_flow_creates_nothing(self, chat: Chat, actions: ActionsService) -> None:
        chat.run("create_task", kind="reminder", title="Stretch")
        out = chat.run("cancel_draft")
        assert out.say == "Okay, scrapped it 👍" and actions.list_views() == []

    def test_a_time_the_rules_cant_read_asks_again(self, chat: Chat, dialog: DialogService) -> None:
        chat.run("create_task", kind="reminder", title="Call mom")
        r = chat.run("update_draft", when="purple monkey")
        assert r.say is not None and "couldn't read “purple monkey”" in r.say and status(r) == "asking"
        assert dialog.current() is not None

    def test_a_new_request_replaces_the_open_draft(self, chat: Chat, dialog: DialogService) -> None:
        chat.run("create_task", kind="reminder", title="Call mom")
        chat.run("create_task", kind="alarm", when="7am")
        current = dialog.current()
        assert current is not None and current.draft is not None and current.draft.kind == "alarm"

    def test_delete_asks_first(self, chat: Chat, actions: ActionsService) -> None:
        t = actions.create(ActionInput("task", "Old thing", None))
        r = chat.run("delete_task", task_id=t.id)
        assert status(r) == "preview" and r.final and "Delete “Old thing”" in (r.say or "")
        assert "update_draft" not in chat.offered()  # a delete can only be confirmed or kept
        keep = chat.run("cancel_draft")
        assert keep.say == "Okay, I'll keep it 👍" and actions.get(t.id) is not None
        chat.run("delete_task", task_id=t.id)
        done = chat.run("approve_draft")
        assert done.ok and actions.get(t.id) is None

    def test_warns_about_duplicates(self, chat: Chat, actions: ActionsService, db: Database) -> None:
        set_auto(db)
        first = chat.run("create_task", kind="reminder", title="Call mom", when="tomorrow at 6 pm")
        assert status(first) == "approved"
        second = chat.run("create_task", kind="reminder", title="Call mom", when="tomorrow at 6 pm")
        assert status(second) == "preview" and "already have one" in (second.say or "")
        assert len(actions.list_views()) == 1


class TestAutoMode:
    def test_creates_complete_requests_immediately_and_can_undo(self, chat: Chat, actions: ActionsService, dialog: DialogService, db: Database) -> None:
        set_auto(db)
        r = chat.run("create_task", kind="interval", title="Stretch", every_minutes=45)
        assert status(r) == "approved"
        v = actions.list_views()[0]
        assert isinstance(v.schedule, IntervalSchedule) and v.schedule.every_min == 45
        assert dialog.undo(draft_id(r)).view["status"] == "undone"
        assert actions.list_views() == []

    def test_still_asks_when_something_is_missing(self, chat: Chat, actions: ActionsService, db: Database) -> None:
        set_auto(db)
        assert status(chat.run("create_task", kind="reminder", title="Call the bank")) == "asking"
        assert status(chat.run("update_draft", when="in 2 hours")) == "approved"
        assert actions.list_views()[0].title == "Call the bank"

    def test_water_reminders_hold_the_bottle(self, chat: Chat, actions: ActionsService, db: Database) -> None:
        set_auto(db)
        chat.run("create_task", kind="water", every_minutes=120)
        v = actions.list_views()[0]
        assert v.title == "Drink water" and v.emoji == "obj:bottle" and v.tags == "health"
        assert isinstance(v.schedule, IntervalSchedule) and (v.schedule.every_min, v.schedule.active_start, v.schedule.active_end) == (120, "08:00", "22:00")


class TestTheLoggedFailures:
    """The phrasings the old rules got wrong (from the chat log), as the model's slots: each resolves cleanly."""

    def test_alarm_in_30_seconds_keeps_its_seconds(self, chat: Chat, actions: ActionsService, db: Database) -> None:
        set_auto(db)
        r = chat.run("create_task", kind="alarm", when="in 30 seconds")
        assert status(r) == "approved" and r.facts == ["Alarm", "10:00:30 AM"]
        (alarm,) = actions.list_views()
        assert alarm.type == "alarm" and alarm.next is not None and alarm.next.fire_at == to_iso(NOW + timedelta(seconds=30))

    def test_water_in_two_minutes_gets_a_clean_title(self, chat: Chat, actions: ActionsService, db: Database) -> None:
        set_auto(db)
        chat.run("create_task", kind="reminder", title="Drink water", when="in two minutes", emoji="💧")
        (v,) = actions.list_views()
        assert (v.title, v.emoji) == ("Drink water", "💧") and v.next is not None and v.next.fire_at == to_iso(local(2026, 10, 24, 10, 2))

    def test_a_time_without_a_subject_asks_what_not_when(self, chat: Chat) -> None:
        r = chat.run("create_task", kind="reminder", when="in one minute")
        assert status(r) == "asking" and r.draft is not None and r.draft["draft"]["asking"] == "title"


class TestTaskTime:
    """A task asks for a time like a reminder or an alarm does; "No time" keeps a plain to-do possible."""

    def test_a_plain_task_asks_when_it_is_due_and_offers_no_time(self, chat: Chat) -> None:
        r = chat.run("create_task", kind="task", title="Buy milk")
        assert r.say == "When is it due?" and r.choices[-1] == {"label": "No time", "value": "notime:"} and len(r.choices) == 4

    def test_the_no_time_chip_makes_a_task_without_a_schedule(self, chat: Chat, dialog: DialogService, actions: ActionsService) -> None:
        r = chat.run("create_task", kind="task", title="Buy milk")
        chosen = dialog.choose(draft_id(r), "notime:")
        assert chosen.view["status"] == "preview" and chosen.view["draft"]["noTime"] is True
        dialog.approve(draft_id(r))
        (task,) = actions.list_views()
        assert (task.title, task.type, task.schedule) == ("Buy milk", "task", None)

    def test_saying_there_is_no_time(self, chat: Chat) -> None:
        chat.run("create_task", kind="task", title="Buy milk")
        r = chat.run("update_draft", no_time=True)
        assert status(r) == "preview" and r.draft is not None and r.draft["draft"]["due"] is None

    def test_a_chip_that_isnt_offered_changes_nothing(self, chat: Chat, dialog: DialogService) -> None:
        r = chat.run("create_task", kind="reminder", title="Stretch")
        assert dialog.choose(draft_id(r), "at:2030-01-01T00:00:00.000Z").view["status"] == "asking"

    def test_reminders_and_alarms_ask_their_own_question(self, chat: Chat) -> None:
        assert chat.run("create_task", kind="reminder", title="Stretch").say == "When should I remind you?"
        assert chat.run("create_task", kind="alarm").say == "What time should the alarm ring?"

    def test_auto_mode_creates_a_task_that_has_a_time_and_still_asks_for_one_that_has_none(self, chat: Chat, db: Database, actions: ActionsService) -> None:
        set_auto(db)
        assert status(chat.run("create_task", kind="task", title="Buy milk")) == "asking"
        assert status(chat.run("create_task", kind="task", title="Pay rent", when="tomorrow at 9am")) == "approved"
        assert len(actions.list_views()) == 1


class TestTools:
    def test_existing_tasks_are_picked_from_the_open_list(self, chat: Chat, actions: ActionsService) -> None:
        t = actions.create(ActionInput("task", "Buy milk", None))
        schema = next(s for s in chat.registry.schemas(chat.ctx()) if s["function"]["name"] == "complete_task")
        assert schema["function"]["parameters"]["properties"]["task_id"]["enum"] == [t.id]
        assert chat.run("complete_task", task_id=t.id + 99).ok is False  # not an open task: the model is told the allowed ids
        done = chat.run("complete_task", task_id=t.id)
        assert done.ok and done.facts == ["Buy milk"]
        assert "complete_task" not in chat.offered()  # nothing left to complete

    def test_a_title_still_finds_a_task(self, chat: Chat, actions: ActionsService) -> None:
        actions.create(ActionInput("task", "Buy milk", None))
        assert chat.run("complete_task", title="milk").ok

    def test_update_moves_a_task_by_a_spoken_time(self, chat: Chat, actions: ActionsService) -> None:
        t = actions.create(ActionInput("task", "Call the bank", None))
        r = chat.run("update_task", task_id=t.id, when="tomorrow at 5pm", new_title="Call the bank about the card")
        assert r.ok and r.facts == ["Call the bank about the card", "5:00 PM"]
        assert chat.run("update_task", task_id=t.id, when="sometime").ok is False

    def test_habits_are_logged_by_name_from_the_users_habits(self, chat: Chat, events: list[Any]) -> None:
        assert "log_habit" not in chat.offered()
        chat.run("create_habit", name="Yoga")
        assert chat.run("log_habit", name="Running").ok is False
        logged = chat.run("log_habit", name="Yoga")
        assert logged.ok and "1" in logged.summary
        assert any(e.type == "habit.logged" for e in events)

    def test_recipes_focus_and_memory(self, chat: Chat) -> None:
        assert chat.run("create_recipe", name="Morning", trigger="time.daily", time="08:00", action="buddy_say", text="gm").ok
        assert chat.run("create_recipe", name="Bad", trigger="time.daily", time="25:99", action="buddy_say", text="gm").ok is False
        assert chat.run("start_focus", minutes=25).ok
        assert chat.run("stop_focus").ok
        assert chat.run("stop_focus").ok is False
        assert chat.run("remember", fact="Prefers tea over coffee").ok and chat.remembered == ["Prefers tea over coffee"]

    def test_bad_arguments_are_reported_for_the_model_to_correct(self, chat: Chat) -> None:
        r = chat.run("create_task", kind="meeting")
        assert r.ok is False and "not valid" in r.result and "kind" in r.result
        assert chat.run("format_disk").ok is False
        assert chat.run("create_task", kind="task", title="x", emoji="smile").ok  # a word for an emoji is dropped, not drawn

    def test_schemas_are_compact(self, chat: Chat) -> None:
        params = next(s for s in chat.registry.schemas(chat.ctx()) if s["function"]["name"] == "create_task")["function"]["parameters"]
        assert params["required"] == ["kind"]
        assert params["properties"]["every_minutes"]["type"] == "integer" and "anyOf" not in params["properties"]["every_minutes"]
        assert all("title" not in spec for spec in params["properties"].values())
