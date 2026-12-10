"""Supabase Auth wiring without network access."""

from __future__ import annotations

from app.core.config import Settings

SUPABASE_AUTH = {
    "supabase_auth_url": "https://demo.supabase.co",
    "supabase_auth_jwks_url": (
        "https://demo.supabase.co/auth/v1/.well-known/jwks.json"
    ),
}


def _settings(**overrides) -> Settings:
    return Settings(_env_file=None, **overrides)


def test_supabase_mode_rejects_requests_without_a_bearer(api_factory):
    api = api_factory(auth_disabled=True, **SUPABASE_AUTH)
    response = api.client.get("/api/sessions")
    assert response.status_code == 401
    assert response.headers.get("www-authenticate") == "Bearer"


def test_supabase_mode_rejects_a_non_bearer_scheme(api_factory):
    api = api_factory(auth_disabled=True, **SUPABASE_AUTH)
    response = api.client.get(
        "/api/sessions", headers={"Authorization": "Basic abc"}
    )
    assert response.status_code == 401


def test_health_reports_supabase_auth_mode(api_factory):
    api = api_factory(auth_disabled=True, **SUPABASE_AUTH)
    body = api.client.get("/api/health").json()
    assert body["auth"] == "supabase"


def test_health_reports_disabled_auth_mode(api_factory):
    api = api_factory()
    body = api.client.get("/api/health").json()
    assert body["auth"] == "disabled"


def test_local_jwt_mode_is_reported_separately(api_factory):
    api = api_factory(auth_disabled=False)
    body = api.client.get("/api/health").json()
    assert body["auth"] == "jwt"


def _fake_claims(monkeypatch, **claims):
    base = {
        "sub": "user-1",
        "role": "authenticated",
        "app_metadata": {"provider": "email"},
    }
    base.update(claims)
    monkeypatch.setattr(
        "app.core.auth._decode_supabase_token",
        lambda token, settings: base,
        raising=True,
    )


def test_verified_user_defaults_to_candidate(api_factory, monkeypatch):
    api = api_factory(
        auth_disabled=True, admin_emails="boss@example.com", **SUPABASE_AUTH
    )
    _fake_claims(monkeypatch, email="someone@example.com")

    me = api.client.get("/api/me", headers={"Authorization": "Bearer x"})
    assert me.status_code == 200
    assert me.json()["role"] == "candidate"
    # A candidate must not reach the hiring-manager endpoints.
    assert (
        api.client.get("/api/sessions", headers={"Authorization": "Bearer x"}).status_code
        == 403
    )


def test_admin_email_gets_the_manager_role(api_factory, monkeypatch):
    api = api_factory(
        auth_disabled=True, admin_emails="boss@example.com", **SUPABASE_AUTH
    )
    _fake_claims(monkeypatch, email="boss@example.com")

    assert (
        api.client.get("/api/sessions", headers={"Authorization": "Bearer x"}).status_code
        == 200
    )


def test_signed_app_metadata_role_wins(api_factory, monkeypatch):
    api = api_factory(
        auth_disabled=True, admin_emails="boss@example.com", **SUPABASE_AUTH
    )
    _fake_claims(
        monkeypatch,
        email="contractor@example.com",
        app_metadata={"provider": "email", "role": "admin"},
    )
    assert (
        api.client.get("/api/sessions", headers={"Authorization": "Bearer x"}).status_code
        == 200
    )


def test_candidate_claim_carries_its_session(api_factory, monkeypatch):
    api = api_factory(auth_disabled=True, **SUPABASE_AUTH)
    _fake_claims(
        monkeypatch,
        email="candidate@example.com",
        app_metadata={
            "provider": "email",
            "role": "candidate",
            "session_id": "INT-ABC123",
        },
    )
    me = api.client.get("/api/me", headers={"Authorization": "Bearer x"}).json()
    assert me["role"] == "candidate"
    assert me["session_id"] == "INT-ABC123"
