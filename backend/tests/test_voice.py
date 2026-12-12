"""Tests for optional voice input (speech-to-text).

The interview engine is never involved here: voice only converts a short audio
clip into the same answer text a candidate would otherwise type.
"""

from __future__ import annotations

from unittest.mock import Mock

import pytest

from app.api.routes import sessions
from app.core.auth import create_access_token
from app.core.config import Settings
from app.services import voice
from app.services.voice import (
    Transcription,
    VoiceClient,
    VoiceError,
)
from tests.api_helpers import auth_header

SESSION_BODY = {
    "job_title": "Backend Engineer",
    "job_description": "Design APIs, model data in PostgreSQL, debug incidents.",
    "seniority": "mid",
}

AUDIO = b"fake-webm-audio-bytes"


class FakeVoiceClient:
    """Stand-in provider so tests never touch the network."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings

    def transcribe(self, audio, content_type, *, duration_ms=None):
        assert audio == AUDIO
        return Transcription(text="I would use a token bucket.", provider="fake")


def _new_session(api) -> str:
    created = api.client.post("/api/sessions", json=SESSION_BODY)
    assert created.status_code == 201
    return created.json()["session"]["session_id"]


def _complete(api, session_id: str) -> None:
    for _ in range(12):
        response = api.client.post(
            f"/api/sessions/{session_id}/answers",
            json={"answer": "A concrete answer with trade-offs."},
        )
        assert response.status_code == 200
        if response.json()["completed"]:
            return
    pytest.fail("interview never completed")


def test_transcribe_returns_text(api_factory, monkeypatch):
    monkeypatch.setattr(sessions, "VoiceClient", FakeVoiceClient)
    api = api_factory()
    session_id = _new_session(api)

    response = api.client.post(
        f"/api/sessions/{session_id}/transcribe",
        files={"audio": ("answer.webm", AUDIO, "audio/webm")},
        data={"duration_ms": "4200"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "text": "I would use a token bucket.",
        "provider": "fake",
    }


def test_transcribe_requires_authentication(api_factory):
    api = api_factory(auth_disabled=False)
    response = api.client.post(
        "/api/sessions/INT-ANY/transcribe",
        files={"audio": ("answer.webm", AUDIO, "audio/webm")},
    )
    assert response.status_code == 401


def test_transcribe_is_scoped_to_own_session(api_factory):
    api = api_factory(auth_disabled=False)
    admin = auth_header(
        create_access_token(subject="manager", role="admin", settings=api.settings)
    )
    first = api.client.post("/api/sessions", json=SESSION_BODY, headers=admin).json()
    second = api.client.post("/api/sessions", json=SESSION_BODY, headers=admin).json()
    candidate = auth_header(
        create_access_token(
            subject="candidate",
            role="candidate",
            session_id=first["session"]["session_id"],
            settings=api.settings,
        )
    )

    allowed = api.client.post(
        f"/api/sessions/{first['session']['session_id']}/transcribe",
        files={"audio": ("answer.webm", AUDIO, "audio/webm")},
        headers=candidate,
    )
    # No provider is configured in the test env, so this is the friendly 502,
    # not an authorization failure.
    assert allowed.status_code == 502

    denied = api.client.post(
        f"/api/sessions/{second['session']['session_id']}/transcribe",
        files={"audio": ("answer.webm", AUDIO, "audio/webm")},
        headers=candidate,
    )
    assert denied.status_code == 403


def test_transcribe_rejects_large_audio(api_factory):
    api = api_factory(voice_max_bytes=1024)
    session_id = _new_session(api)

    response = api.client.post(
        f"/api/sessions/{session_id}/transcribe",
        files={"audio": ("answer.webm", b"x" * 2048, "audio/webm")},
    )
    assert response.status_code == 413


def test_transcribe_rejects_oversize_before_calling_a_provider(
    api_factory, monkeypatch
):
    api = api_factory(voice_max_bytes=1024, groq_api_key="test-groq")
    session_id = _new_session(api)
    calls = []

    def provider_post(url, **kwargs):
        calls.append(url)
        raise AssertionError("provider must not be called for oversize audio")

    monkeypatch.setattr(voice.requests, "post", provider_post)

    response = api.client.post(
        f"/api/sessions/{session_id}/transcribe",
        files={"audio": ("answer.webm", b"x" * 2048, "audio/webm")},
    )

    assert response.status_code == 413
    assert calls == []


def test_transcribe_rejects_unsupported_type(api_factory):
    api = api_factory()
    session_id = _new_session(api)

    response = api.client.post(
        f"/api/sessions/{session_id}/transcribe",
        files={"audio": ("answer.txt", AUDIO, "text/plain")},
    )
    assert response.status_code == 415


def test_transcribe_rejects_empty_audio(api_factory):
    api = api_factory()
    session_id = _new_session(api)

    response = api.client.post(
        f"/api/sessions/{session_id}/transcribe",
        files={"audio": ("answer.webm", b"", "audio/webm")},
    )
    assert response.status_code == 422


def test_transcribe_rejects_too_long(api_factory):
    api = api_factory(voice_max_seconds=120)
    session_id = _new_session(api)

    response = api.client.post(
        f"/api/sessions/{session_id}/transcribe",
        files={"audio": ("answer.webm", AUDIO, "audio/webm")},
        data={"duration_ms": str(121_000)},
    )
    assert response.status_code == 422


def test_transcribe_rejects_completed_session(api_factory, monkeypatch):
    monkeypatch.setattr(sessions, "VoiceClient", FakeVoiceClient)
    api = api_factory()
    session_id = _new_session(api)
    _complete(api, session_id)

    response = api.client.post(
        f"/api/sessions/{session_id}/transcribe",
        files={"audio": ("answer.webm", AUDIO, "audio/webm")},
    )
    assert response.status_code == 409


def test_transcribe_without_provider_is_friendly(api_factory):
    api = api_factory()
    session_id = _new_session(api)

    response = api.client.post(
        f"/api/sessions/{session_id}/transcribe",
        files={"audio": ("answer.webm", AUDIO, "audio/webm")},
    )
    assert response.status_code == 502
    detail = response.json()["detail"]
    assert detail == "We couldn't transcribe that. Please type it or retry."
    assert "groq" not in detail.lower()


def test_voice_client_falls_back_to_next_provider(monkeypatch):
    settings = Settings(
        _env_file=None,
        groq_api_key="test-groq",
        openai_api_key="test-openai",
        voice_provider_order="groq,openai",
    )
    client = VoiceClient(settings=settings)

    def failing_groq(audio: bytes, content_type: str) -> str:
        raise VoiceError("simulated rate limit")

    monkeypatch.setattr(client, "_groq", failing_groq)
    monkeypatch.setattr(
        client, "_openai", lambda audio, content_type: "  a spoken answer  "
    )

    result = client.transcribe(AUDIO, "audio/webm;codecs=opus")
    assert result.provider == "openai"
    assert result.text == "a spoken answer"


def test_stt_provider_order_is_configurable_from_environment(monkeypatch):
    monkeypatch.setenv("VOICE_PROVIDER_ORDER", "openai,groq")
    settings = Settings(
        _env_file=None,
        groq_api_key="test-groq",
        openai_api_key="test-openai",
    )

    assert settings.configured_stt_providers == ("openai", "groq")


def test_voice_client_falls_back_after_rate_limit_without_retry(monkeypatch):
    settings = Settings(
        _env_file=None,
        groq_api_key="test-groq",
        openai_api_key="test-openai",
        voice_provider_order="groq,openai",
    )
    client = VoiceClient(settings=settings)
    calls = []

    def fake_post(url, **kwargs):
        calls.append(url)
        if url == voice._GROQ_URL:
            return Mock(status_code=429, text="rate limit")
        return Mock(
            status_code=200,
            json=Mock(return_value={"text": "a spoken answer"}),
        )

    monkeypatch.setattr(voice.requests, "post", fake_post)

    result = client.transcribe(AUDIO, "audio/webm")

    assert result.provider == "openai"
    assert result.text == "a spoken answer"
    assert calls == [voice._GROQ_URL, voice._OPENAI_URL]


def test_transcribe_returns_friendly_rate_limit_when_all_providers_limit(
    api_factory, monkeypatch
):
    api = api_factory(
        groq_api_key="test-groq",
        openai_api_key="test-openai",
        voice_provider_order="groq,openai",
    )
    session_id = _new_session(api)
    calls = []

    def rate_limited_post(url, **kwargs):
        calls.append(url)
        return Mock(status_code=429, text="provider quota details")

    monkeypatch.setattr(voice.requests, "post", rate_limited_post)

    response = api.client.post(
        f"/api/sessions/{session_id}/transcribe",
        files={"audio": ("answer.webm", AUDIO, "audio/webm")},
    )

    assert response.status_code == 429
    assert response.json()["detail"] == (
        "Transcription is rate-limited right now. Please wait and try again, "
        "or type your answer."
    )
    assert "provider quota details" not in response.text
    assert calls == [voice._GROQ_URL, voice._OPENAI_URL]


def test_transcribe_endpoint_rate_limits_repeated_provider_calls(
    api_factory, monkeypatch
):
    api = api_factory(
        rate_limit_per_minute=1,
        rate_limit_window_seconds=30,
        groq_api_key="test-groq",
        voice_provider_order="groq",
    )
    session_id = _new_session(api)
    calls = []

    def unavailable_post(url, **kwargs):
        calls.append(url)
        return Mock(status_code=503, text="provider unavailable")

    monkeypatch.setattr(voice.requests, "post", unavailable_post)

    first = api.client.post(
        f"/api/sessions/{session_id}/transcribe",
        files={"audio": ("answer.webm", AUDIO, "audio/webm")},
    )
    second = api.client.post(
        f"/api/sessions/{session_id}/transcribe",
        files={"audio": ("answer.webm", AUDIO, "audio/webm")},
    )

    assert first.status_code == 502
    assert second.status_code == 429
    assert second.headers["retry-after"] == "30"
    assert calls == [voice._GROQ_URL]


def test_voice_client_reports_no_configured_provider():
    settings = Settings(_env_file=None, groq_api_key="", openai_api_key="")
    with pytest.raises(VoiceError):
        VoiceClient(settings=settings).transcribe(AUDIO, "audio/webm")
