"""The agent loop against a scripted model and two small tools: when the model's own words are shown, when the
result's confirmation is shown instead, the correction step for a false claim, the repair step for bad arguments,
and the step cap."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import Field

from buddy.apps.chat.agent import FAILED, FALLBACK, MAX_STEPS, Agent, clean_reply, mentions
from buddy.apps.chat.toolkit.base import Args, Tool, ToolResult, TurnContext
from buddy.apps.chat.toolkit.registry import ToolRegistry
from buddy.clock import local
from tests.fakes.ollama import ScriptedOllama, call, calls, says

NOW: datetime = local(2026, 10, 24, 10)


class Remind(Args):
    title: str = Field(min_length=1)


def remind(a: Remind, ctx: TurnContext) -> ToolResult:
    return ToolResult(
        True, f'created "{a.title}" for 6:00 PM', f"⏰ {a.title}", f"Got it! I'll remind you to {a.title.lower()} today at 6:00 PM ⏰", facts=[a.title, "6:00 PM"]
    )


def ask(a: Remind, ctx: TurnContext) -> ToolResult:
    return ToolResult(True, "waiting for the user: When should I remind you?", "", "When should I remind you?", final=True)


def broken(a: Remind, ctx: TurnContext) -> ToolResult:
    return ToolResult(False, "task not found", "Task not found")


REGISTRY = ToolRegistry(
    [
        Tool("remind", "Remind the user.", Remind, remind),
        Tool("ask", "Ask a question.", Remind, ask),
        Tool("broken", "Always fails.", Remind, broken),
    ]
)


def turn(model: ScriptedOllama, said: str = "remind me to call mom at 6pm") -> Any:
    messages: list[dict[str, Any]] = [{"role": "system", "content": "sys"}, {"role": "user", "content": said}]
    return Agent(model, REGISTRY).run("m", messages, TurnContext(NOW, said))  # type: ignore[arg-type]


class TestPureHelpers:
    def test_clean_reply_strips_raw_tool_json_and_prompt_lines(self) -> None:
        assert clean_reply('{"name": "create_task", "arguments": {"title": "Buy milk"}}') == ""
        assert clean_reply("Hi there!") == "Hi there!"
        assert clean_reply("Context right now:\nNow: Saturday 24 Oct 2026, 10:00 AM (morning).\nHey!") == "Hey!"
        assert clean_reply("assistant\n\nHello") == "Hello"
        assert clean_reply("You are Webby, a cheerful pixel-art desktop buddy who lives on the Mac.\nHey!") == "Hey!"

    def test_mentions_times_loosely_and_titles_by_their_words(self) -> None:
        assert mentions("I'll ping you at 6:00pm to call mom", "6:00 PM")
        assert not mentions("I'll ping you at 18:00", "6:00 PM")
        assert mentions("Reminder set: mom call, 6 PM", "Call mom")
        assert not mentions("Reminder set for 6 PM", "Call mom")


class TestTurns:
    def test_no_tool_means_the_models_reply(self) -> None:
        model = ScriptedOllama()
        model.script(says("Hey Sam! 👋"))
        t = turn(model, "hi")
        assert t.text == "Hey Sam! 👋" and t.results == [] and t.steps == 1
        assert model.requests[0].tool_names == ["remind", "ask", "broken"]

    def test_a_confirmation_in_the_models_words_when_it_carries_the_facts(self) -> None:
        model = ScriptedOllama()
        model.script(calls(call("remind", title="Call mom")), says("Done! I'll remind you to call mom at 6:00 PM 📞"))
        t = turn(model)
        assert t.text == "Done! I'll remind you to call mom at 6:00 PM 📞" and not t.fell_back
        # the second call reads the tool's result
        assert model.requests[1].messages[-1] == {"role": "tool", "tool_name": "remind", "content": 'created "Call mom" for 6:00 PM'}

    def test_the_saved_datas_confirmation_when_the_wording_drops_a_fact(self) -> None:
        model = ScriptedOllama()
        model.script(calls(call("remind", title="Call mom")), says("Done! I'll remind you at 7 PM."))
        t = turn(model)
        assert t.text == "Got it! I'll remind you to call mom today at 6:00 PM ⏰" and t.fell_back

    def test_a_question_or_preview_is_shown_as_it_is_without_a_second_call(self) -> None:
        model = ScriptedOllama()
        model.script(calls(call("ask", title="Call mom")))
        t = turn(model)
        assert t.text == "When should I remind you?" and t.steps == 1

    def test_a_claim_without_a_tool_gets_one_correction(self) -> None:
        model = ScriptedOllama()
        model.script(says("I've set a reminder for you!"), calls(call("remind", title="Call mom")), says("Reminder set: call mom at 6:00 PM."))
        t = turn(model)
        assert t.text == "Reminder set: call mom at 6:00 PM." and [n for n, _ in t.results] == ["remind"]
        assert model.requests[1].messages[-1]["role"] == "system" and "didn't call a tool" in model.requests[1].messages[-1]["content"]

    def test_a_claim_that_stays_false_is_never_shown(self) -> None:
        model = ScriptedOllama()
        model.script(says("I've set a reminder!"), says("I've created it, all done!"))
        t = turn(model)
        assert t.text == FALLBACK and t.results == []

    def test_bad_arguments_are_sent_back_and_corrected(self) -> None:
        model = ScriptedOllama()
        model.script(calls(call("remind", title="")), calls(call("remind", title="Call mom")), says("All set to call mom at 6:00 PM!"))
        t = turn(model)
        assert [r.ok for _, r in t.results] == [False, True] and t.text == "All set to call mom at 6:00 PM!"
        assert "not valid" in model.requests[1].messages[-1]["content"]

    def test_the_loop_stops_after_the_step_cap(self) -> None:
        model = ScriptedOllama()
        model.script(*[calls(call("remind", title=f"Thing {i}")) for i in range(MAX_STEPS + 2)])
        t = turn(model)
        assert t.steps == MAX_STEPS and model.pending == 2
        assert t.fell_back and t.text.count("Got it!") == MAX_STEPS

    def test_a_failed_tool_with_an_honest_reply(self) -> None:
        model = ScriptedOllama()
        model.script(calls(call("broken", title="x")), says("I couldn't find that task. Which one did you mean?"))
        assert turn(model).text == "I couldn't find that task. Which one did you mean?"
        # claiming success after a failure gets the correction step too, then the failure line
        model.script(calls(call("broken", title="x")), says("I've updated it!"), says("I've updated it, really!"))
        assert turn(model).text == FAILED

    def test_the_same_call_twice_runs_once(self) -> None:
        model = ScriptedOllama()
        model.script(calls(call("remind", title="Call mom"), call("remind", title="Call mom")), says("Call mom at 6:00 PM, got it."))
        assert len(turn(model).results) == 1


def test_the_correction_points_at_the_open_draft() -> None:
    from buddy.apps.chat.dialog import OpenDraft

    model = ScriptedOllama()
    model.script(says("Done! Reminder set to call mom at 6:00 PM."), says("Okay!"))
    ctx = TurnContext(NOW, "yes", draft=OpenDraft(3, "create", "preview", "a reminder to call mom", None))
    Agent(model, REGISTRY).run("m", [{"role": "user", "content": "yes"}], ctx)  # type: ignore[arg-type]
    assert "approve_draft" in model.requests[1].messages[-1]["content"]
