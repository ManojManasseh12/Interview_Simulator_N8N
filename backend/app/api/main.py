"""FastAPI app factory for the adaptive interview backend.

Run it with::

    uvicorn app.api.main:create_app --factory --port 8000

The factory accepts optional ``settings``, ``engine`` and ``repository`` so tests
can inject fakes and temporary databases without touching the environment.
Resources passed in by the caller are not closed at shutdown; resources the app
creates itself are.
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.ai.interviewer import InterviewEngine
from app.api.routes import health, invites, me, sessions, voice
from app.core.config import Settings, get_settings
from app.core.ratelimit import RateLimitMiddleware
from app.db.repository import InterviewRepository
from app.observability import configure_tracing, shutdown
from app.services.voice_stream import (
    DeepgramStreamFactory,
    VoiceSessionGuard,
    VoiceTicketStore,
)

logger = logging.getLogger(__name__)

API_PREFIX = "/api"


def create_app(
    *,
    settings: Settings | None = None,
    engine: InterviewEngine | None = None,
    repository: InterviewRepository | None = None,
) -> FastAPI:
    """Build the application. Injected resources are owned by the caller."""
    settings = settings or get_settings()
    owns_engine = engine is None
    owns_repository = repository is None

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if configure_tracing(settings):
            logger.info("LangSmith tracing enabled for %s", settings.langsmith_project)
        app.state.settings = settings
        app.state.engine = engine or InterviewEngine(settings=settings)
        app.state.repository = repository or InterviewRepository(settings=settings)
        # Streaming voice state is per worker. Tickets are single-use and
        # short-lived; the guard enforces one socket per session.
        app.state.voice_ticket_store = VoiceTicketStore(
            settings.voice_ticket_ttl_seconds
        )
        app.state.voice_session_guard = VoiceSessionGuard(
            settings.voice_stream_max_concurrent
        )
        app.state.voice_stream_factory = (
            DeepgramStreamFactory(settings)
            if settings.voice_stream_available
            else None
        )
        logger.info(
            "Interview API ready (database=%s, checkpoint=%s, auth=%s)",
            "postgres"
            if settings.database_url_effective.startswith("postgresql")
            else "sqlite",
            settings.langgraph_checkpoint_backend,
            "supabase"
            if settings.auth_enabled
            else ("disabled" if settings.auth_disabled else "jwt"),
        )
        try:
            yield
        finally:
            if owns_engine:
                app.state.engine.close()
            if owns_repository:
                app.state.repository.close()
            shutdown()

    app = FastAPI(
        title=f"{settings.app_title} API",
        version="2.0.0",
        description=(
            "Adaptive interview sessions: create a session, submit answers, "
            "and download the scored competency report."
        ),
        lifespan=lifespan,
    )

    # Last middleware added is outermost: CORS must wrap 429 responses too.
    app.add_middleware(RateLimitMiddleware, settings=settings)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health.router, prefix=API_PREFIX)
    app.include_router(sessions.router, prefix=API_PREFIX)
    app.include_router(invites.router, prefix=API_PREFIX)
    app.include_router(me.router, prefix=API_PREFIX)
    app.include_router(voice.router, prefix=API_PREFIX)
    # WebSocket lives at the root (browsers upgrade /ws/voice directly).
    app.include_router(voice.ws_router)

    @app.get("/", tags=["health"])
    def root() -> dict:
        return {
            "service": "adaptive-interview-api",
            "docs": "/docs",
            "health": f"{API_PREFIX}/health",
        }

    return app


def main() -> None:
    """``python -m app.api.main`` convenience runner."""
    import uvicorn

    uvicorn.run(
        "app.api.main:create_app",
        factory=True,
        host="0.0.0.0",
        port=8000,
        reload=False,
    )


if __name__ == "__main__":
    main()
