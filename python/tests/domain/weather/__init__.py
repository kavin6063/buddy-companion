"""Weather tests. `forecast` is the port of tests/backend/weather/fixtures.ts."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any


def forecast(
    *, code: int = 2, temp: float = 28, apparent: float = 30, is_day: int = 1, probs: Sequence[int | None] = (0, 0, 0, 0, 0, 0), hour: int = 13
) -> dict[str, Any]:
    """A trimmed Open-Meteo forecast body (timezone=auto, forecast_hours=6)."""

    def hh(h: int) -> str:
        return f"2026-10-27T{h:02d}:00"

    return {
        "timezone": "Europe/London",
        "current": {"time": hh(hour), "temperature_2m": temp, "apparent_temperature": apparent, "weather_code": code, "is_day": is_day},
        "hourly": {"time": [hh(hour + i) for i in range(len(probs))], "precipitation_probability": list(probs)},
    }
