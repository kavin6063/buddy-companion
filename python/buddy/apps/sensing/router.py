"""HTTP surface for battery, audio, music, weather and mood (the Mood page and the
Tier-2 data controls included)."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from buddy import container
from buddy.errors import NotFoundError

router = APIRouter()


class OverrideIn(BaseModel):
    device_name: str = Field(min_length=1, max_length=200)
    treat_as: Literal["headphones", "speakers", "auto"]


class ManualIn(BaseModel):
    request: Literal["on", "off", "toggle"]


class PlaceIn(BaseModel):
    name: str
    region: str | None = None
    country: str | None = None
    lat: float
    lon: float
    timezone: str = ""


class PreviewIn(BaseModel):
    scenario: str


class AnswerIn(BaseModel):
    score: int = Field(ge=1, le=5)
    source: Literal["prompt", "command", "tray", "panel"] = "prompt"


class DayIn(BaseModel):
    score: int = Field(ge=1, le=5)
    note: str | None = None


class NoteIn(BaseModel):
    note: str = Field(max_length=2000)


# ---------- audio / music ----------


@router.get("/audio/current")
def audio_current() -> dict[str, Any]:
    return container.get().audio.current()


@router.post("/audio/overrides", status_code=204)
def audio_override(body: OverrideIn) -> None:
    c = container.get()
    if body.treat_as == "auto":
        c.overrides.clear(body.device_name)
    else:
        c.overrides.set(body.device_name, body.treat_as)
    c.audio.recheck()


@router.post("/music/manual", status_code=204)
def music_manual(body: ManualIn) -> None:
    container.get().audio.set_manual(body.request)


# ---------- weather ----------


@router.get("/weather/state")
def weather_state() -> dict[str, Any]:
    return container.get().weather.state()


@router.post("/weather/refresh", status_code=204)
def weather_refresh() -> None:
    container.get().weather.refresh_now()


@router.get("/weather/search")
def weather_search(q: str) -> list[dict[str, Any]]:
    return container.get().weather.search(q.strip()) if q.strip() else []


@router.get("/weather/location")
def weather_location() -> dict[str, Any] | None:
    return container.get().weather.location()


@router.post("/weather/location", status_code=204)
def weather_set_location(body: PlaceIn) -> None:
    container.get().weather.set_location(body.model_dump())


@router.delete("/weather/location", status_code=204)
def weather_forget_location() -> None:
    container.get().weather.forget_location()


@router.get("/weather/thresholds")
def weather_thresholds(climate: str, cold: str = "", hot: str = "") -> dict[str, float]:
    return container.get().weather.thresholds_for(climate, cold, hot)


@router.get("/weather/scenarios")
def weather_scenarios() -> list[dict[str, str]]:
    return container.get().weather.scenarios()


@router.post("/weather/preview")
def weather_preview(body: PreviewIn) -> dict[str, Any]:
    r = container.get().weather.preview(body.scenario)
    if r is None:
        raise NotFoundError(f"no weather scenario {body.scenario!r}")
    return r


# ---------- mood ----------


@router.post("/mood/answer")
def mood_answer(body: AnswerIn) -> dict[str, Any]:
    out = container.get().mood.answer(body.score, body.source)
    container.changed()
    return out


@router.post("/mood/ask", status_code=204)
def mood_ask() -> None:
    c = container.get()
    if c.dnd.mode() is None:
        c.mood.ask_now()


@router.get("/mood/overview")
def mood_overview(days: int = 30) -> dict[str, Any]:
    return container.get().mood.overview(max(1, min(days, 366)))


@router.put("/mood/{day}", status_code=204)
def mood_save_day(day: str, body: DayIn) -> None:
    container.get().mood.save_day(day, body.score, body.note)
    container.changed()


@router.put("/mood/{day}/note", status_code=204)
def mood_note(day: str, body: NoteIn) -> None:
    container.get().mood.set_note(day, body.note)
    container.changed()


@router.delete("/mood/{day}", status_code=204)
def mood_delete(day: str) -> None:
    container.get().mood.delete_day(day)
    container.changed()


# ---------- Tier-2 personal data ----------


@router.get("/tier2/export")
def tier2_export(kind: Literal["csv", "md"]) -> dict[str, str]:
    return {"text": container.get().mood.export(kind)}


@router.post("/tier2/wipe", status_code=204)
def tier2_wipe() -> None:
    c = container.get()
    c.mood.wipe()
    c.activity.wipe()
    c.weather.forget_location()
    container.changed()
