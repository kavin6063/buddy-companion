"""Port of tests/backend/ai/grammar.test.ts."""

from buddy.domain.chat.grammar import grammar_prompt, grammar_request, parse_correction, plausible_correction, restore_links, shield_links


class TestGrammarRequest:
    def test_pulls_the_sentence_out_of_a_correction_request(self) -> None:
        assert grammar_request("correct grammar: hi i want leave yoda sir") == "hi i want leave yoda sir"
        assert grammar_request('Please fix the grammar of "he don\'t know"') == "he don't know"
        assert grammar_request("check my grammar - i am going to home") == "i am going to home"
        assert grammar_request("grammar: me and him goes") == "me and him goes"
        assert grammar_request("correct this: they was late") == "they was late"

    def test_leaves_normal_chat_alone(self) -> None:
        assert grammar_request("grammar is hard") is None
        assert grammar_request("remind me to correct the report") is None
        assert grammar_request("fix this bug tomorrow") is None
        assert grammar_request("correct grammar:") is None


class TestGrammarPrompt:
    def test_ends_with_the_users_sentence_after_the_examples(self) -> None:
        msgs = grammar_prompt("hi i want leave yoda sir")
        assert msgs[0]["role"] == "system"
        assert msgs[-1] == {"role": "user", "content": "hi i want leave yoda sir"}
        assert all(parse_correction(m["content"]) for m in msgs if m["role"] == "assistant")


class TestParseCorrection:
    def test_reads_the_corrected_text_from_json_and_strips_wrapping_quotes(self) -> None:
        assert parse_correction('{"corrected": "I am going home."}') == "I am going home."
        assert parse_correction('{"corrected": "\\"I am going home.\\""}') == "I am going home."

    def test_rejects_anything_else(self) -> None:
        assert parse_correction("I am going home.") is None
        assert parse_correction('{"text": "I am going home."}') is None
        assert parse_correction('{"corrected": 5}') is None


class TestPlausibleCorrection:
    ORIGINAL = "hi i want leave today sir"

    def test_accepts_a_real_correction(self) -> None:
        assert plausible_correction(self.ORIGINAL, "Hi sir, I want to take leave today.") is True

    def test_rejects_empty_output_answers_and_rewrites(self) -> None:
        assert plausible_correction(self.ORIGINAL, "  ") is False
        assert plausible_correction(self.ORIGINAL, "Sure! Here is the corrected sentence.") is False
        assert plausible_correction(self.ORIGINAL, "Hi.") is False
        rewrite = "Dear sir, I am writing to formally request a day of leave today because of a personal matter that needs my attention."
        assert plausible_correction(self.ORIGINAL, rewrite) is False

    def test_allows_a_sentence_that_really_starts_with_sure(self) -> None:
        assert plausible_correction("sure i will came tomorrow", "Sure, I will come tomorrow.") is True


class TestLinkShield:
    def test_swaps_each_link_for_a_short_word_and_keeps_trailing_punctuation_out_of_it(self) -> None:
        text = "see https://example.com/docs/api. and (http://localhost:3000/x) ok www.example.org"
        shielded, links = shield_links(text)
        assert shielded == "see LINK1. and (LINK2) ok LINK3"
        assert links == ["https://example.com/docs/api", "http://localhost:3000/x", "www.example.org"]

    def test_puts_the_links_back_after_the_model_has_edited_around_them(self) -> None:
        _, links = shield_links("check http://a.io/x page and http://b.io/y also")
        assert restore_links("Check the LINK1 page, and LINK2 also.", links) == "Check the http://a.io/x page, and http://b.io/y also."

    def test_a_dropped_duplicated_or_missing_placeholder_cannot_be_trusted(self) -> None:
        _, links = shield_links("see http://a.io/x and http://b.io/y")
        assert restore_links("See LINK1.", links) is None
        assert restore_links("See LINK1 and LINK1 and LINK2.", links) is None

    def test_text_without_links_or_already_using_the_placeholder_word_is_left_alone(self) -> None:
        assert shield_links("no links here") == ("no links here", [])
        assert shield_links("LINK1 is a word I use http://a.io/x") == ("LINK1 is a word I use http://a.io/x", [])
