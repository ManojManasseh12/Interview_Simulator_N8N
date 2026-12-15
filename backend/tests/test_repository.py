"""Tests for durable SQLite/Postgres repository behaviour."""

from __future__ import annotations

from app.ai.schemas import CompetencyScore, InterviewReport
from app.core.config import Settings, normalize_database_url
from app.db.repository import InterviewRepository
from tests.conftest import make_entry


def _repo(tmp_path) -> InterviewRepository:
    settings = Settings(
        _env_file=None,
        session_db_path=str(tmp_path / "interviews.sqlite"),
        langgraph_checkpoint_backend="memory",
    )
    return InterviewRepository(settings=settings)


def _report(session_id: str) -> InterviewReport:
    return InterviewReport(
        session_id=session_id,
        job_title="Backend Engineer",
        seniority="mid",
        total_turns=2,
        competencies=[
            CompetencyScore(competency="API design", average=3.5, turns=2, weight=3)
        ],
        overall_score=3.5,
        summary="Solid.",
        recommendation="maybe",
        strengths=["API design"],
        gaps=["Depth"],
    )


def test_state_roundtrip_and_history(tmp_path, state):
    state.history = [
        make_entry(1, "API design", 2, "probe"),
        make_entry(2, "API design", 4, "advance"),
    ]
    repo = _repo(tmp_path)
    repo.save_state(state)

    loaded = repo.load_state(state.session.session_id)
    assert loaded is not None
    assert loaded.session.job_title == state.session.job_title
    assert len(loaded.history) == 2
    assert loaded.history[0].score == 2

    summaries = repo.list_sessions()
    assert summaries[0]["turns"] == 2
    assert summaries[0]["status"] == "in_progress"
    repo.close()


def test_saving_twice_updates_turns_instead_of_duplicating(tmp_path, state):
    state.history = [make_entry(1, "API design", 2, "probe")]
    repo = _repo(tmp_path)
    repo.save_state(state)
    state.history[0].score = 4
    repo.save_state(state)

    rows = repo.list_sessions()
    assert rows[0]["turns"] == 1
    assert repo.load_state(state.session.session_id).history[0].score == 4
    repo.close()


def test_list_sessions_searches_filters_and_paginates(tmp_path, state):
    repo = _repo(tmp_path)
    rows = [
        ("INT-A", "Backend Engineer", "in_progress", "Ada Lovelace"),
        ("INT-B", "Data Engineer", "invited", "Grace Hopper"),
        ("INT-C", "Frontend Engineer", "complete", "Linus Torvalds"),
    ]
    for session_id, title, status, name in rows:
        copy = state.model_copy(deep=True)
        copy.session.session_id = session_id
        copy.session.job_title = title
        copy.session.status = status
        copy.session.candidate_name = name
        copy.session.candidate_email = f"{name.split()[0].lower()}@example.com"
        repo.save_state(copy)

    assert {row["session_id"] for row in repo.list_sessions()} == {
        "INT-A",
        "INT-B",
        "INT-C",
    }
    assert [row["session_id"] for row in repo.list_sessions(q="data")] == ["INT-B"]
    assert [row["session_id"] for row in repo.list_sessions(q="hopper")] == ["INT-B"]
    assert [
        row["session_id"] for row in repo.list_sessions(status="complete")
    ] == ["INT-C"]

    ordered = [row["session_id"] for row in repo.list_sessions()]
    page = repo.list_sessions(limit=1, offset=1)
    assert [row["session_id"] for row in page] == [ordered[1]]
    repo.close()


def test_report_roundtrip_and_delete(tmp_path, state):
    state.completed = True
    repo = _repo(tmp_path)
    repo.save_state(state)
    report = _report(state.session.session_id)
    repo.save_report(report)

    loaded = repo.load_report(state.session.session_id)
    assert loaded is not None
    assert loaded.overall_score == 3.5
    assert loaded.recommendation == "maybe"

    assert repo.delete_session(state.session.session_id) is True
    assert repo.load_state(state.session.session_id) is None
    assert repo.load_report(state.session.session_id) is None
    repo.close()


def test_unknown_session_returns_none(tmp_path):
    repo = _repo(tmp_path)
    assert repo.load_state("INT-NOPE") is None
    assert repo.load_report("INT-NOPE") is None
    repo.close()


def test_repository_reports_sqlite_backend(tmp_path):
    repo = _repo(tmp_path)
    assert repo.backend_name == "sqlite"
    assert repo.database_url.startswith("sqlite:///")


def test_postgres_engine_uses_psycopg_driver():
    url = normalize_database_url(
        "postgresql://user:pass@localhost:5432/interviews"
    )
    engine = InterviewRepository._create_engine(url)
    try:
        assert engine.url.drivername == "postgresql+psycopg"
    finally:
        engine.dispose()
