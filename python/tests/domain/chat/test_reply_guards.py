"""Port of the guard cases of tests/backend/ai/smalltalk.test.ts ("guards", "invention detector").
cleanReply/selectTools cases from chatGate.test.ts belong to another module and are not ported here."""

from buddy.domain.chat.reply_guards import GuardCtx, failure_text, guard_reply, invents_things

CTX = GuardCtx(user="Sam", buddy="Bit", tools_ran=False)


class TestGuardReply:
    def test_blocks_fake_action_claims(self) -> None:
        assert "haven't actually done" in guard_reply("Sure! I've added that to your list.", CTX)
        assert guard_reply("I've added it.", GuardCtx(user="Sam", buddy="Bit", tools_ran=True)) == "I've added it."

    def test_fixes_invented_names_and_trims_to_two_sentences(self) -> None:
        assert guard_reply("Hey Sarah! How are you?", CTX) == "Hey Sam! How are you?"
        assert guard_reply("One. Two! Three? Four.", CTX) == "One. Two!"
        assert guard_reply("As an AI, I don't have days. But I'm happy!", CTX) == "But I'm happy!"

    def test_keeps_the_real_name_and_known_greeting_words(self) -> None:
        assert guard_reply("Hi Sam! Ready to go?", CTX) == "Hi Sam! Ready to go?"
        assert guard_reply("Hey There! What's up?", CTX) == "Hey There! What's up?"

    def test_keeps_emoji_after_the_sentence(self) -> None:
        assert guard_reply("Nice one! 😄 Anything else?", CTX) == "Nice one! 😄 Anything else?"


class TestInventionDetector:
    def test_flags_claims_the_buddy_cant_know(self) -> None:
        assert invents_things("I just found a funny meme on your screen!", "Sam") is True
        assert invents_things("Sam can sing a mean tune!", "Sam") is True
        assert invents_things("Pizza sounds yummy! Who did you eat with?", "Sam") is False


class TestFailureText:
    def test_matches_the_tool_and_result(self) -> None:
        assert "habit" in failure_text("log_habit", "habit not found")
        assert "task" in failure_text("complete_task", "Task not found")
        assert "remind me to call mom" in failure_text("create_task", "title is required")
        assert failure_text("create_task", "boom").startswith("Sorry, that didn't work")
