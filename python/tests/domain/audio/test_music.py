"""Port of tests/backend/audio/music.test.ts (PRD Tier 2 §3.6-3.7)."""

from __future__ import annotations

from buddy.domain.audio import (
    MUSIC,
    OFFER_EVERY_MS,
    PlayerRead,
    askable,
    fresh_music,
    fresh_speech,
    is_music_app,
    is_player_read,
    may_speak,
    music_poll_ms,
    music_step,
    set_manual,
    should_offer_detection,
)

H = 3_600_000


# ---- music detection ----


def test_playing_playing_paused_paused_notes_start_on_read_1_and_stop_on_read_4() -> None:
    s = fresh_music()
    seen: list[bool] = []
    reads: list[PlayerRead] = ["playing", "playing", "paused", "paused"]
    for r in reads:
        s = music_step(s, {"Spotify": r}, 0)
        seen.append(s.playing)
    assert seen == [True, True, True, False]


def test_a_denied_app_is_remembered_and_never_asked_again() -> None:
    s = music_step(fresh_music(), {"Spotify": "denied", "Music": "paused"}, 0)
    assert s.denied == ("Spotify",)
    assert askable(s, True) == ["Music"]
    assert askable(s, False) == []


def test_stopped_counts_as_not_playing() -> None:
    assert music_step(fresh_music(), {"Spotify": "stopped"}, 0).playing is False


def test_manual_mode_turns_off_by_itself_after_3_hours() -> None:
    s = set_manual(fresh_music(), True, 0)
    assert s.playing is True
    s = music_step(s, {}, MUSIC.manual_max_ms - 1)
    assert s.playing is True
    s = music_step(s, {}, MUSIC.manual_max_ms)
    assert (s.playing, s.source) == (False, None)


def test_polls_every_5s_while_an_app_runs_15s_otherwise() -> None:
    assert music_poll_ms(music_step(fresh_music(), {"Music": "paused"}, 0)) == 5000
    assert music_poll_ms(music_step(fresh_music(), {"Music": "off"}, 0)) == 15_000


# ---- rare speech lines ----


def test_headphones_on_fires_at_most_once_in_any_60_minute_window_across_20_reconnects() -> None:
    mem = fresh_speech()
    said = 0
    for i in range(20):
        r = may_speak("headphones", mem, i * 3 * 60_000, lambda: 0.1)
        mem = r.mem
        if r.ok:
            said += 1
    assert said == 1
    assert may_speak("headphones", mem, H + 1, lambda: 0.1).ok is True


def test_respects_the_chance_and_the_2_hour_music_window() -> None:
    no = may_speak("music", fresh_speech(), 0, lambda: 0.9)
    assert no.ok is False
    assert may_speak("music", no.mem, H, lambda: 0.1).ok is False
    assert may_speak("music", no.mem, 2 * H, lambda: 0.1).ok is True


# ---- offering music detection ----

NOW = 10 * OFFER_EVERY_MS


def test_offers_when_detection_is_off_and_spotify_or_music_is_open() -> None:
    assert should_offer_detection(enabled=False, app_running=True, offered_at=None, now=NOW) is True


def test_never_when_already_on_when_no_music_app_is_open_or_within_a_week_of_the_last_offer() -> None:
    assert should_offer_detection(enabled=True, app_running=True, offered_at=None, now=NOW) is False
    assert should_offer_detection(enabled=False, app_running=False, offered_at=None, now=NOW) is False
    assert should_offer_detection(enabled=False, app_running=True, offered_at=NOW - OFFER_EVERY_MS + 1, now=NOW) is False
    assert should_offer_detection(enabled=False, app_running=True, offered_at=NOW - OFFER_EVERY_MS, now=NOW) is True


def test_stored_strings_narrow_to_apps_and_reads_and_denied_lists_load() -> None:
    assert [a for a in ["Spotify", "Winamp", "Music"] if is_music_app(a)] == ["Spotify", "Music"]
    assert is_player_read("denied") and not is_player_read("loud")
    assert fresh_music().with_denied(("Music",)).denied == ("Music",)
