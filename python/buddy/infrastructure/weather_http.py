"""Open-Meteo over HTTP: city search and the current forecast. No cookies or
credentials are sent, coordinates are rounded to ~1 km (in the URL builders),
and every request gives up after 10 s. Parsing is domain code."""

from __future__ import annotations

from typing import Any

import httpx

from buddy.errors import UpstreamUnavailable

TIMEOUT_S = 10.0


class OpenMeteo:
    def __init__(self) -> None:
        self._client = httpx.Client(timeout=TIMEOUT_S, follow_redirects=False)

    def get_json(self, url: str) -> Any:
        try:
            r = self._client.get(url)
        except httpx.HTTPError as e:
            raise UpstreamUnavailable(f"open-meteo unreachable: {e}") from e
        if r.status_code >= 400:
            raise UpstreamUnavailable(f"open-meteo {r.status_code}")
        return r.json()

    def close(self) -> None:
        self._client.close()
