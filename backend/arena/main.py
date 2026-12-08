"""FastAPI application: lifespan, health probes, routers.

uv run uvicorn arena.main:app --reload
"""

from __future__ import annotations

import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from arena import __version__
from arena.api import auth, games, hall, hostops, rules
from arena.api.deps import get_session
from arena.api.errors import install_error_handlers
from arena.build_info import build_date, build_version
from arena.db import Database
from arena.services import observability
from arena.settings import Settings, get_settings


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.settings = settings
        app.state.db = Database(settings)
        try:
            yield
        finally:
            await app.state.db.dispose()

    app = FastAPI(
        title="World Arena API",
        version=__version__,
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url=None,
    )

    @app.middleware("http")
    async def journal_requests(request: Request, call_next):  # type: ignore[no-untyped-def]
        # The whole-stack journal (репорт 2026-12-08, п.5): every served request
        # is counted and kept in a ring the host panel can show and download.
        started = time.perf_counter()
        response = await call_next(request)
        # The route template (ids collapsed) with the real /api prefix restored:
        # include_router keeps the template bare ("/games/{game_id}").
        route = getattr(request.scope.get("route"), "path", None) or request.url.path
        if not route.startswith("/api") and request.url.path.startswith("/api/"):
            route = f"/api{route}"
        observability.record(
            route,
            request.method,
            response.status_code,
            (time.perf_counter() - started) * 1000,
            game_id=request.scope.get("path_params", {}).get("game_id"),
        )
        return response

    @app.get("/healthz", tags=["ops"], summary="Process is alive")
    async def healthz() -> dict[str, str]:
        return {"status": "ok", "version": __version__}

    @app.get(
        "/api/version",
        tags=["ops"],
        summary="Build version (stamped at image build time)",
    )
    async def version() -> dict[str, str]:
        return {"version": build_version(), "build_date": build_date()}

    @app.get("/readyz", tags=["ops"], summary="Database reachable")
    async def readyz(session: Annotated[AsyncSession, Depends(get_session)]) -> JSONResponse:
        try:
            await session.execute(text("SELECT 1"))
        except Exception as exc:
            return JSONResponse({"status": "unavailable", "detail": type(exc).__name__}, 503)
        return JSONResponse({"status": "ready"})

    install_error_handlers(app)
    for r in (auth.router, games.router, hall.router, hostops.router, rules.router):
        app.include_router(r, prefix="/api")
    return app


app = create_app()
