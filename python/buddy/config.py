"""Process-level settings (env) — user settings stay in the `config` table."""

from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="BUDDY_")

    home: Path = Path.home() / ".buddy"
    db: Path | None = None
    handshake_file: Path | None = None
    host: str = "127.0.0.1"
    ollama_url: str = "http://127.0.0.1:11434"

    @property
    def db_path(self) -> Path:
        return self.db if self.db else self.home / "buddy.db"

    @property
    def handshake_path(self) -> Path:
        return self.handshake_file if self.handshake_file else self.home / "sidecar.json"

    @property
    def logs_dir(self) -> Path:
        return self.home / "logs"
