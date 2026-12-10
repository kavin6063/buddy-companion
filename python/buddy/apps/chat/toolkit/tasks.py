"""Chat tools for tasks, reminders and alarms.

Creating and deleting go through a chat draft (DialogService: questions, preview, approval, undo). The model
hands over what it understood as slots; the time is the phrase the user said, resolved here by the app's own
time rules. Existing items are picked by id from the open tasks the model is shown."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Literal

from pydantic import Field, field_validator

from buddy.apps.actions.service import ActionsService
from buddy.apps.chat.dialog import DialogService
from buddy.apps.chat.toolkit.base import Args, OpenTask, Tool, ToolResult, TurnContext, draft_result
from buddy.clock import Clock, parse_iso, to_iso
from buddy.domain.actions.describe import schedule_label
from buddy.domain.actions.entities import ActionInput, ActionView, IntervalSchedule, RepeatSchedule, Schedule
from buddy.domain.actions.input_ import due_of, is_interval, is_overdue, repeat_of, schedule_at
from buddy.domain.chat.parse import draft_from_slots
from buddy.domain.chat.time_ import describe_when
from buddy.domain.chat.when import resolve_when

#: How many open tasks the model is shown (newest first); older ones are still found by title.
OPEN_TASKS_SHOWN = 40
#: Props drawn by hand instead of an emoji (see the webview's heldObjects registry).
HELD_PROPS = ("obj:bottle",)


def clock_of(d: datetime, now: datetime) -> str:
    """The time part of describe_when ("6:00 PM", "2:50:43 PM"): what a confirmation must get right."""
    return describe_when(d, now).rsplit(" at ", 1)[-1]


def _fmt(d: datetime | None) -> str:
    return d.astimezone().strftime("%a %-d %b, %H:%M") if d else "no due date"


def when_of(v: ActionView, now: datetime) -> str:
    if is_interval(v):
        return schedule_label(v.schedule)
    due = due_of(v)
    label = f"due {describe_when(due, now)}" if due else ""
    if isinstance(v.schedule, RepeatSchedule):
        label += f", {schedule_label(v.schedule)}"
    return label


def open_tasks(actions: ActionsService, now: datetime) -> tuple[OpenTask, ...]:
    views = sorted(actions.list_views("open", limit=500), key=lambda v: -v.id)[:OPEN_TASKS_SHOWN]
    return tuple(OpenTask(v.id, v.title, when_of(v, now)) for v in views)


def _task_ids(ctx: TurnContext) -> dict[str, list[Any]]:
    return {"task_id": [t.id for t in ctx.open_tasks]}


def _has_tasks(ctx: TurnContext) -> bool:
    return bool(ctx.open_tasks)


TASK_ID = "The task's id from the open tasks list"
TASK_TITLE = "Only when the task isn't in the list: its title or part of it"


class CreateTask(Args):
    kind: Literal["reminder", "alarm", "task", "interval", "water"] = Field(
        description="reminder: tell the user something at a time (also daily/weekly repeating ones, and a one-time 'drink water in 5 min'). "
        "alarm: ring at a time (waking up). task: a to-do for their list (a time is optional). "
        "interval: repeat every N minutes or hours all day ('stretch every hour'). water: drink-water reminders every N minutes or hours"
    )
    title: str = Field(
        "",
        max_length=200,
        description="What it's about, short, in the user's words without 'remind me to' (e.g. 'Call mom', 'Take meds'). Never 'Reminder' or the request itself: "
        "never the time ('One minute'); leave it empty if they didn't say what, and the app asks",
    )
    when: str = Field(
        "",
        max_length=120,
        description="The time exactly as the user said it, spelling fixed: 'in 30 seconds', 'tomorrow at 9am', 'friday 10am', 'after lunch', '9am' for a repeat."
        " Add am or pm only when their words make it certain (waking up is am). Empty when they gave no time: never make one up, the app asks",
    )
    repeat: str = Field("", max_length=80, description="Only if the user said it repeats on days: 'every monday', 'every weekday', 'daily', 'every weekend'")
    every_minutes: int | None = Field(None, ge=1, le=1440, description="interval and water only: minutes between reminders ('every hour' is 60)")
    emoji: str = Field("", max_length=16, description="Optional: one emoji that fits it")
    attach_to_task_id: int | None = Field(None, description="Only to remind the user about a task already in the open tasks list: its id")

    @field_validator("emoji")
    @classmethod
    def _one_emoji(cls, v: str) -> str:
        """An emoji or a known prop; anything else (a word, a shortcode) is dropped rather than drawn."""
        return v if v in HELD_PROPS or (v and not any(c.isascii() and c.isalnum() for c in v)) else ""


class ListTasks(Args):
    filter: Literal["open", "today", "overdue", "done"] = Field("open", description="Which tasks")


class PickTask(Args):
    task_id: int | None = Field(None, description=TASK_ID)
    title: str = Field("", max_length=200, description=TASK_TITLE)


class UpdateTask(PickTask):
    new_title: str = Field("", max_length=200, description="The new title, if it changes")
    when: str = Field("", max_length=120, description="The new time exactly as the user said it ('tomorrow at 5pm'), if it changes")
    priority: int | None = Field(None, ge=1, le=3, description="1 low, 2 normal, 3 high, if it changes")


class SnoozeTask(PickTask):
    minutes: int = Field(15, ge=1, le=1440, description="How many minutes to snooze it")


class TaskTools:
    def __init__(self, actions: ActionsService, dialog: DialogService, clock: Clock) -> None:
        self._actions = actions
        self._dialog = dialog
        self._clock = clock

    def tools(self) -> list[Tool[Any]]:
        return [
            Tool(
                "create_task",
                "Create a reminder, alarm, repeating reminder or to-do when the user asks for one. Pass what they said; the app asks for anything "
                "missing and shows a preview, so call it even when the time or title is missing.",
                CreateTask,
                self.create,
                enums=lambda ctx: {"attach_to_task_id": [t.id for t in ctx.open_tasks]},
            ),
            Tool("list_tasks", "List the user's tasks, reminders and alarms.", ListTasks, self.list_tasks),
            Tool("complete_task", "Mark one of the open tasks as done.", PickTask, self.complete, _task_ids, _has_tasks),
            Tool("update_task", "Rename an open task, move it to another time, or change its priority.", UpdateTask, self.update, _task_ids, _has_tasks),
            Tool("snooze_task", "Snooze an open task for some minutes.", SnoozeTask, self.snooze, _task_ids, _has_tasks),
            Tool("delete_task", "Delete an open task (the user is asked to confirm first).", PickTask, self.delete, _task_ids, _has_tasks),
        ]

    # ---------- helpers ----------

    def _resolve(self, a: PickTask) -> ActionView | None:
        if a.task_id:
            v = self._actions.get(a.task_id)
            return v if v is not None and v.status != "done" else None
        return self._actions.find_by_title(a.title) if a.title else None

    def _not_found(self, a: PickTask) -> ToolResult:
        return ToolResult(False, f"no open task {('#' + str(a.task_id)) if a.task_id else repr(a.title)}; use an id from the open tasks list", "Task not found")

    def _move_due(self, v: ActionView, due: datetime) -> Schedule:
        """The same schedule moved to a new due time (a repeat keeps its rule from there on)."""
        s = v.schedule
        if isinstance(s, RepeatSchedule):
            return schedule_at(due, repeat_of(s), s.lead_min, s.until_at)
        lead = s.lead_min if s is not None and not isinstance(s, IntervalSchedule) else 0
        return schedule_at(due, None, lead)

    def _line(self, v: ActionView) -> str:
        now = self._clock.now()
        status = "done" if v.status == "done" else ("overdue" if is_overdue(v, now) else ("paused" if v.status == "paused" else "open"))
        when = when_of(v, now) or "no time"
        return f'#{v.id} {v.type} "{v.title}" ({status}, {when})'

    # ---------- handlers ----------

    def create(self, a: CreateTask, ctx: TurnContext) -> ToolResult:
        now = self._clock.now()
        d = draft_from_slots(a.kind, title=a.title, when=a.when, repeat=a.repeat, every_minutes=a.every_minutes, now=now, emoji=a.emoji or None, source=ctx.user_text)
        if a.attach_to_task_id:
            t = self._actions.get(a.attach_to_task_id)
            if t is None:
                return ToolResult(False, f"no open task #{a.attach_to_task_id}", "Task not found")
            d.attach_task_id, d.title, d.kind, d.remind = t.id, t.title, "reminder", True
        reply = self._dialog.start_draft(d)
        draft = reply.view.get("draft") or {}
        facts = [str(draft["title"])] if draft.get("title") else []
        if isinstance(draft.get("due"), str):
            facts.append(clock_of(parse_iso(draft["due"]), now))
        return draft_result(reply, facts)

    def list_tasks(self, a: ListTasks, ctx: TurnContext) -> ToolResult:
        f = a.filter
        now = self._clock.now()
        if f == "overdue":
            items = self._actions.overdue()
        elif f == "done":
            items = self._actions.list_views("done", limit=15)
        elif f == "today":
            end = now.astimezone().replace(hour=23, minute=59, second=59, microsecond=999000)
            items = [v for v in self._actions.list_views("open", due_before=to_iso(end)) if not is_interval(v)]
        else:
            items = self._actions.list_views("open", limit=25)
        n = len(items)
        shown = items[:8]
        listing = "\n".join(f"- {v.title}" + (f" ({w})" if (w := when_of(v, now)) else "") for v in shown)
        say = (
            f"You've got {n} {'' if f == 'open' else f + ' '}task{'' if n == 1 else 's'}:\n{listing}"
            if n
            else ("Nothing overdue — nice! 🙌" if f == "overdue" else f"No {f} tasks right now 🙌")
        )
        result = "\n".join(self._line(v) for v in items) if n else f"no {f} tasks"
        return ToolResult(True, result, f"📋 {n} {f} task{'' if n == 1 else 's'}", say, facts=[v.title for v in shown])

    def complete(self, a: PickTask, ctx: TurnContext) -> ToolResult:
        t = self._resolve(a)
        if t is None:
            return self._not_found(a)
        after = self._actions.complete(t.id)
        nxt = due_of(after) if after is not None and after.status == "active" and isinstance(after.schedule, RepeatSchedule) else None
        now = self._clock.now()
        return ToolResult(
            True,
            f'completed "{t.title}"' + (f"; the next one is due {describe_when(nxt, now)}" if nxt else ""),
            f"✅ {t.title}",
            f"Nice work finishing “{t.title}”! 🎉" + (f" Next one is {describe_when(nxt, now)}." if nxt else ""),
            facts=[t.title],
        )

    def update(self, a: UpdateTask, ctx: TurnContext) -> ToolResult:
        t = self._resolve(a)
        if t is None:
            return self._not_found(a)
        now = self._clock.now()
        due = resolve_when(a.when, now).date if a.when else None
        if a.when and due is None:
            return ToolResult(False, f"couldn't read the time {a.when!r}; ask the user when exactly", "Couldn't read the time")
        u = self._actions.update(
            t.id,
            ActionInput(
                type=t.type,
                title=a.new_title or t.title,
                schedule=self._move_due(t, due) if due else t.schedule,
                notes=t.notes,
                tags=t.tags,
                priority=a.priority or t.priority,
                emoji=t.emoji,
                alert_style=t.alert_style,
            ),
        )
        nd = due_of(u)
        tail = f" — now due {describe_when(nd, now)}" if nd and due else ""
        facts = [u.title] + ([clock_of(nd, now)] if nd and due else [])
        return ToolResult(True, f"updated {self._line(u)}", f"✏️ {u.title}", f"Updated “{u.title}”{tail} ✏️", facts=facts)

    def snooze(self, a: SnoozeTask, ctx: TurnContext) -> ToolResult:
        t = self._resolve(a)
        if t is None:
            return self._not_found(a)
        until = self._clock.now() + timedelta(minutes=a.minutes)
        if self._actions.snooze(t.id, until) is None:
            return ToolResult(False, "the task disappeared while snoozing", "Task not found")
        return ToolResult(True, f"snoozed until {_fmt(until)}", f"😴 {t.title} +{a.minutes}m", f"Snoozed “{t.title}” for {a.minutes} minutes 😴", facts=[t.title])

    def delete(self, a: PickTask, ctx: TurnContext) -> ToolResult:
        t = self._resolve(a)
        if t is None:
            return self._not_found(a)
        # deleting always asks first, whatever the approval mode
        return draft_result(self._dialog.start_delete(t.id, t.title), [t.title])
