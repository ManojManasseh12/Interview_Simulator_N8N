"""Configuration invariants required by the brief."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import Settings, normalize_database_url


def _settings(**overrides) -> Settings:
    # Ignore the developer's local .env so these assertions are deterministic.
    return Settings(_env_file=None, **overrides)


def test_claude_is_the_first_default_provider():
    settings = _settings(
        anthropic_api_key="sk-ant-test",
        groq_api_key="gsk-test",
    )
    assert settings.configured_llm_providers[0] == "anthropic"


def test_legacy_claude_api_key_alias_is_accepted():
    settings = _settings(claude_api_key="sk-ant-legacy")
    assert settings.has_claude_key is True
    assert "anthropic" in settings.configured_llm_providers


def test_placeholder_claude_key_is_not_treated_as_configured():
    settings = _settings(anthropic_api_key="sk-ant-xxxxxxxx")
    assert settings.has_claude_key is False
    assert "anthropic" not in settings.configured_llm_providers


def test_unconfigured_providers_are_skipped():
    settings = _settings(
        llm_provider_order="anthropic,groq,gemini",
        groq_api_key="gsk-test",
    )
    assert settings.configured_llm_providers == ("groq",)


def test_supabase_url_uses_psycopg_driver_and_tls():
    raw = (
        "postgresql://postgres.ref:pw@aws-0-eu-west-3.pooler.supabase.com:5432/postgres"
    )
    url = normalize_database_url(raw)
    assert url.startswith("postgresql+psycopg://")
    assert "sslmode=require" in url


def test_plain_postgres_url_gets_driver_but_not_tls():
    url = normalize_database_url("postgresql://user:pass@localhost:5432/interviews")
    assert url == "postgresql+psycopg://user:pass@localhost:5432/interviews"


def test_supabase_url_does_not_duplicate_sslmode():
    raw = (
        "postgresql://postgres.ref:pw@aws-0-eu-west-3.pooler.supabase.com:5432/postgres"
        "?sslmode=require"
    )
    assert normalize_database_url(raw).count("sslmode=") == 1


def test_database_url_configured_ignores_placeholders():
    assert _settings(database_url="").database_url_configured is False
    placeholder = (
        "postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432"
        "/postgres?sslmode=require"
    )
    assert _settings(database_url=placeholder).database_url_configured is False
    real = (
        "postgresql://postgres.ref:pw@aws-0-eu-west-3.pooler.supabase.com:5432/postgres"
    )
    assert _settings(database_url=real).database_url_configured is True


def test_database_url_effective_falls_back_to_sqlite(tmp_path):
    settings = _settings(
        database_url="", session_db_path=str(tmp_path / "interviews.sqlite")
    )
    assert settings.database_url_effective.startswith("sqlite:///")


def test_postgres_dsn_removes_sqlalchemy_driver_suffix():
    settings = _settings(
        database_url=(
            "postgresql://postgres.ref:pw@aws-0-eu-west-3.pooler.supabase.com:5432/postgres"
        )
    )
    assert settings.postgres_dsn.startswith("postgresql://")
    assert "+psycopg" not in settings.postgres_dsn


def test_checkpoint_backend_accepts_postgres():
    settings = _settings(langgraph_checkpoint_backend="postgres")
    assert settings.langgraph_checkpoint_backend == "postgres"


def test_supabase_auth_is_off_by_default():
    settings = _settings()
    assert settings.auth_enabled is False
    assert settings.auth_issuer.endswith("/auth/v1")


def test_supabase_auth_enables_on_a_real_jwks_url():
    settings = _settings(
        supabase_auth_url="https://demo.supabase.co",
        supabase_auth_jwks_url=(
            "https://demo.supabase.co/auth/v1/.well-known/jwks.json"
        ),
    )
    assert settings.auth_enabled is True
    assert settings.auth_issuer == "https://demo.supabase.co/auth/v1"


def test_supabase_auth_ignores_template_values():
    settings = _settings(
        supabase_auth_url="https://<project-ref>.supabase.co",
        supabase_auth_jwks_url=(
            "https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json"
        ),
    )
    assert settings.auth_enabled is False


def test_auth_issuer_is_derived_from_jwks_when_url_is_missing():
    settings = _settings(
        supabase_auth_url="",
        supabase_auth_jwks_url=(
            "https://demo.supabase.co/auth/v1/.well-known/jwks.json"
        ),
    )
    assert settings.auth_issuer == "https://demo.supabase.co/auth/v1"


def test_production_rejects_disabled_auth():
    with pytest.raises(ValidationError, match="AUTH_DISABLED"):
        _settings(
            app_env="production",
            auth_disabled=True,
            jwt_secret="a" * 48,
        )


def test_production_rejects_the_default_jwt_secret():
    with pytest.raises(ValidationError, match="JWT_SECRET"):
        _settings(
            app_env="production",
            auth_disabled=False,
        )


def test_production_rejects_a_short_jwt_secret():
    with pytest.raises(ValidationError, match="JWT_SECRET"):
        _settings(
            app_env="production",
            auth_disabled=False,
            jwt_secret="too-short",
        )


def test_production_accepts_hardened_auth():
    settings = _settings(
        app_env="production",
        auth_disabled=False,
        jwt_secret="a" * 48,
    )
    assert settings.is_production is True


def test_development_keeps_local_auth_defaults():
    settings = _settings()
    assert settings.is_production is False
    assert settings.auth_disabled is True


def test_max_turns_setting_raises_the_turn_budget():
    settings = _settings(max_turns=14)
    assert settings.max_turns_for(4) == 14
    assert settings.max_turns_for(8) == 16
