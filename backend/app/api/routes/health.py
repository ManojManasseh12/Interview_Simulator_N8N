"""Health and capability probe for the API."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.deps import get_app_settings
from app.core.config import Settings

router = APIRouter(tags=["health"])


@router.get("/health")
def health(settings: Settings = Depends(get_app_settings)) -> dict:
    if settings.database_url_configured:
        database = (
            "supabase"
            if "supabase." in settings.database_url_effective
            else "postgres"
        )
    else:
        database = "sqlite"
    return {
        "ok": True,
        "service": "adaptive-interview-api",
        "database": database,
        "checkpoint": settings.langgraph_checkpoint_backend,
        "auth": (
            "supabase"
            if settings.auth_enabled
            else ("disabled" if settings.auth_disabled else "jwt")
        ),
        "auth_disabled": settings.auth_disabled,
        "langsmith": {
            "enabled": settings.langsmith_enabled,
            "project": settings.langsmith_project if settings.langsmith_enabled else None,
        },
        "rules": {
            "min_turns": settings.min_turns,
            "max_turns": settings.max_turns,
            "max_probes_per_competency": settings.max_probes_per_competency,
        },
        "voice": {
            "stt_mode": settings.voice_stt_mode,
            # True when a server-side provider can be used. In ``auto`` mode the
            # browser prefers streaming, then server, then Web Speech.
            "server_available": settings.voice_stt_mode != "browser"
            and settings.has_stt_provider,
            # Provider *names* only, so the consent notice can say where audio
            # actually goes. API keys never appear here.
            "providers": (
                list(settings.configured_stt_providers)
                if settings.voice_stt_mode != "browser"
                else []
            ),
            "max_seconds": settings.voice_max_seconds,
            "max_bytes": settings.voice_max_bytes,
            # Capability only: the provider key is never included here.
            "streaming": {
                "enabled": settings.voice_stream_available,
                "provider": (
                    settings.voice_stream_provider
                    if settings.voice_stream_available
                    else None
                ),
                "sample_rate": settings.voice_stream_sample_rate,
                "max_seconds": settings.voice_stream_max_seconds,
                "max_frame_bytes": settings.voice_stream_max_frame_bytes,
            },
        },
    }
