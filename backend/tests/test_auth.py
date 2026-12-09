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
