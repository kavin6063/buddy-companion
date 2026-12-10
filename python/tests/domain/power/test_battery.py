"""Port of tests/backend/power/battery.test.ts (PRD §6.11)."""

from __future__ import annotations

from collections.abc import Sequence

from buddy.domain.power import (
    BatteryCharged,
    BatteryPlugged,
    BatteryShow,
    PowerReading,
    battery_step,
    fresh_battery,
    parse_charged_at,
    parse_levels,
    parse_pmset,
    poll_interval,
    warning_text,
)

LEVELS = [20, 10, 5]


def dis(percent: int) -> PowerReading:
    return PowerReading(has_battery=True, percent=percent, charging=False, discharging=True)


def ac(percent: int) -> PowerReading:
    return PowerReading(has_battery=True, percent=percent, charging=True, discharging=False)


def run(readings: Sequence[PowerReading], levels: Sequence[int] = LEVELS, charged_at: int | None = None) -> list[str]:
    """Feeds readings in order and returns the actions that weren't "none"."""
    s = fresh_battery()
    out: list[str] = []
    for r in readings:
        step = battery_step(s, r, levels, charged_at)
        s = step.state
        a = step.action
        if isinstance(a, BatteryShow):
            out.append(f"show {a.level}")
        elif isinstance(a, BatteryCharged):
            out.append(f"charged {a.percent}")
        elif isinstance(a, BatteryPlugged):
            out.append("plugged (sign)" if a.had_sign else "plugged")
        elif a.type != "none":
            out.append(a.type)
    return out


# ---- pmset parsing ----


def test_reads_a_discharging_laptop() -> None:
    out = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=123)\t54%; discharging; 3:21 remaining present: true\n"
    assert parse_pmset(out) == PowerReading(has_battery=True, percent=54, charging=False, discharging=True)


def test_counts_ac_attached_but_not_charging_as_charging() -> None:
    out = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=23068771)\t80%; AC attached; not charging present: true\n"
    r = parse_pmset(out)
    assert r is not None
    assert (r.has_battery, r.percent, r.charging) == (True, 80, True)


def test_reports_no_battery_on_a_desktop_and_nothing_for_empty_output() -> None:
    r = parse_pmset("Now drawing from 'AC Power'\n")
    assert r is not None
    assert r.has_battery is False
    assert parse_pmset("") is None


# ---- warning levels ----


def test_50_21_20_19_10_5_warns_exactly_at_20_10_and_5() -> None:
    assert run([dis(p) for p in [50, 21, 20, 19, 10, 5]]) == ["show 20", "show 10", "show 5"]


def test_30_to_7_shows_one_warning_at_the_10_level() -> None:
    assert run([dis(30), dis(7)]) == ["show 10"]


def test_plugging_in_while_the_sign_is_up_drops_the_sign_and_celebrates() -> None:
    assert run([dis(19), ac(19)]) == ["show 20", "plugged (sign)"]


def test_charging_resets_the_cycle_so_unplugging_at_19_warns_again() -> None:
    assert run([dis(19), ac(19), dis(19)]) == ["show 20", "plugged (sign)", "show 20"]


def test_celebrates_every_time_the_charger_is_connected_at_any_level() -> None:
    assert run([dis(80), ac(80), ac(81), dis(81), ac(81)]) == ["plugged", "plugged"]


def test_launching_while_already_plugged_in_is_not_a_plug_in() -> None:
    assert run([ac(50), ac(51)]) == []


def test_custom_levels_above_25_fire_and_reset_5_points_above_the_highest() -> None:
    shows = [x for x in run([dis(p) for p in [60, 40, 30, 44, 38, 46, 40]], [40, 15]) if x.startswith("show")]
    assert shows == ["show 40", "show 40"]


def test_recovering_to_22_without_charging_does_not_rearm_a_level() -> None:
    assert run([dis(19), dis(22), dis(19)]) == ["show 20"]
    assert run([dis(19), dis(26), dis(19)]) == ["show 20", "show 20"]


def test_stops_after_three_readings_without_a_battery() -> None:
    none = PowerReading(has_battery=False, percent=100, charging=True, discharging=False)
    assert run([none, none, none, none]) == ["stop"]


# ---- settings and pacing ----


def test_validates_thresholds() -> None:
    assert parse_levels("5, 20,10,10") == [20, 10, 5]
    assert parse_levels("0,96,abc") == [20, 10, 5]
    assert parse_levels("80, 40") == [80, 40]


def test_polls_every_10s_on_battery_slower_when_charging_every_2s_while_the_sign_is_up() -> None:
    assert poll_interval(dis(54), False) == 10_000
    assert poll_interval(ac(54), False) == 60_000
    assert poll_interval(ac(95), False) == 300_000
    assert poll_interval(dis(15), True) == 2_000


def test_words_each_level() -> None:
    assert warning_text(20, 20, LEVELS) == "Battery's at 20%. Plug me in?"
    assert warning_text(10, 9, LEVELS) == "9% left! Please plug me in."
    assert "Critical" in warning_text(5, 5, LEVELS)


def test_levels_read_like_js_numbers_so_5_point_0_is_a_whole_5() -> None:
    assert parse_levels("5.0, 30") == [30, 5]
    assert parse_levels(None) == [20, 10, 5]
    assert parse_levels("12.5") == [20, 10, 5]


# ---- charged to the target (a soft "you can unplug me") ----


def test_charging_past_the_target_says_so_once() -> None:
    assert run([dis(70), ac(70), ac(78), ac(79), ac(80), ac(81), ac(85)], charged_at=80) == ["plugged", "charged 80"]


def test_a_reading_that_jumps_past_the_target_still_counts() -> None:
    assert run([dis(70), ac(70), ac(77), ac(83)], charged_at=80) == ["plugged", "charged 83"]


def test_plugging_in_above_the_target_never_says_it() -> None:
    assert run([dis(85), ac(85), ac(90)], charged_at=80) == ["plugged"]


def test_launching_while_charging_above_the_target_says_nothing() -> None:
    assert run([ac(85), ac(86)], charged_at=80) == []


def test_each_charge_can_say_it_again() -> None:
    assert run([dis(70), ac(70), ac(80), dis(82), dis(70), ac(70), ac(80)], charged_at=80) == ["plugged", "charged 80", "plugged", "charged 80"]


def test_off_never_says_it() -> None:
    assert run([dis(70), ac(70), ac(80), ac(100)], charged_at=None) == ["plugged"]


def test_reads_the_charged_target() -> None:
    assert parse_charged_at("80") == 80
    assert parse_charged_at(" 100 ") == 100
    assert parse_charged_at("") is None
    assert parse_charged_at(None) is None
    assert [parse_charged_at(v) for v in ("49", "101", "80.5", "abc")] == [None, None, None, None]
