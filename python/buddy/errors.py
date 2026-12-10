"""Domain exceptions and the one table that maps them to HTTP responses.

Services and domain code raise these; routers never build error responses by
hand. Anything unmapped is a 500 with the details kept in the server log."""

from __future__ import annotations

from typing import TYPE_CHECKING

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from buddy.log import log

if TYPE_CHECKING:
    pass


class DomainError(Exception):
    code = "error"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class NotFoundError(DomainError):
    code = "not_found"


class ValidationFailed(DomainError):
    code = "invalid"


class ConflictError(DomainError):
    """Duplicates, lost compare-and-swap races, already-decided things."""

    code = "conflict"


class StateError(DomainError):
    """An illegal transition for the thing's current state."""

    code = "bad_state"


class UpstreamUnavailable(DomainError):
    """Ollama or another local service didn't answer."""

    code = "upstream"


class SubprocessTimeout(DomainError):
    code = "timeout"


STATUS: dict[type[DomainError], int] = {
    NotFoundError: 404,
    ValidationFailed: 422,
    ConflictError: 409,
    StateError: 409,
    UpstreamUnavailable: 502,
    SubprocessTimeout: 504,
}


def register(app: FastAPI) -> None:
    @app.exception_handler(DomainError)
    async def _domain(_: Request, exc: DomainError) -> JSONResponse:
        status = STATUS.get(type(exc), 500)
        if status >= 500:
            log("server", level="error", code=exc.code, error=exc.message)
        return JSONResponse(status_code=status, content={"error": {"code": exc.code, "message": exc.message}})

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception) -> JSONResponse:
        log("server", level="error", code="internal", error=repr(exc))
        return JSONResponse(status_code=500, content={"error": {"code": "internal", "message": "Internal server error"}})
