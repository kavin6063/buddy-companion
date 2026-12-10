"""Port of tests/backend/audio/classify.test.ts (PRD Tier 2 §3.5), fixtures from tests/backend/audio/fixtures.ts."""

from __future__ import annotations

import json

import pytest

from buddy.domain.audio import AudioDevice, Output, classify, fresh_output, is_output, next_audio_interval, output_step, parse_audio_profile

# `system_profiler SPAudioDataType -json` on a MacBook Air (macOS 26), names shortened; compact like JSON.stringify.
PROFILE_SPEAKERS = json.dumps(
    {
        "SPAudioDataType": [
            {
                "_items": [
                    {
                        "_name": "MacBook Air Microphone",
                        "coreaudio_default_audio_input_device": "spaudio_yes",
                        "coreaudio_device_input": 1,
                        "coreaudio_device_transport": "coreaudio_device_type_builtin",
                    },
                    {
                        "_name": "MacBook Air Speakers",
                        "coreaudio_default_audio_output_device": "spaudio_yes",
                        "coreaudio_default_audio_system_device": "spaudio_yes",
                        "coreaudio_device_output": 2,
                        "coreaudio_device_transport": "coreaudio_device_type_builtin",
                    },
                ],
                "_name": "coreaudio_device",
            }
        ]
    },
    separators=(",", ":"),
    ensure_ascii=False,
)

PROFILE_AIRPODS = PROFILE_SPEAKERS.replace('"MacBook Air Speakers","coreaudio_default_audio_output_device":"spaudio_yes"', '"MacBook Air Speakers"', 1).replace(
    '{"_name":"MacBook Air Microphone"',
    '{"_name":"Sam\u2019s AirPods Pro","coreaudio_default_audio_output_device":"spaudio_yes","coreaudio_device_transport":"coreaudio_device_type_bluetooth"},'
    '{"_name":"MacBook Air Microphone"',
    1,
)

NONE: dict[str, Output] = {}


def test_the_airpods_fixture_moved_the_default_output() -> None:
    assert PROFILE_AIRPODS != PROFILE_SPEAKERS
    assert PROFILE_AIRPODS.count("coreaudio_default_audio_output_device") == 1


def test_finds_the_default_output_device_and_its_transport() -> None:
    assert parse_audio_profile(PROFILE_SPEAKERS) == AudioDevice(name="MacBook Air Speakers", transport="coreaudio_device_type_builtin")
    assert parse_audio_profile(PROFILE_AIRPODS) == AudioDevice(name="Sam\u2019s AirPods Pro", transport="coreaudio_device_type_bluetooth")


@pytest.mark.parametrize("text", ["", "{not json", '{"SPAudioDataType": "nope"}', '{"SPAudioDataType": []}'])
def test_treats_empty_malformed_or_unexpected_json_as_no_reading(text: str) -> None:
    assert parse_audio_profile(text) is None


@pytest.mark.parametrize(
    ("name", "transport", "expected"),
    [
        ("MacBook Pro Speakers", "builtin", "speakers"),
        ("Headphones", "builtin", "headphones"),
        ("AirPods Pro", "bluetooth", "headphones"),
        ("Beats Studio Buds", "bluetooth", "headphones"),
        ("LG UltraFine Display Audio", "usb", "speakers"),
        ("JBL Flip 6", "coreaudio_device_type_bluetooth", "headphones"),
        ("USB Audio Device", "usb", "speakers"),
        ("Sony WH-1000XM5", "bluetooth", "headphones"),
    ],
)
def test_classifies_devices_by_name_then_transport(name: str, transport: str, expected: Output) -> None:
    assert classify(AudioDevice(name=name, transport=transport), NONE) == expected


def test_a_user_override_wins() -> None:
    assert classify(AudioDevice(name="JBL Flip 6", transport="bluetooth"), {"JBL Flip 6": "speakers"}) == "speakers"


def test_equips_on_the_first_read_then_needs_two_matching_reads_to_change() -> None:
    r0 = output_step(fresh_output(), "speakers", "Speakers")
    assert (r0.changed, r0.first) == (True, True)
    s = r0.state
    seq: list[bool] = []
    outs: list[Output] = ["headphones", "speakers", "headphones", "headphones", "headphones"]
    for out in outs:
        r = output_step(s, out, "AirPods")
        s = r.state
        seq.append(r.changed)
    assert seq == [False, False, False, True, False]
    assert s.current == "headphones"


def test_slows_polling_after_a_slow_read_and_recovers() -> None:
    assert next_audio_interval(10_000, 2000) == 20_000
    assert next_audio_interval(20_000, 2000) == 30_000
    assert next_audio_interval(30_000, 100) == 10_000


def test_overrides_from_storage_narrow_to_an_output_and_devices_serialise() -> None:
    assert is_output("speakers") and not is_output("auto")
    assert AudioDevice(name="AirPods", transport="bluetooth").as_dict() == {"name": "AirPods", "transport": "bluetooth"}
