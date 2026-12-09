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
    }
