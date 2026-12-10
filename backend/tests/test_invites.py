"""Invite flow: n8n creates an invite, the candidate starts it."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.core.auth import create_access_token
from tests.api_helpers import auth_header

INVITE = {
    "job_title": "Backend Engineer",
    "job_description": "Design APIs, model data in PostgreSQL, debug incidents.",
    "seniority": "mid",
    "candidate_name": "Ada Lovelace",
    "candidate_email": "ada@example.com",
}

TOKEN = "test-service-token"
SERVICE = {"X-Service-Token": TOKEN}


def _api(api_factory, **overrides):
    defaults = {
        "service_api_token": TOKEN,
        "frontend_base_url": "http://localhost:3000",
        "invite_expiry_days": 7,
    }
    defaults.update(overrides)
    return api_factory(**defaults)


def _create_invite(api, headers=SERVICE):
    return api.client.post("/api/invites", json=INVITE, headers=headers)


def test_invite_requires_the_service_token(api_factory):
    api = _api(api_factory)
    assert api.client.post("/api/invites", json=INVITE).status_code == 403
    assert (
        api.client.post(
            "/api/invites", json=INVITE, headers={"X-Service-Token": "wrong"}
        ).status_code
        == 403
    )


def test_invite_is_deferred_and_returns_a_link(api_factory):
    api = _api(api_factory)
    response = _create_invite(api)
    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "invited"
    assert body["candidate_email"] == "ada@example.com"
    assert body["session_id"] in body["invite_url"]

    state = api.repository.load_state(body["session_id"])
    assert state is not None
    assert state.session.status == "invited"
    # No LLM call happens at invite time; the opening question is deferred.
    assert state.current_question == ""
    assert [c.name for c in state.session.competencies] == ["General"]


def test_candidate_starts_the_invited_interview(api_factory):
    api = _api(api_factory)
    invite = _create_invite(api).json()
    session_id = invite["session_id"]

    candidate = auth_header(
        create_access_token(
            subject="ada",
            role="candidate",
            email="ada@example.com",
            settings=api.settings,
        )
    )
    profile = {
        "current_role": "Backend Engineer",
        "years_experience": 5,
        "key_skills": ["Python", "Postgres"],
        "bio": "I build APIs and debug incidents.",
        "consent": True,
    }
    response = api.client.post(
        f"/api/sessions/{session_id}/start", json=profile, headers=candidate
    )
    assert response.status_code == 200
    state = response.json()
    assert state["session"]["status"] == "in_progress"
    assert state["current_question"]
    assert state["session"]["candidate_profile"]["current_role"] == "Backend Engineer"

    # The profile is now part of the persisted session.
    stored = api.repository.load_state(session_id)
    assert stored is not None
    assert stored.session.candidate_profile is not None
    assert stored.session.candidate_profile.consent is True


def test_consent_is_required_to_start(api_factory):
    api = _api(api_factory)
    session_id = _create_invite(api).json()["session_id"]
    profile = {"current_role": "Engineer", "consent": False}
    response = api.client.post(f"/api/sessions/{session_id}/start", json=profile)
    assert response.status_code == 400


def test_email_matching_scopes_a_candidate_to_their_session(api_factory):
    api = _api(api_factory, auth_disabled=False)
    session_id = _create_invite(api).json()["session_id"]

    owner = auth_header(
        create_access_token(
            subject="ada",
            role="candidate",
            email="ada@example.com",
            settings=api.settings,
        )
    )
    stranger = auth_header(
        create_access_token(
            subject="eve",
            role="candidate",
            email="eve@example.com",
            settings=api.settings,
        )
    )

    assert api.client.get(f"/api/sessions/{session_id}", headers=owner).status_code == 200
    assert api.client.get(f"/api/sessions/{session_id}", headers=stranger).status_code == 403
    assert api.client.get("/api/sessions", headers=owner).status_code == 403
    assert (
        api.client.post("/api/sessions", json=INVITE, headers=owner).status_code == 403
    )

    me = api.client.get("/api/me", headers=owner).json()
    assert me["role"] == "candidate"
    assert me["session_id"] == session_id


def test_expired_invite_cannot_start(api_factory):
    api = _api(api_factory)
    state = api.engine.create_invited_session(
        job_title=INVITE["job_title"],
        job_description=INVITE["job_description"],
        candidate_email=INVITE["candidate_email"],
        expires_at=datetime.now(timezone.utc) - timedelta(days=1),
    )
    api.repository.save_state(state)

    response = api.client.post(
        f"/api/sessions/{state.session.session_id}/start",
        json={"current_role": "Engineer", "consent": True},
    )
    assert response.status_code == 410


def test_completion_triggers_the_n8n_notification(api_factory, monkeypatch):
    api = _api(api_factory, n8n_base_url="https://n8n.example.com")
    session_id = _create_invite(api).json()["session_id"]

    calls: list[dict] = []

    class FakeN8NClient:
        def __init__(self, settings=None, http=None) -> None:
            pass

        def notify_completion(self, **payload) -> dict:
            calls.append(payload)
            return {}

    monkeypatch.setattr(
        "app.api.routes.sessions.N8NClient", FakeN8NClient, raising=True
    )

    start = api.client.post(
        f"/api/sessions/{session_id}/start",
        json={"current_role": "Engineer", "consent": True},
    )
    assert start.status_code == 200

    for _ in range(12):
        response = api.client.post(
            f"/api/sessions/{session_id}/answers",
            json={"answer": "A concrete answer with trade-offs."},
        )
        assert response.status_code == 200
        if response.json()["completed"]:
            break
    else:
        raise AssertionError("interview never completed")

    assert len(calls) == 1
    assert calls[0]["session_id"] == session_id
    assert calls[0]["candidate_email"] == "ada@example.com"
    assert session_id in calls[0]["report_url"]
