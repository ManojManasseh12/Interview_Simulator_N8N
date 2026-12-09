"""Configuration invariants required by the brief."""

from __future__ import annotations

from app.core.config import Settings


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
