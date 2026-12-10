"""Grammar correction: one model call constrained to `{"corrected": …}`, checked before it's believed.

Used by grammar mode (the chat's "G" toggle) and by the `correct_grammar` tool ("correct this: …")."""

from __future__ import annotations

from buddy import log
from buddy.domain.chat import grammar
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.ollama.client import OllamaClient

#: The reply's shape (Ollama structured outputs): the model can't answer with anything else.
SCHEMA = {"type": "object", "properties": {"corrected": {"type": "string"}}, "required": ["corrected"]}


class GrammarService:
    def __init__(self, ollama: OllamaClient, config: ConfigRepo) -> None:
        self._ollama = ollama
        self._config = config

    def model(self) -> str:
        return self._config.get("grammar_model") or self._config.get("chat_model")

    def _ask(self, sentence: str) -> str | None:
        res = self._ollama.chat(self.model(), grammar.grammar_prompt(sentence), schema=SCHEMA, temperature=0.2, max_tokens=300)
        fixed = grammar.parse_correction(res.content)
        return fixed if fixed is not None and grammar.plausible_correction(sentence, fixed) else None

    def correct(self, sentence: str) -> str | None:
        """The corrected text, or None when the model's reply isn't a believable correction."""
        corrected = self._ask(sentence)
        if corrected is None:
            # a sentence with links often makes the model drop most of it: try again with the links out of the way
            shielded, links = grammar.shield_links(sentence)
            if links:
                again = self._ask(shielded)
                corrected = grammar.restore_links(again, links) if again is not None else None
        if corrected is None:
            log.log("chat", grammar_failed=sentence, model=self.model())
        return corrected
