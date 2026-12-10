"""Recipes, pure: conditions with JavaScript comparison rules, {{placeholders}}, validation,
trigger matching, one run with retries and the loop guard (ports the recipe-engine cases
of tests/backend/db/db.test.ts)."""

from __future__ import annotations

from typing import Any

import pytest

from buddy.domain.automation.actions import RecipeAction, describe_action, template
from buddy.domain.automation.conditions import Condition, eval_condition, get_path, js_number
from buddy.domain.automation.recipe import RATE_MAX, RATE_WINDOW_MS, RateLimiter, RecipeInvalid, execute_recipe, matches_trigger, parse_recipe_def

PAYLOAD: dict[str, Any] = {"task": {"title": "Q3 Report", "priority": 3, "tags": "work"}, "streak": 5}


class FakeFx:
    def __init__(self, fail: int = 0) -> None:
        self.calls: list[str] = []
        self.fail = fail

    def create_task(self, title: str, due_in_minutes: float | None) -> None:
        self.calls.append(f"task:{title}:{due_in_minutes}")

    def notify(self, title: str, body: str) -> None:
        if self.fail:
            self.fail -= 1
            raise RuntimeError("notification center is busy")
        self.calls.append(f"notify:{title}:{body}")

    def open_url(self, url: str) -> None:
        self.calls.append(f"open:{url}")

    def say(self, text: str) -> None:
        self.calls.append(f"say:{text}")


def recipe(**over: Any) -> dict[str, Any]:
    return {
        "trigger": {"type": "task.completed"},
        "conditions": [{"field": "task.title", "op": "contains", "value": "report"}],
        "actions": [{"type": "buddy_say", "params": {"text": "yay {{task.title}}"}}],
    } | over


class TestConditions:
    def test_reads_dot_paths_and_stops_at_non_objects(self) -> None:
        assert get_path(PAYLOAD, "task.title") == "Q3 Report"
        assert get_path(PAYLOAD, "task.title.length") is None
        assert get_path(PAYLOAD, "nope.deeper") is None

    @pytest.mark.parametrize(
        ("field", "op", "value", "expected"),
        [
            ("task.title", "contains", "REPORT", True),
            ("task.title", "eq", "q3 report", True),
            ("task.priority", "eq", "3", True),  # loose on purpose: "3" equals 3
            ("task.priority", "neq", 3, False),
            ("task.priority", "gt", "2", True),
            ("task.priority", "lte", 2, False),
            ("streak", "gte", 5, True),
            ("missing", "eq", "", False),  # undefined == "" is false in JS
            ("missing", "lt", 1, False),  # Number(undefined) is NaN, so no comparison holds
            ("missing", "neq", "x", True),
            ("missing", "contains", "", True),
        ],
    )
    def test_compares_like_the_old_engine(self, field: str, op: Any, value: Any, expected: bool) -> None:
        assert eval_condition(Condition(field=field, op=op, value=value), PAYLOAD) is expected

    def test_numbers_follow_javascript(self) -> None:
        assert js_number("") == 0 and js_number(" 4 ") == 4 and js_number(True) == 1
        assert js_number("abc") != js_number("abc")  # NaN
        assert js_number(None) == 0  # a JSON null, unlike a missing field


class TestActions:
    def test_fills_placeholders_and_blanks_missing_ones(self) -> None:
        assert template("Review {{ task.title }} ({{task.nope}})", PAYLOAD) == "Review Q3 Report ()"
        assert template(5, PAYLOAD) == "5"

    def test_describes_each_action(self) -> None:
        a = RecipeAction(type="create_task", params={"title": "Review {{task.title}}"})
        assert describe_action(a, PAYLOAD) == 'create task "Review Q3 Report"'


class TestValidation:
    def test_accepts_a_good_recipe_and_round_trips_it(self) -> None:
        d = parse_recipe_def(recipe())
        assert parse_recipe_def(d.to_json()) == d

    def test_lists_every_problem(self) -> None:
        with pytest.raises(RecipeInvalid) as e:
            parse_recipe_def({"trigger": {"type": "lunch"}, "conditions": [{"field": "", "op": "eq", "value": 1}], "actions": []})
        msg = str(e.value)
        assert "trigger.type" in msg and "conditions.0.field" in msg and "Add at least one action" in msg

    def test_rejects_booleans_and_unknown_actions(self) -> None:
        with pytest.raises(RecipeInvalid):
            parse_recipe_def(recipe(actions=[{"type": "buddy_say", "params": {"text": True}}]))
        with pytest.raises(RecipeInvalid):
            parse_recipe_def(recipe(actions=[{"type": "format_disk", "params": {}}]))
        with pytest.raises(RecipeInvalid):
            parse_recipe_def("not a recipe")


class TestRuns:
    def test_daily_triggers_match_on_their_time(self) -> None:
        d = parse_recipe_def(recipe(trigger={"type": "time.daily", "params": {"time": "09:00"}}))
        assert matches_trigger(d, "time.daily", {"time": "09:00"})
        assert not matches_trigger(d, "time.daily", {"time": "09:01"})
        assert not matches_trigger(d, "task.completed", {})

    def test_runs_when_conditions_hold(self) -> None:
        fx = FakeFx()
        d = parse_recipe_def(recipe())
        assert execute_recipe(d, {"task": {"title": "other"}}, fx).state == "skipped"
        r = execute_recipe(d, PAYLOAD, fx)
        assert r.state == "success" and fx.calls == ["say:yay Q3 Report"]

    def test_dry_runs_without_side_effects_and_refuses_non_http_urls(self) -> None:
        fx = FakeFx()
        d = parse_recipe_def(recipe(conditions=[], actions=[{"type": "open_url", "params": {"url": "file:///etc/passwd"}}]))
        assert execute_recipe(d, {}, fx, dry_run=True).steps == ("would open file:///etc/passwd",)
        r = execute_recipe(d, {}, fx)
        assert r.state == "error" and "non-http" in (r.error or "") and fx.calls == []

    def test_retries_a_failed_action_once(self) -> None:
        d = parse_recipe_def(recipe(conditions=[], actions=[{"type": "notify", "params": {"title": "", "body": "hi"}}]))
        fx = FakeFx(fail=1)
        assert execute_recipe(d, {}, fx).state == "success" and fx.calls == ["notify:Buddy:hi"]
        assert execute_recipe(d, {}, FakeFx(fail=2)).state == "error"

    def test_tasks_get_a_due_time_only_when_minutes_are_positive(self) -> None:
        fx = FakeFx()
        d = parse_recipe_def(
            recipe(conditions=[], actions=[{"type": "create_task", "params": {"title": "a", "due_in_minutes": "30"}}, {"type": "create_task", "params": {"title": "b"}}])
        )
        execute_recipe(d, {}, fx)
        assert fx.calls == ["task:a:30.0", "task:b:None"]

    def test_the_loop_guard_allows_a_burst_then_waits_for_the_window(self) -> None:
        now = [0.0]
        limiter = RateLimiter(lambda: now[0])
        assert all(limiter.allow(1) for _ in range(RATE_MAX))
        assert not limiter.allow(1) and limiter.allow(2)
        now[0] += RATE_WINDOW_MS
        assert limiter.allow(1)
