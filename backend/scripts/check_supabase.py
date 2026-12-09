#!/usr/bin/env python3
"""Verify the Supabase/Postgres connection used by the backend repository.

Run from the repository root:

    .venv/bin/python backend/scripts/check_supabase.py

It prints the database host (password masked), creates any missing tables, and
counts rows in ``sessions``, ``turns`` and ``reports``. No secret is printed.
"""

from __future__ import annotations

import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from sqlalchemy import func, select  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.db.repository import InterviewRepository, reports, sessions, turns  # noqa: E402


def describe_database(url: str) -> str:
    """Return ``host:port/database`` with any password removed."""
    if not url.strip():
        return "(unset — backend will use local SQLite)"
    try:
        parsed = urlsplit(url)
        hostname = parsed.hostname
        port = parsed.port or 5432
    except ValueError:
        return "(invalid DATABASE_URL — check the URL and password encoding)"

    if not hostname:
        return "(invalid DATABASE_URL — hostname is missing)"
    if "<" in hostname or ">" in hostname:
        return f"(placeholder host {hostname!r} — replace it with your Supabase host)"
    return f"{hostname}:{port}{parsed.path or ''}"


def main() -> int:
    settings = get_settings()
    print(f"database_url_configured = {settings.database_url_configured}")
    print(f"database                = {describe_database(settings.database_url)}")
    print(f"checkpoint backend      = {settings.langgraph_checkpoint_backend}")
    print(f"supabase auth           = {'enabled' if settings.auth_enabled else 'disabled'}")

    if not settings.database_url_configured:
        print(
            "\nDATABASE_URL is not configured. Set it in backend/.env to your "
            "Supabase Session pooler URI, then rerun this script."
        )
        return 1

    try:
        repository = InterviewRepository(settings=settings)
    except Exception as exc:  # pragma: no cover - network/credential failure
        print(f"\nConnection failed: {type(exc).__name__}: {exc}")
        print(
            "Check: sslmode=require, URL-encoded password (@ -> %40, # -> %23, "
            "$ -> %24), session pooler port 5432, and that the project is awake."
        )
        return 1

    try:
        with repository.engine.connect() as connection:
            session_count = connection.execute(
                select(func.count()).select_from(sessions)
            ).scalar_one()
            turn_count = connection.execute(
                select(func.count()).select_from(turns)
            ).scalar_one()
            report_count = connection.execute(
                select(func.count()).select_from(reports)
            ).scalar_one()
    finally:
        repository.close()

    print(f"\nbackend                 = {repository.backend_name}")
    print(f"sessions                = {session_count}")
    print(f"turns                   = {turn_count}")
    print(f"reports                 = {report_count}")
    print("\nSupabase connection OK.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
