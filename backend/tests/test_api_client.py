"""Contract tests for the Streamlit-facing HTTP client."""

from __future__ import annotations

import httpx
import pytest

from app.ai.schemas import (
    CompetencyScore,
    InterviewReport,
    InterviewState,
    TurnLogEntry,
)
from app.core.config import Settings
from app.services.api_client import ApiError, InterviewApiClient


def _state(session) -> dict:
    return InterviewState(session=session, current_question=session.first_question).model_dump(
        mode="json"
    )


def _turn() -> dict:
    return TurnLogEntry(
        turn_number=1,
        competency="API design",
        question="How would you rate limit?",
        answer="Token bucket.",
        score=4,
        decision="advance",
        why_note="Concrete and correct.",
    ).model_dump(mode="json")


def _report(session) -> dict:
    return InterviewReport(
        session_id=session.session_id,
        job_title=session.job_title,
        seniority="mid",
        total_turns=8,
        competencies=[
            CompetencyScore(competency="API design", average=4.0, turns=2, weight=3)
        ],
        overall_score=4.0,
        summary="Strong candidate.",
        recommendation="hire",
    ).model_dump(mode="json")


def test_client_maps_endpoints_and_sends_bearer_token(session):
    seen: list[tuple[str, str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(
            (
                request.method,
                request.url.path,
                request.headers.get("authorization", ""),
            )
        )
        path = request.url.path
        if path == "/api/sessions" and request.method == "POST":
            return httpx.Response(201, json=_state(session))
        if path.endswith("/answers"):
            return httpx.Response(
                200,
                json={
                    "state": _state(session),
                    "turn": _turn(),
                    "completed": False,
                    "next_question": "Next?",
                },
            )
        if path.endswith("/report"):
            return httpx.Response(200, json=_report(session))
        if path.endswith("/report.pdf"):
            return httpx.Response(
                200,
                content=b"%PDF-1.4 test",
                headers={"content-type": "application/pdf"},
            )
        if path == "/api/health":
            return httpx.Response(200, json={"ok": True})
        return httpx.Response(404, json={"detail": "not found"})

    client = InterviewApiClient(
        base_url="http://api.test",
        token="test-token",
        settings=Settings(_env_file=None),
        transport=httpx.MockTransport(handler),
    )

    assert client.health()["ok"] is True
    state = client.create_session(
        job_title="Backend Engineer", job_description="Design APIs."
    )
    assert state.session.session_id == session.session_id

    updated, turn = client.submit_answer(session.session_id, "Token bucket.")
    assert updated.session.session_id == session.session_id
    assert turn.score == 4

    report = client.get_report(session.session_id)
    assert report.recommendation == "hire"
    assert client.get_report_pdf(session.session_id).startswith(b"%PDF-")
    client.close()

    assert all(auth == "Bearer test-token" for _, _, auth in seen)


def test_error_detail_is_surfaced():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403, json={"detail": "Not allowed to access this session"})

    client = InterviewApiClient(
        base_url="http://api.test",
        settings=Settings(_env_file=None),
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(ApiError) as excinfo:
        client.get_session("INT-X")
    assert excinfo.value.status_code == 403
    assert "Not allowed" in str(excinfo.value)
    client.close()


def test_unreachable_backend_is_wrapped():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused")

    client = InterviewApiClient(
        base_url="http://api.test",
        settings=Settings(_env_file=None),
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(ApiError) as excinfo:
        client.health()
    assert "Could not reach" in str(excinfo.value)
    client.close()
