"""Grammar mode through the real model — ported from tests/live/grammar.live.ts."""

from __future__ import annotations

from collections.abc import Callable

from tests.live.conftest import LiveChat

SENTENCES = [
    "hi i want leave yoda sir",
    "i am going to home now",
    "he don't know about meeting",
    "yesterday i go to market and buyed vegetables",
    "can you please send me the report until evening",
    "me and my friend is coming tomorrow",
    "she have two brother",
    "i didnt understood what you said",
    "please do the needful and revert back",
    "we was waiting for you since one hour",
]


def test_grammar_mode_corrects_real_sentences_without_answering_them(chat: LiveChat, say: Callable[..., None]) -> None:
    changed = 0
    for s in SENTENCES:
        r = chat.send(s, mode="grammar")
        say(f"{s!r} -> {r.text!r}")
        assert r.tools == []
        if r.correction and r.correction["corrected"] != s:
            changed += 1
    # the small default model is weak at this; most sentences should still come back changed
    assert changed >= 7, f"only {changed} of {len(SENTENCES)} sentences came back changed"


def test_the_inline_trigger_works_without_the_toggle(chat: LiveChat, say: Callable[..., None]) -> None:
    r = chat.send("correct grammar: hi i want leave yoda sir")
    say(f"INLINE -> {r.text}")
    assert r.correction is not None
    assert r.correction["original"] == "hi i want leave yoda sir"
