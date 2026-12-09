"""Profile mirroring stays best effort and never blocks requests."""

from __future__ import annotations

from app.core.config import Settings
from app.db.profiles import _provider_of, record_login


def test_provider_comes_from_app_metadata():
    assert _provider_of({"app_metadata": {"provider": "google"}}) == "google"
    assert _provider_of({"app_metadata": {"provider": "email"}}) == "email"


def test_provider_defaults_to_email():
    assert _provider_of({}) == "email"
    assert _provider_of({"app_metadata": "not-a-dict"}) == "email"


def test_record_login_is_a_noop_without_a_configured_database():
    settings = Settings(_env_file=None, database_url="")
    # Must not raise even with a user and no repository.
    record_login(
        {"user_id": "user-1", "email": "user@example.com"},
        settings=settings,
        repository=None,
    )


def test_record_login_ignores_missing_user():
    settings = Settings(
        _env_file=None,
        database_url="postgresql://user:pass@localhost:5432/interviews",
    )
    record_login(None, settings=settings, repository=object())
