"""Mood Check-in: one P2 prompt a day with five face chips, a gentle reply, gentle mode
on a low day; prompt bookkeeping and the auto-pause after three skipped days; the
dashboard's history and insights; and the Tier-2 export/wipe. Ported from
overlay/useMood.ts, mood/store.ts and sync/tier2Data.ts. The chips, hearts and hop
are drawn by the overlay."""

from __future__ import annotations

import asyncio
from dataclasses import asdict
from datetime import datetime, timedelta
from typing import Any

from buddy.apps.companion.briefing import logical_day_start
from buddy.apps.companion.nudges import NudgeService, now_ms
from buddy.clock import to_iso
from buddy.domain.briefing.compose import briefing_mode
from buddy.domain.lines.ambient import logical_day_key
from buddy.domain.lines.pick import line_text
from buddy.domain.mood.export import MoodLog, moods_to_csv, moods_to_markdown
from buddy.domain.mood.reply import MoodSaved, is_mood_score, mood_reply
from buddy.domain.mood.schedule import MOOD, AskFacts, AskWindow, may_ask, should_pause, window_end
from buddy.domain.mood.stats import INSIGHT_TEXT, DayPoint, insight, show_support_hint, tasks_per_day, weekly_average
from buddy.domain.nudge.types import Nudge, NudgeOutcome
from buddy.events import BuddyEvent, EventBus
from buddy.infrastructure.db.repositories.companion import BriefingRepo
from buddy.infrastructure.db.repositories.config import ConfigRepo
from buddy.infrastructure.db.repositories.occurrences import SqliteOccurrencesRepo
from buddy.infrastructure.db.repositories.tier2 import AudioOverridesRepo, MoodRepo, MoodSource, WeatherCacheRepo
from buddy.infrastructure.ws.hub import Hub
from buddy.log import log

TICK_S = 5 * 60.0
FIRST_S = 45.0


