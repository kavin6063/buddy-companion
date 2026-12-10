"""Port of tests/backend/lines/lines.test.ts: the shipped bank, validation and pick_line."""

import json
import random
import re

from buddy.domain.lines.pick import LINES, LINES_PATH, LineVars, RecentLines, pick_line
from buddy.domain.lines.schema import CONTEXTS, Line, parse_lines, validate_lines

RAW = json.loads(LINES_PATH.read_text(encoding="utf-8"))
SMALL_TALK = CONTEXTS[:12]

# Extended_Pictographic ranges (Python's re has no \p{...}); covers every pictograph block the bank could use.
_PICTO = (
    (0x00A9, 0x00A9), (0x00AE, 0x00AE), (0x203C, 0x203C), (0x2049, 0x2049), (0x2122, 0x2122), (0x2139, 0x2139),
    (0x2194, 0x2199), (0x21A9, 0x21AA), (0x231A, 0x231B), (0x2328, 0x2328), (0x2388, 0x2388), (0x23CF, 0x23CF),
    (0x23E9, 0x23F3), (0x23F8, 0x23FA), (0x24C2, 0x24C2), (0x25AA, 0x25AB), (0x25B6, 0x25B6), (0x25C0, 0x25C0),
    (0x25FB, 0x25FE), (0x2600, 0x27BF), (0x2934, 0x2935), (0x2B05, 0x2B07), (0x2B1B, 0x2B1C), (0x2B50, 0x2B50),
    (0x2B55, 0x2B55), (0x3030, 0x3030), (0x303D, 0x303D), (0x3297, 0x3297), (0x3299, 0x3299), (0x1F000, 0x1FAFF),
    (0x1FC00, 0x1FFFD),
)  # fmt: skip


def _emoji_count(s: str) -> int:
    return sum(1 for ch in s if any(lo <= ord(ch) <= hi for lo, hi in _PICTO))


class TestShippedBank:
    def test_passes_validation_unique_ids_known_contexts_short_known_vars_six_per_context(self) -> None:
        assert validate_lines(RAW) == []

    def test_has_at_least_100_small_talk_lines_across_12_contexts(self) -> None:
        st = [line for line in LINES if line.ctx in SMALL_TALK]
        assert len(st) >= 100
        assert len({line.ctx for line in st}) >= 12

    def test_uses_at_most_one_emoji_per_line(self) -> None:
        for line in LINES:
            assert _emoji_count(line.text) <= 1, line.id


class TestValidation:
    def test_reports_duplicates_long_text_and_unknown_variables(self) -> None:
        bad = [
            {"id": "click-001", "ctx": "click", "text": "Hi {user}"},
            {"id": "click-001", "ctx": "click", "text": "x" * 141},
        ]
        errors = "\n".join(validate_lines(bad))
        assert re.search(r"duplicate id click-001", errors)
        assert re.search(r"longer than 140", errors)
        assert re.search(r"unknown variable \{user\}", errors)
        assert re.search(r"context morning has fewer than 6", errors)

    def test_rejects_unknown_contexts(self) -> None:
        assert validate_lines([{"id": "x", "ctx": "nope", "text": "hi"}]) != []

    def test_loading_a_malformed_bank_raises_a_clear_error(self) -> None:
        try:
            parse_lines([{"id": "x", "ctx": "nope", "text": "hi"}])
        except ValueError as e:
            assert "line bank is malformed" in str(e)
        else:
            raise AssertionError("expected ValueError")


class TestPickLine:
    vars = LineVars(name="Sam", buddy="Pix")

    def test_never_repeats_a_line_inside_any_window_of_20_picks_when_the_pool_allows_it(self) -> None:
        seed = 7

        def rng() -> float:
            nonlocal seed
            seed = (seed * 16807) % 2147483647
            return seed / 2147483647

        recent = RecentLines()
        picks = []
        for _ in range(500):
            p = pick_line("click", self.vars, rng, recent)
            picks.append(p.id if p else "")
        pool = len([line for line in LINES if line.ctx == "click"])
        window = min(20, pool)
        for i in range(len(picks) - window + 1):
            assert len(set(picks[i : i + window])) == window

    def test_fills_name_and_buddy(self) -> None:
        bank = [Line(id="a", ctx="click", text="Hi {name}, I'm {buddy}.")]
        p = pick_line("click", self.vars, lambda: 0, RecentLines(), bank)
        assert p is not None and p.text == "Hi Sam, I'm Pix."

    def test_skips_name_lines_when_no_name_is_set_so_nothing_renders_a_blank_or_double_space(self) -> None:
        recent = RecentLines()
        rnd = random.Random(42)
        for _ in range(200):
            p = pick_line("morning", LineVars(name="", buddy="Pix"), rnd.random, recent)
            t = p.text if p else ""
            assert not re.search(r"\{name\}|\s{2}|, !|,\s*\.", t)

    def test_returns_none_for_a_context_with_no_usable_lines(self) -> None:
        assert pick_line("click", LineVars(name="", buddy=""), random.random, RecentLines(), [Line(id="a", ctx="click", text="Hi {name}")]) is None


def test_accepts_vars_as_a_mapping_with_missing_values_as_empty() -> None:
    bank = [Line(id="a", ctx="click", text="Hi {name}, I'm {buddy}."), Line(id="b", ctx="click", text="I'm {buddy}.")]
    p = pick_line("click", {"name": None, "buddy": "Pix"}, lambda: 0, RecentLines(), bank)
    assert p is not None and p.text == "I'm Pix."
