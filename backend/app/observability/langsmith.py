"""Optional LangSmith tracing.

Design goals:
- **Off by default.** No key, no tracing, no network.
- **Never break an interview.** Tracing failures are swallowed; the turn runs.
- **Sanitized payloads.** Every traced input/output passes through
  :func:`sanitize_for_trace`, so candidate answers are redacted/truncated.

Enable with ``LANGSMITH_TRACING=true`` and ``LANGSMITH_API_KEY=...``.
"""

from __future__ import annotations

import logging
import os
from typing import Any, Callable, TypeVar

from app.core.config import Settings, get_settings
from app.observability.sanitize import sanitize_for_trace

logger = logging.getLogger(__name__)

T = TypeVar("T")

_CLIENT: Any | None = None


def langsmith_enabled(settings: Settings | None = None) -> bool:
    settings = settings or get_settings()
    return settings.langsmith_enabled


def configure_tracing(settings: Settings | None = None) -> bool:
    """Push settings into the environment LangSmith/LangGraph read.

    Called once when the engine or API starts. When tracing is disabled this is
    a no-op, so local runs and the test suite never touch the network.
    """
    settings = settings or get_settings()
    if not settings.langsmith_enabled:
        return False
    os.environ["LANGSMITH_TRACING"] = "true"
    os.environ["LANGCHAIN_TRACING_V2"] = "true"
    os.environ["LANGSMITH_API_KEY"] = settings.langsmith_api_key.strip()
    os.environ["LANGCHAIN_API_KEY"] = settings.langsmith_api_key.strip()
    os.environ["LANGSMITH_PROJECT"] = settings.langsmith_project
    os.environ["LANGCHAIN_PROJECT"] = settings.langsmith_project
    if settings.langsmith_endpoint.strip():
        os.environ["LANGSMITH_ENDPOINT"] = settings.langsmith_endpoint.strip()
        os.environ["LANGCHAIN_ENDPOINT"] = settings.langsmith_endpoint.strip()
    return True


def get_client() -> Any | None:
    """Lazy LangSmith client with sanitized run payloads."""
    global _CLIENT
    settings = get_settings()
    if not settings.langsmith_enabled:
        return None
    if _CLIENT is None:
        try:
            from langsmith import Client

            kwargs: dict[str, Any] = {
                "api_key": settings.langsmith_api_key.strip(),
                "hide_inputs": sanitize_for_trace,
                "hide_outputs": sanitize_for_trace,
            }
            if settings.langsmith_endpoint.strip():
                kwargs["api_url"] = settings.langsmith_endpoint.strip()
            _CLIENT = Client(**kwargs)
        except Exception:  # tracing must never break the app
            logger.warning("Could not initialise LangSmith client", exc_info=True)
            return None
    return _CLIENT


def reset_client() -> None:
    global _CLIENT
    _CLIENT = None


def flush() -> None:
    client = _CLIENT
    if client is None:
        return
    try:
        client.flush()
    except Exception:
        logger.warning("Could not flush LangSmith traces", exc_info=True)


def shutdown() -> None:
    flush()
    reset_client()


def traced(name: str, run_type: str = "chain") -> Callable[[Callable[..., T]], Callable[..., T]]:
    """Decorate a function with a sanitized LangSmith span (or leave it alone).

    ``langsmith.traceable`` itself is a no-op when tracing is off, so this
    decorator is safe to apply at import time.
    """

    def decorator(func: Callable[..., T]) -> Callable[..., T]:
        try:
            from langsmith import traceable
        except Exception:  # dependency missing: run the function as-is
            return func
        try:
            return traceable(
                name=name,
                run_type=run_type,
                process_inputs=sanitize_for_trace,
                process_outputs=sanitize_for_trace,
            )(func)
        except Exception:
            logger.warning("Could not wrap %s for tracing", name, exc_info=True)
            return func

    return decorator