class MoodService:
    def __init__(
        self,
        hub: Hub,
        bus: EventBus,
        config: ConfigRepo,
        nudges: NudgeService,
        repo: MoodRepo,
        briefing_log: BriefingRepo,
        occurrences: SqliteOccurrencesRepo,
        weather_cache: WeatherCacheRepo,
        overrides: AudioOverridesRepo,
    ) -> None:
        self._hub = hub
        self._bus = bus
        self._config = config
        self._nudges = nudges
        self._repo = repo
        self._briefing_log = briefing_log
        self._occurrences = occurrences
        self._weather_cache = weather_cache
        self._overrides = overrides
        self._briefing_shown_at: int | None = None
        self._tries: tuple[str, int] = ("", 0)
        nudges.on_outcome(self._on_outcome)

    def _vars(self) -> dict[str, str]:
        return {"name": self._config.get("user_name"), "buddy": self._config.get("buddy_name")}

    def _prompt_text(self) -> str:
        return line_text("mood.prompt", self._vars(), "How are you feeling today?")

    # ---------- answering ----------

    def log(self, score: int, source: MoodSource, note: str | None = None) -> MoodSaved:
        """Saves today's score, replies by band and switches gentle mode on for a low one."""
        if not is_mood_score(score):
            from buddy.errors import ValidationFailed

            raise ValidationFailed(f"a mood score is 1 to 5, got {score}")
        now = datetime.now().astimezone()
        day = logical_day_key(now)
        self._repo.save(day, score, source, now_ms(), note)
        self._bus.publish(BuddyEvent("mood.logged", {"day": day, "score": score}))
        vars_ = self._vars()
        saved = mood_reply(score, gentle_enabled=self._config.get("mood_gentle_mode") != "no", now=now, pick=lambda ctx, fb: line_text(ctx, vars_, fb))  # type: ignore[arg-type]
        if saved.gentle_until_ms is not None:
            self._nudges.gentle_until_ms = saved.gentle_until_ms
        return saved

    def answer(self, score: int, source: MoodSource) -> dict[str, Any]:
        """A face chip, "mood 4" or the tray: saves and has the overlay reply (hearts on a good day)."""
        saved = self.log(score, source)
        out = {"reply": saved.reply, "band": saved.band, "gentleUntil": saved.gentle_until_ms}
        self._hub.post("mood.answer", out)
        return out

    def ask_now(self) -> None:
        """ "mood" typed or the tray: the check-in right away (reactive: no gatekeeper, no daily bookkeeping)."""
        self._hub.post("mood.ask", {"text": self._prompt_text()})

    # ---------- the daily prompt ----------

    def maybe_ask(self) -> None:
        """Asks if the day qualifies; the prompt only counts once the gatekeeper really showed it."""
        now = datetime.now().astimezone()
        day = logical_day_key(now)
        if self._tries[0] != day:
            self._tries = (day, 0)
        cfg = self._config
        briefing_done = self._briefing_log.shown(day)
        paused = cfg.get("mood_paused_until")
        facts = AskFacts(
            enabled=cfg.get("mood_enabled") != "no",
            paused_until=int(float(paused)) if paused else None,
            logged_today=self._repo.get(day) is not None,
            prompted_today=self._repo.prompt_shown(day),
            briefing_shown_at=self._briefing_shown_at,
            briefing_pending=cfg.get("briefing_enabled") != "no"
            and not briefing_done
            and briefing_mode(now, cfg.get("briefing_window_end"), cfg.get("briefing_afternoon_mode")) == "full",
            tries=self._tries[1],
            window=AskWindow(start=cfg.get("mood_window_start"), end=cfg.get("mood_window_end")),
        )
        if not may_ask(facts, now):
            return
        self._tries = (day, self._tries[1] + 1)
        self._nudges.request(
            {
                "text": self._prompt_text(),
                "mood": "curious",
                "moodPrompt": True,
                "nudge": {"id": f"mood-{day}", "kind": "mood", "priority": 2, "dailyCap": 1, "expiresAt": window_end(now, cfg.get("mood_window_end"))},
            }
        )

    def _on_outcome(self, n: Nudge, outcome: NudgeOutcome) -> None:
        """shown → the day's prompt; dismissed / expired → a skip (three in a row pause the check-in for a week)."""
        if n.id.startswith("brief-") and outcome == "shown":
            self._briefing_shown_at = int(now_ms())
        if not n.id.startswith("mood-"):
            return
        day = n.id.removeprefix("mood-")
        if outcome == "shown":
            self._repo.record_prompt(day, now_ms())
        elif outcome in ("dismissed", "expired"):
            self._repo.set_prompt_outcome(day, outcome)
            if should_pause(self._repo.recent_prompt_outcomes(MOOD.pause_after_skips + 1)):  # type: ignore[arg-type]
                self._config.set("mood_paused_until", str(int(now_ms() + MOOD.pause_ms)))
                log("server", msg="mood check-in paused for a week")

    async def run_forever(self) -> None:
        await asyncio.sleep(FIRST_S)
        while True:
            try:
                await asyncio.to_thread(self.maybe_ask)
            except Exception as e:
                log("server", level="error", where="mood", error=repr(e))
            await asyncio.sleep(TICK_S)

    # ---------- dashboard ----------

    def history(self, days: int) -> list[DayPoint]:
        """Mood and tasks per logical day for the last `days` days (oldest first), only days with an entry."""
        start = logical_day_start(datetime.now().astimezone()) - timedelta(days=days - 1)
        per = tasks_per_day(self._occurrences.completions_since(to_iso(start)))
        return [DayPoint(day=m.day, score=m.score, tasks=per.get(m.day, 0)) for m in self._repo.list_from(logical_day_key(start))]

    def overview(self, days: int) -> dict[str, Any]:
        """Everything the Mood page shows, computed here (stats are domain logic, not rendering)."""
        now = datetime.now().astimezone()
        today = logical_day_key(now)
        points = self.history(days)
        start = logical_day_key(logical_day_start(now) - timedelta(days=days - 1))
        last = self._config.get("mood_support_shown_at")
        support = self._config.get("mood_support_hint") != "no" and show_support_hint(points, int(float(last)) if last else None, int(now_ms()))
        if support:
            self._config.set("mood_support_shown_at", str(int(now_ms())))
        ins = insight(points)
        week = weekly_average(points, today)
        today_row = self._repo.get(today)
        return {
            "today": today_row.as_dict() if today_row else None,
            "todayKey": today,
            "points": [asdict(p) for p in points],
            "logs": [r.as_dict() for r in self._repo.list_from(start)],
            "insight": dict(asdict(ins), kind=ins.kind),
            "insightText": INSIGHT_TEXT,
            "week": asdict(week) if week else None,
            "supportHint": support,
        }

    def save_day(self, day: str, score: int, note: str | None) -> None:
        self._repo.save(day, score, "panel", now_ms(), note)

    def set_note(self, day: str, note: str) -> None:
        self._repo.set_note(day, note, now_ms())

    def delete_day(self, day: str) -> None:
        self._repo.delete(day)

    # ---------- Tier-2 export / wipe ----------

    def export(self, kind: str) -> str:
        rows = [MoodLog(day=r.day, score=r.score, note=r.note, logged_at=r.logged_at, source=r.source, edited_at=r.edited_at) for r in self._repo.list_from("0000-00-00")]  # type: ignore[arg-type]
        return moods_to_csv(rows) if kind == "csv" else moods_to_markdown(rows)

    def wipe(self) -> None:
        """Deletes every Tier-2 record: mood logs and prompts, the weather city and cache, audio corrections."""
        self._repo.wipe()
        self._weather_cache.clear()
        for key in ("weather_location", "mood_paused_until", "mood_support_shown_at"):
            self._config.set(key, "")
        self._overrides.clear_all()
