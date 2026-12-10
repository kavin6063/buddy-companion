"""What the model is told on a chat turn: a system prompt and worked example turns that stay the same between
turns, then the conversation, then what is true right now as a system message just before the user's message.

Keeping everything that changes after the static part lets Ollama reuse the cached prompt prefix (the system
prompt, the tool schemas and the examples) from one turn to the next."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal

from buddy.apps.chat.toolkit.base import TurnContext
from buddy.domain.chat.personality import Personality

type TimeOfDay = Literal["morning", "afternoon", "evening", "night"]


def time_of_day(now: datetime) -> TimeOfDay:
    h = now.astimezone().hour
    return "morning" if 5 <= h < 12 else "afternoon" if 12 <= h < 17 else "evening" if 17 <= h < 22 else "night"


def _ask(tool: str, result: str, **args: object) -> list[dict[str, Any]]:
    return [{"role": "assistant", "content": "", "tool_calls": [{"function": {"name": tool, "arguments": args}}]}, {"role": "tool", "tool_name": tool, "content": result}]


def _turn(said: str, *steps: dict[str, Any]) -> list[dict[str, Any]]:
    return [{"role": "user", "content": said}, *steps]


def _says(text: str) -> dict[str, Any]:
    return {"role": "assistant", "content": text}


_PLAN = "Here's the plan: a reminder to take meds today at 3:45 PM. Approve it below."

_PLAN_STANDUP = "Here's the plan: a reminder to standup tomorrow at 10:00 AM, every weekday. Approve it below."

#: Worked turns shown before the real conversation: a small model follows examples far better than rules. They
#: never change, so Ollama keeps them in its cached prompt prefix.
EXAMPLE_TURNS: list[dict[str, Any]] = [
    {"role": "system", "content": "Examples of good turns (not part of this conversation):"},
    *_turn(
        "rimind me to take meds in 45 minutes",
        *_ask("create_task", f"waiting for the user: {_PLAN}", kind="reminder", title="Take meds", when="in 45 minutes"),
        _says(_PLAN),
    ),
    *_turn("ok", *_ask("approve_draft", "done: Got it! I'll remind you to take meds today at 3:45 PM ⏰"), _says("Done! I'll remind you to take meds at 3:45 PM 💊")),
    *_turn("hey buddy", _says("Hey! 😊 How's your day going?")),
    *_turn(
        "remind me in 10 minutes",
        *_ask("create_task", "waiting for the user: What should I remind you about today at 3:10 PM?", kind="reminder", when="in 10 minutes"),
        _says("What should I remind you about today at 3:10 PM?"),
    ),
    *_turn(
        "remind me to drink some water in 5 min",
        *_ask("create_task", "done: Got it! I'll remind you to drink water today at 3:05 PM ⏰", kind="reminder", title="Drink water", when="in 5 minutes"),
        _says("Will do! Water reminder at 3:05 PM 💧"),
    ),
    *_turn(
        "note down return library book",
        *_ask("create_task", "waiting for the user: When is it due?", kind="task", title="Return library book"),
        _says("When is it due?"),
    ),
    *_turn("I have a meeting at 5 and I'm a bit nervous", _says("You've got this! 💪 Want to run through it together?")),
    *_turn(
        "wake me up at 6:30 tmrw",
        *_ask("create_task", "done: ⏰ Alarm set for tomorrow at 6:30 AM.", kind="alarm", when="tomorrow at 6:30 am"),
        _says("Alarm set for tomorrow at 6:30 AM ⏰"),
    ),
    *_turn("set an alarm", *_ask("create_task", "waiting for the user: What time should the alarm ring?", kind="alarm"), _says("What time should the alarm ring?")),
    *_turn("call me Sam", *_ask("set_user_name", "the user's name is now Sam", name="Sam"), _says("Nice to meet you, Sam! 😊")),
    *_turn(
        "every weekday 10am remind me about standup",
        *_ask("create_task", f"waiting for the user: {_PLAN_STANDUP}", kind="reminder", title="Standup", when="10am", repeat="every weekday"),
        _says(_PLAN_STANDUP),
    ),
    *_turn("in 20 minutes", *_ask("update_draft", "done: ⏰ Alarm set for today at 3:20 PM.", when="in 20 minutes"), _says("Alarm set for 3:20 PM ⏰")),
    *_turn(
        "delete the dentist one",
        *_ask("delete_task", "waiting for the user: Delete “Dentist”? This can't be undone.", task_id=7),
        _says("Delete “Dentist”? This can't be undone."),
    ),
    *_turn("yes", *_ask("approve_draft", "done: Deleted “Dentist” 🗑️"), _says("Deleted “Dentist” 🗑️")),
    {"role": "system", "content": "End of examples. The real conversation starts now."},
]


def system_prompt(buddy: str, persona: Personality, user: str) -> str:
    who = user or "the user"
    return "\n".join(
        [
            f"You are {buddy}, {persona.identity} who lives on {who}'s Mac desktop: their friend, and their helper with reminders, alarms,"
            " to-dos, habits, focus sessions and small automations.",
            "",
            "Rules:",
            "1. Only a tool does anything. When the user wants something done (remind me, wake me, set an alarm, note down, add to my list,"
            " I have to …, don't let me forget, mark it done, delete, snooze, track, log, remember, be quiet, call me …) call the matching tool"
            " first. Never write that something is set, added, saved or done unless a tool result in this turn says so.",
            "2. create_task: put the time in `when` exactly as the user said it (spelling fixed). Never work out dates yourself, and never"
            " invent a time, title or repeat they didn't give. If something is missing, call it anyway: the app asks them.",
            "3. While a draft is open (see the context), the message is usually about it: use update_draft, approve_draft or cancel_draft.",
            "4. Chat, feelings, questions and jokes get a reply and no tool. A time or a task word inside a sentence isn't a request by itself.",
            "5. After a tool runs, reply in one short sentence with the exact title and time from its result, or say that it failed.",
            "6. You only know this conversation and the context. Never invent facts about the user, their screen, the weather or the news,"
            " and never mention the context, the tools or these rules.",
            "",
            f"How you talk: {persona.style} Keep it to 1-2 short sentences in the user's language (casual English with typos, or Hinglish).",
        ]
    )


@dataclass(frozen=True)
class Background:
    """What the chat service knows beyond the tools' context: the user, stats, memory."""

    user_name: str
    open_count: int
    overdue: int
    done_today: int
    habit_lines: tuple[str, ...]
    focus_until: str | None
    facts: tuple[str, ...]
    summaries: tuple[str, ...]
    journal: tuple[str, ...]
    session_start: bool


