"""End-to-end tests for the FastAPI backend."""

from __future__ import annotations

import pytest

from app.core.auth import create_access_token
from app.core.ratelimit import is_limited
from tests.api_helpers import auth_header

SESSION_BODY = {
    "job_title": "Backend Engineer",
    "job_description": "Design APIs, model data in PostgreSQL, debug incidents.",
    "seniority": "mid",
}


def test_health_reports_backend_and_rules(api_factory):
    api = api_factory()
    response = api.client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["database"] == "sqlite"
    assert body["rules"]["min_turns"] == 8


def test_create_answer_report_and_pdf(api_factory):
    api = api_factory()

    created = api.client.post("/api/sessions", json=SESSION_BODY)
    assert created.status_code == 201
    session_id = created.json()["session"]["session_id"]

    body: dict = {}
    for _ in range(12):
        response = api.client.post(
            f"/api/sessions/{session_id}/answers",
            json={"answer": "A concrete answer with trade-offs."},
        )
        assert response.status_code == 200
        body = response.json()
        if body["completed"]:
            break
    else:
        pytest.fail("interview never completed")

    assert len(body["state"]["history"]) >= 8
    assert body["turn"]["why_note"]

    report = api.client.get(f"/api/sessions/{session_id}/report")
    assert report.status_code == 200
    report_body = report.json()
    assert report_body["recommendation"] == "hire"
    assert report_body["competencies"]

    pdf = api.client.get(f"/api/sessions/{session_id}/report.pdf")
    assert pdf.status_code == 200
    assert pdf.headers["content-type"].startswith("application/pdf")
    assert pdf.content.startswith(b"%PDF-")
    assert session_id in pdf.headers["content-disposition"]

    # A completed interview cannot accept another answer.
    late = api.client.post(
        f"/api/sessions/{session_id}/answers", json={"answer": "Too late."}
    )
    assert late.status_code == 409


def test_report_before_completion_is_conflict(api_factory):
    api = api_factory()
    session_id = api.client.post("/api/sessions", json=SESSION_BODY).json()["session"]["session_id"]
    response = api.client.get(f"/api/sessions/{session_id}/report")
    assert response.status_code == 409


def test_skip_endpoint_records_no_answer_without_transcription_or_evaluation(api_factory):
    api = api_factory()
    created = api.client.post("/api/sessions", json=SESSION_BODY)
    session_id = created.json()["session"]["session_id"]

    response = api.client.post(
        f"/api/sessions/{session_id}/answers",
        json={"skip": True},
    )

    assert response.status_code == 200
    turn = response.json()["turn"]
    assert turn["answer"] == "I don't know"
    assert turn["no_answer"] is True
    assert turn["off_topic"] is False
    assert turn["score"] == 1


def test_unknown_session_is_404(api_factory):
    api = api_factory()
    assert api.client.get("/api/sessions/INT-NOPE").status_code == 404


def test_provider_failure_returns_friendly_message(api_factory, monkeypatch):
    from app.ai.interviewer import InterviewError

    api = api_factory()
    created = api.client.post("/api/sessions", json=SESSION_BODY)
    session_id = created.json()["session"]["session_id"]

    def boom(state, answer, *, skip=False):
        raise InterviewError(
            "All configured LLM providers failed (anthropic: credit balance is too "
            "low; groq: 429; gemini: 503; mistral: 402)"
        )

    monkeypatch.setattr(api.engine, "submit_answer", boom)
    response = api.client.post(
        f"/api/sessions/{session_id}/answers", json={"answer": "A real answer."}
    )
    assert response.status_code == 502
    detail = response.json()["detail"]
    assert detail == {
        "message": "We couldn't evaluate your answer. Please retry.",
        "code": "evaluation_failed",
    }
    assert "anthropic" not in str(detail).lower()
    assert "402" not in str(detail)


def test_authentication_is_required_when_enabled(api_factory):
    api = api_factory(auth_disabled=False)
    assert api.client.get("/api/sessions").status_code == 401
    assert api.client.post("/api/sessions", json=SESSION_BODY).status_code == 401
    assert api.client.get("/api/sessions/INT-X").status_code == 401


def test_candidates_can_only_reach_their_own_session(api_factory):
    api = api_factory(auth_disabled=False)
    admin = auth_header(
        create_access_token(subject="manager", role="admin", settings=api.settings)
    )

    first = api.client.post("/api/sessions", json=SESSION_BODY, headers=admin)
    second = api.client.post("/api/sessions", json=SESSION_BODY, headers=admin)
    assert first.status_code == 201 and second.status_code == 201
    first_id = first.json()["session"]["session_id"]
    second_id = second.json()["session"]["session_id"]

    candidate = auth_header(
        create_access_token(
            subject="candidate",
            role="candidate",
            session_id=first_id,
            settings=api.settings,
        )
    )
    assert api.client.get(f"/api/sessions/{first_id}", headers=candidate).status_code == 200
    assert api.client.get(f"/api/sessions/{second_id}", headers=candidate).status_code == 403

    # Candidates cannot create, list or delete interviews.
    assert (
        api.client.post("/api/sessions", json=SESSION_BODY, headers=candidate).status_code
        == 403
    )
    assert api.client.get("/api/sessions", headers=candidate).status_code == 403
    assert (
        api.client.delete(f"/api/sessions/{first_id}", headers=candidate).status_code
        == 403
    )


def test_expired_and_tampered_tokens_are_rejected(api_factory):
    api = api_factory(auth_disabled=False)
    expired = auth_header(
        create_access_token(
            subject="manager",
            role="admin",
            expires_minutes=-1,
            settings=api.settings,
        )
    )
    assert api.client.get("/api/sessions", headers=expired).status_code == 401

    tampered = auth_header("not-a-real-token")
    assert api.client.get("/api/sessions", headers=tampered).status_code == 401


def test_admin_can_create_and_delete(api_factory):
    api = api_factory(auth_disabled=False)
    admin = auth_header(
        create_access_token(subject="manager", role="admin", settings=api.settings)
    )
    created = api.client.post("/api/sessions", json=SESSION_BODY, headers=admin)
    assert created.status_code == 201
    session_id = created.json()["session"]["session_id"]

    listed = api.client.get("/api/sessions", headers=admin)
    assert listed.status_code == 200
    assert listed.json()[0]["session_id"] == session_id

    deleted = api.client.delete(f"/api/sessions/{session_id}", headers=admin)
    assert deleted.status_code == 204
    assert api.client.get(f"/api/sessions/{session_id}", headers=admin).status_code == 404


def test_rate_limit_returns_429_with_retry_after(api_factory):
    api = api_factory(rate_limit_per_minute=2, rate_limit_window_seconds=30)

    assert api.client.post("/api/sessions", json=SESSION_BODY).status_code == 201
    assert api.client.post("/api/sessions", json=SESSION_BODY).status_code == 201

    limited = api.client.post("/api/sessions", json=SESSION_BODY)
    assert limited.status_code == 429
    assert limited.headers["retry-after"] == "30"
    assert "Too many requests" in limited.json()["detail"]


def test_start_and_transcribe_paths_are_rate_limited():
    assert is_limited("POST", "/api/sessions/INT-1/start") is True
    assert is_limited("POST", "/api/sessions/INT-1/transcribe") is True
    assert is_limited("GET", "/api/sessions/INT-1") is False
