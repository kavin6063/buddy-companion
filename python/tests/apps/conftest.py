from __future__ import annotations

from collections.abc import Iterator

import pytest

from buddy import container
from tests.fakes.ollama import ScriptedOllama


@pytest.fixture(autouse=True)
def fake_ollama(monkeypatch: pytest.MonkeyPatch) -> Iterator[ScriptedOllama]:
    """Every app the tests build talks to this scripted model instead of a real Ollama."""
    fake = ScriptedOllama()
    monkeypatch.setattr(container, "OllamaClient", lambda _url: fake)
    yield fake
