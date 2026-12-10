"""Ported from tests/backend/actions/{lifecycle,missed}.test.ts."""

from __future__ import annotations

from datetime import timedelta

from buddy.clock import local, to_iso
from buddy.domain.actions.entities import Occurrence, OccurrenceState, Schedule
from buddy.domain.actions.input_ import parse_rule, schedule_at, schedule_every
from buddy.domain.actions.lifecycle import Alarm, OccContext, OccEvent, transition
from buddy.domain.actions.missed import missed_decision, missed_rule

NOW = local(2026, 10, 24, 10)
ONCE: Schedule = schedule_at(NOW, None, 0)
DAILY: Schedule = schedule_at(NOW, parse_rule("FREQ=DAILY"), 0)
HOURLY: Schedule = schedule_every(60, None)


def occ(state: OccurrenceState, rings: int = 0) -> Occurrence:
    return Occurrence(1, 1, to_iso(NOW), to_iso(NOW), state, rings, None, None)


class TestAlarms:
    def test_rings_to_the_limit_then_waits_ignoring_the_last_is_missed(self) -> None:
        o = occ("pending")
        for ring in range(1, Alarm.max_rings):
            t = transition(OccContext("alarm", ONCE), o, OccEvent("fire"), NOW)
            assert t is not None and (t.state, t.rings) == ("ringing", ring)
            o = occ("ringing", ring)
        last = transition(OccContext("alarm", ONCE), o, OccEvent("fire"), NOW)
        assert last is not None and (last.state, last.rings, last.fire_at) == ("firing", Alarm.max_rings, None)
        expired = transition(OccContext("alarm", ONCE), occ("firing", 5), OccEvent("expire"), NOW)
        assert expired is not None and (expired.state, expired.action) == ("missed", "done")
        # a repeating alarm keeps going: the scheduler makes the next one
        repeating = transition(OccContext("alarm", DAILY), occ("firing", 5), OccEvent("expire"), NOW)
        assert repeating is not None and repeating.action is None

    def test_ignored_scene_changes_nothing_snooze_resets_rings(self) -> None:
        assert transition(OccContext("alarm", ONCE), occ("ringing", 2), OccEvent("timeout"), NOW) is None
        t = transition(OccContext("alarm", ONCE), occ("ringing", 2), OccEvent("snooze"), NOW)
        assert t is not None and (t.state, t.rings, t.fire_at) == ("snoozed", 0, to_iso(NOW + timedelta(minutes=5)))


class TestTasks:
    def test_dismissing_keeps_it_to_do_ticking_finishes(self) -> None:
        d = transition(OccContext("task", ONCE), occ("firing"), OccEvent("dismiss"), NOW)
        assert d is not None and d.state == "dismissed"
        done = transition(OccContext("task", ONCE), occ("dismissed"), OccEvent("done"), NOW)
        assert done is not None and (done.state, done.action, done.resolved) == ("done", "done", True)

    def test_completing_a_repeat_leaves_the_series_running(self) -> None:
        t = transition(OccContext("task", DAILY), occ("pending"), OccEvent("done"), NOW)
        assert t is not None and t.state == "done" and t.action is None

    def test_snoozed_can_complete_and_done_is_final(self) -> None:
        t = transition(OccContext("task", ONCE), occ("snoozed"), OccEvent("done"), NOW)
        assert t is not None and t.state == "done"
        assert transition(OccContext("task", ONCE), occ("done"), OccEvent("snooze"), NOW) is None


class TestRemindersAndIntervals:
    def test_ignored_reminder_asks_again_dismissed_one_off_is_over(self) -> None:
        t = transition(OccContext("reminder", ONCE), occ("firing"), OccEvent("timeout"), NOW)
        assert t is not None and t.state == "snoozed"
        d = transition(OccContext("reminder", ONCE), occ("firing"), OccEvent("dismiss"), NOW)
        assert d is not None and (d.state, d.action) == ("dismissed", "done")

    def test_unanswered_interval_is_skipped_so_the_next_gets_scheduled(self) -> None:
        t = transition(OccContext("reminder", HOURLY), occ("firing"), OccEvent("expire"), NOW)
        assert t is not None and (t.state, t.resolved) == ("skipped", True)
        p = transition(OccContext("reminder", HOURLY), occ("firing"), OccEvent("pause"), NOW)
        assert p is not None and (p.state, p.action) == ("skipped", "paused")

    def test_snooze_uses_the_schedules_own_delay(self) -> None:
        s = schedule_every(60, None, snooze_min=3)
        t = transition(OccContext("reminder", s), occ("firing"), OccEvent("snooze"), NOW)
        assert t is not None and t.fire_at == to_iso(NOW + timedelta(minutes=3))


class TestMissedEvents:
    @staticmethod
    def late(minutes: int):
        return NOW - timedelta(minutes=minutes)

    def test_tick_jitter_is_never_missed(self) -> None:
        assert missed_decision(missed_rule("alarm", ONCE), self.late(1), NOW) == "fire"

    def test_alarms_ring_within_ten_minutes_then_are_reported(self) -> None:
        assert missed_decision(missed_rule("alarm", ONCE), self.late(8), NOW) == "fire"
        assert missed_decision(missed_rule("alarm", ONCE), self.late(120), NOW) == "missed"

    def test_reminder_window_task_always_interval_skips(self) -> None:
        assert missed_decision(missed_rule("reminder", ONCE), self.late(25), NOW) == "fire"
        assert missed_decision(missed_rule("reminder", ONCE), self.late(45), NOW) == "missed"
        assert missed_decision(missed_rule("task", ONCE), self.late(600), NOW) == "fire"
        assert missed_decision(missed_rule("reminder", HOURLY), self.late(30), NOW) == "skip"

    def test_an_explicit_policy_wins(self) -> None:
        from dataclasses import replace

        assert missed_decision(missed_rule("task", replace(ONCE, missed_policy="skip")), self.late(30), NOW) == "skip"