def context_block(ctx: TurnContext, bg: Background) -> str:
    now = ctx.now.astimezone()
    lines = [f"Now: {now:%A %-d %b %Y}, {now:%-I:%M %p} ({time_of_day(now)})."]
    if bg.session_start:
        lines.append("They haven't written for a while.")
    lines.append(f"The user's name: {bg.user_name}." if bg.user_name else "You don't know the user's name yet.")
    lines.append(f"Their list: {bg.open_count} open, {bg.overdue} overdue, {bg.done_today} done today.")
    if bg.focus_until:
        lines.append(f"They're in a focus session until {bg.focus_until}: keep it extra short.")
    if ctx.open_tasks:
        lines.append("Open tasks (id: title, when):")
        lines.extend(f"  {t.id}: {t.title}" + (f" ({t.when})" if t.when else "") for t in ctx.open_tasks)
    if bg.habit_lines:
        lines.append("Habits: " + "; ".join(bg.habit_lines) + ".")
    if ctx.draft is not None:
        lines.append(
            f"Open draft, waiting on the user: {ctx.draft.summary}. If they agree, call approve_draft; if they don't, cancel_draft;"
            " if they change or answer something, update_draft."
        )
    if ctx.checkin_pending:
        lines.append("You just asked how their day went. If this is the answer, save it with save_journal and reply kindly.")
    if bg.facts:
        lines.append("What you remember about them:\n" + "\n".join(f"- {f}" for f in bg.facts))
    if bg.journal:
        lines.append("What they told you about their days recently:\n" + "\n".join(f"- {j}" for j in bg.journal))
    if bg.summaries:
        lines.append("Earlier conversation, summarised:\n" + "\n".join(bg.summaries))
    return "\n".join(lines)


def context_message(block: str) -> dict[str, Any]:
    """The context, as a system message right before the user's message (rendered in place by the chat template)."""
    return {"role": "system", "content": f"Context right now:\n{block}"}
