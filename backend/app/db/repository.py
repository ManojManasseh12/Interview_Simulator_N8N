"""SQLAlchemy persistence for interviews.

One repository works with both backends:

- **SQLite** (default) — ``SESSION_DB_PATH``, used by the CLI and Streamlit.
- **Postgres** — set ``DATABASE_URL=postgresql+psycopg://...`` for the API.

The canonical interview state is stored as JSON, and every turn is also written
to a normalized ``turns`` table so reports and history can be queried without
replaying the state.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    DateTime,
    Integer,
    MetaData,
    String,
    Table,
    UniqueConstraint,
    create_engine,
    delete,
    select,
)
from sqlalchemy.engine import Engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.pool import StaticPool

from app.ai.schemas import InterviewReport, InterviewState
from app.core.config import Settings, get_settings, normalize_database_url

logger = logging.getLogger(__name__)

# SQLite has no JSONB; Postgres gets JSONB for queryable, compact documents.
JSON_DOCUMENT = JSON().with_variant(JSONB(), "postgresql")

metadata = MetaData()

sessions = Table(
    "sessions",
    metadata,
    Column("session_id", String(64), primary_key=True),
    Column("job_title", String(255), nullable=False),
    Column("seniority", String(16), nullable=False),
    Column("status", String(16), nullable=False),
    Column("state", JSON_DOCUMENT, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("updated_at", DateTime(timezone=True), nullable=False),
)

turns = Table(
    "turns",
    metadata,
    Column("id", Integer, primary_key=True, autoincrement=True),
    Column("session_id", String(64), nullable=False, index=True),
    Column("turn_number", Integer, nullable=False),
    Column("competency", String(255), nullable=False),
    Column("question", String, nullable=False),
    Column("answer", String, nullable=False),
    Column("score", Integer, nullable=False),
    Column("decision", String(32), nullable=False),
    Column("off_topic", Boolean, nullable=False, default=False),
    Column("why_note", String, nullable=False),
    Column("strengths", String, nullable=False, default=""),
    Column("gaps", String, nullable=False, default=""),
    Column("created_at", DateTime(timezone=True), nullable=False),
    UniqueConstraint("session_id", "turn_number", name="uq_turns_session_turn"),
)

reports = Table(
    "reports",
    metadata,
    Column("session_id", String(64), primary_key=True),
    Column("report", JSON_DOCUMENT, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("updated_at", DateTime(timezone=True), nullable=False),
)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class InterviewRepository:
    """Create, load, update and delete interview sessions."""

    def __init__(
        self,
        database_url: str | None = None,
        settings: Settings | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.database_url = normalize_database_url(
            database_url or self.settings.database_url_effective
        )
        self._engine = self._create_engine(self.database_url)
        self.initialize()

    @staticmethod
    def _create_engine(url: str) -> Engine:
        kwargs: dict[str, Any] = {"pool_pre_ping": True}
        if url.startswith("sqlite"):
            kwargs["connect_args"] = {"check_same_thread": False}
            if url == "sqlite://" or ":memory:" in url:
                kwargs["poolclass"] = StaticPool
        else:
            # Supabase closes idle connections; recycle well before that and
            # let pool_pre_ping replace dead sockets transparently.
            kwargs["pool_recycle"] = 1800
            kwargs["connect_args"] = {"connect_timeout": 10}
        return create_engine(url, **kwargs)

    @property
    def backend_name(self) -> str:
        """Human-readable storage backend for health/status output."""
        return "postgres" if self.database_url.startswith("postgresql") else "sqlite"

    @property
    def engine(self) -> Engine:
        return self._engine

    def initialize(self) -> None:
        metadata.create_all(self._engine)

    # ── sessions ──────────────────────────────────────────────
    def save_state(self, state: InterviewState) -> None:
        """Upsert the session and every turn in its history."""
        now = utcnow()
        payload = state.model_dump(mode="json")
        if state.completed:
            status = (
                state.session.status
                if state.session.status in {"complete", "ended_early"}
                else "complete"
            )
        else:
            status = state.session.status or "in_progress"
            if status not in {"invited", "in_progress", "complete", "expired", "ended_early"}:
                status = "in_progress"

        with self._engine.begin() as connection:
            existing = connection.execute(
                select(sessions.c.session_id).where(
                    sessions.c.session_id == state.session.session_id
                )
            ).first()
            values = {
                "job_title": state.session.job_title,
                "seniority": getattr(
                    state.session.seniority, "value", str(state.session.seniority)
                ),
                "status": status,
                "state": payload,
                "updated_at": now,
            }
            if existing:
                connection.execute(
                    sessions.update()
                    .where(sessions.c.session_id == state.session.session_id)
                    .values(**values)
                )
            else:
                connection.execute(
                    sessions.insert().values(
                        session_id=state.session.session_id,
                        created_at=now,
                        **values,
                    )
                )

            for entry in state.history:
                turn_values = {
                    "competency": entry.competency,
                    "question": entry.question,
                    "answer": entry.answer,
                    "score": entry.score,
                    "decision": entry.decision,
                    "off_topic": entry.off_topic,
                    "why_note": entry.why_note,
                    "strengths": entry.strengths,
                    "gaps": entry.gaps,
                }
                found = connection.execute(
                    select(turns.c.id).where(
                        (turns.c.session_id == state.session.session_id)
                        & (turns.c.turn_number == entry.turn_number)
                    )
                ).first()
                if found:
                    connection.execute(
                        turns.update()
                        .where(turns.c.id == found.id)
                        .values(**turn_values)
                    )
                else:
                    connection.execute(
                        turns.insert().values(
                            session_id=state.session.session_id,
                            turn_number=entry.turn_number,
                            created_at=now,
                            **turn_values,
                        )
                    )

    def load_state(self, session_id: str) -> InterviewState | None:
        with self._engine.connect() as connection:
            row = connection.execute(
                select(sessions.c.state).where(sessions.c.session_id == session_id)
            ).first()
        if row is None:
            return None
        return InterviewState.model_validate(row.state)

    def list_sessions(
        self,
        limit: int = 20,
        offset: int = 0,
        q: str | None = None,
        status: str | None = None,
    ) -> list[dict[str, Any]]:
        """Return recent sessions, optionally searched, filtered and paginated.

        Free-text search spans the session id, role and candidate fields, so it
        is applied in Python after the ordered read. Status and pagination stay
        simple and deterministic; a very large deployment should move search to
        an indexed column (noted in the README limitations).
        """
        query = select(sessions).order_by(
            sessions.c.updated_at.desc(), sessions.c.session_id
        )
        if status:
            query = query.where(sessions.c.status == status)
        with self._engine.connect() as connection:
            rows = connection.execute(query).fetchall()

        needle = (q or "").strip().lower()
        report_map: dict[str, dict[str, Any]] = {}
        session_ids = [row.session_id for row in rows]
        if session_ids:
            with self._engine.connect() as connection:
                report_rows = connection.execute(
                    select(reports.c.session_id, reports.c.report).where(
                        reports.c.session_id.in_(session_ids)
                    )
                ).fetchall()
            for report_row in report_rows:
                report_map[report_row.session_id] = report_row.report or {}

        summaries: list[dict[str, Any]] = []
        for row in rows:
            state = row.state or {}
            session = state.get("session", {}) if isinstance(state, dict) else {}
            report = report_map.get(row.session_id, {})
            summary = {
                "session_id": row.session_id,
                "job_title": row.job_title,
                "seniority": row.seniority,
                "status": row.status,
                "turns": len(state.get("history", [])),
                "max_turns": self.settings.max_turns_for(
                    len(session.get("competencies") or [])
                ),
                "score": report.get("overall_score"),
                "recommendation": report.get("recommendation"),
                "candidate_name": session.get("candidate_name", ""),
                "candidate_email": session.get("candidate_email", ""),
                "updated_at": row.updated_at.isoformat()
                if row.updated_at
                else None,
            }
            if needle:
                haystack = " ".join(
                    str(summary.get(key) or "")
                    for key in (
                        "session_id",
                        "job_title",
                        "candidate_name",
                        "candidate_email",
                    )
                ).lower()
                if needle not in haystack:
                    continue
            summaries.append(summary)
        return summaries[offset : offset + limit]

    def delete_session(self, session_id: str) -> bool:
        with self._engine.begin() as connection:
            existing = connection.execute(
                select(sessions.c.session_id).where(sessions.c.session_id == session_id)
            ).first()
            if existing is None:
                return False
            connection.execute(delete(turns).where(turns.c.session_id == session_id))
            connection.execute(delete(reports).where(reports.c.session_id == session_id))
            connection.execute(
                delete(sessions).where(sessions.c.session_id == session_id)
            )
        return True

    # ── reports ───────────────────────────────────────────────
    def save_report(self, report: InterviewReport) -> None:
        now = utcnow()
        payload = report.model_dump(mode="json")
        with self._engine.begin() as connection:
            existing = connection.execute(
                select(reports.c.session_id).where(
                    reports.c.session_id == report.session_id
                )
            ).first()
            if existing:
                connection.execute(
                    reports.update()
                    .where(reports.c.session_id == report.session_id)
                    .values(report=payload, updated_at=now)
                )
            else:
                connection.execute(
                    reports.insert().values(
                        session_id=report.session_id,
                        report=payload,
                        created_at=now,
                        updated_at=now,
                    )
                )

    def load_report(self, session_id: str) -> InterviewReport | None:
        with self._engine.connect() as connection:
            row = connection.execute(
                select(reports.c.report).where(reports.c.session_id == session_id)
            ).first()
        if row is None:
            return None
        return InterviewReport.model_validate(row.report)

    def close(self) -> None:
        self._engine.dispose()
