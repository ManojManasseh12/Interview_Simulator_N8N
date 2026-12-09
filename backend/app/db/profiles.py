"""Mirror Supabase users into ``public.profiles`` (best effort).

Supabase Auth keeps accounts in its hidden ``auth.users`` schema, which is
only visible under Authentication → Users in the dashboard. Mirroring the
essentials into a normal ``public.profiles`` table makes signed-in users show
up in the Table Editor next to ``sessions``, ``turns`` and ``reports``:

    user_id, email, provider, first_seen_at, last_seen_at

``record_login`` is called by the auth dependency after a Supabase token is
verified. It is deliberately best effort: profile bookkeeping must never
block an authenticated request. Local SQLite deployments skip it entirely
because profiles are a Supabase/Postgres feature.
"""

from __future__ import annotations

import logging
import threading
import time
from typing import Any

from sqlalchemy import (
    Column,
    DateTime,
    MetaData,
    String,
    Table,
    func,
)
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.engine import Engine

from app.core.config import Settings

logger = logging.getLogger(__name__)

metadata = MetaData()

profiles = Table(
    "profiles",
    metadata,
    Column("user_id", String(128), primary_key=True),
    Column("email", String(320)),
    Column("provider", String(32)),
    Column(
        "first_seen_at",
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    ),
    Column(
        "last_seen_at",
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    ),
)

# Re-write a user's row at most once per this interval, per process.
_WRITE_EVERY_S = 300.0
_CACHE_MAX_ENTRIES = 10_000

_lock = threading.Lock()
_recent_writes: dict[tuple[int, str], float] = {}
_schema_ready_engines: set[int] = set()


def _provider_of(user: dict[str, Any]) -> str:
    """Sign-in method from the token's ``app_metadata`` (google/email/...)."""
    metadata_claim = user.get("app_metadata")
    if isinstance(metadata_claim, dict):
        provider = metadata_claim.get("provider")
        if provider:
            return str(provider)
    return "email"


def _ensure_schema(engine: Engine) -> None:
    key = id(engine)
    with _lock:
        if key in _schema_ready_engines:
            return
    metadata.create_all(engine)
    with _lock:
        _schema_ready_engines.add(key)


def record_login(
    user: dict[str, Any] | None,
    *,
    settings: Settings,
    repository: Any | None = None,
) -> None:
    """Upsert a verified Supabase user into ``profiles`` (best effort).

    ``repository`` is the app's :class:`InterviewRepository`; its engine is
    reused so profiles live in the same database as interview data. The call
    is a no-op for local SQLite or when auth returned no user.
    """
    if not user or not settings.database_url_configured or repository is None:
        return

    user_id = str(user.get("user_id") or user.get("sub") or "")
    if not user_id:
        return

    engine: Engine | None = getattr(repository, "engine", None)
    if engine is None:
        return

    cache_key = (id(engine), user_id)
    with _lock:
        last_write = _recent_writes.get(cache_key)
        if last_write is not None and time.monotonic() - last_write < _WRITE_EVERY_S:
            return

    try:
        _ensure_schema(engine)
        email = user.get("email")
        provider = _provider_of(user)
        statement = pg_insert(profiles).values(
            user_id=user_id, email=email, provider=provider
        )
        statement = statement.on_conflict_do_update(
            index_elements=[profiles.c.user_id],
            set_={
                "email": statement.excluded.email,
                "provider": statement.excluded.provider,
                "last_seen_at": func.now(),
            },
        )
        with engine.begin() as connection:
            connection.execute(statement)
    except Exception:
        # Never let profile bookkeeping break authentication. The throttle is
        # only recorded after a successful write, so a transient failure is
        # retried on the next request instead of being deferred by the TTL.
        logger.warning("Could not record profile for %s", user_id, exc_info=True)
        return

    with _lock:
        if len(_recent_writes) >= _CACHE_MAX_ENTRIES:
            oldest = min(_recent_writes, key=_recent_writes.get)
            _recent_writes.pop(oldest, None)
        _recent_writes[cache_key] = time.monotonic()


__all__ = ["profiles", "record_login"]
