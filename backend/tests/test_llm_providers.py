"""Tests for LLM provider selection and transport fallback."""

from __future__ import annotations

import inspect

import pytest

from app.ai.llm import LLMClient, LLMError
from app.core.config import Settings


class FakeResponse:
    def __init__(self, status_code: int, data: dict):
        self.status_code = status_code
        self.ok = status_code < 400
        self.data = data

    def json(self):
        return self.data


def test_falls_back_to_gemini_when_groq_fails(monkeypatch):
    settings = Settings(
        groq_api_key="groq-test-key",
        gemini_api_key="gemini-test-key",
        llm_provider_order="groq,gemini",
    )
    requests_seen = []

    def fake_post(url, **kwargs):
        requests_seen.append((url, kwargs))
        if "groq.com" in url:
            return FakeResponse(429, {})
        return FakeResponse(
            200,
            {"candidates": [{"content": {"parts": [{"text": '{"ok": true}'}]}}]},
        )

    monkeypatch.setattr("app.ai.llm.requests.post", fake_post)
    client = LLMClient(settings)

    assert client.json_object(
        system="Return JSON.",
        messages=[{"role": "user", "content": "ping"}],
    ) == {"ok": True}
    assert [url for url, _ in requests_seen] == [
        "https://api.groq.com/openai/v1/chat/completions",
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent",
    ]
    gemini_request = requests_seen[1][1]
    assert gemini_request["headers"]["x-goog-api-key"] == "gemini-test-key"
    assert gemini_request["json"]["systemInstruction"]["parts"][0]["text"] == "Return JSON."


def test_permanent_provider_failure_is_disabled_for_worker_lifetime(monkeypatch):
    settings = Settings(
        groq_api_key="groq-test-key",
        gemini_api_key="gemini-test-key",
        llm_provider_order="groq,gemini",
    )
    requests_seen = []

    def fake_post(url, **kwargs):
        requests_seen.append(url)
        if "groq.com" in url:
            return FakeResponse(410, {})
        return FakeResponse(
            200,
            {"candidates": [{"content": {"parts": [{"text": '{"ok": true}'}]}}]},
        )

    monkeypatch.setattr("app.ai.llm.requests.post", fake_post)
    client = LLMClient(settings)
    messages = [{"role": "user", "content": "ping"}]

    assert client.json_object(system="Return JSON.", messages=messages) == {"ok": True}
    assert client.json_object(system="Return JSON.", messages=messages) == {"ok": True}
    assert client._disabled_providers == {"groq"}
    assert sum("groq.com" in url for url in requests_seen) == 1


def test_openai_compatible_provider_sends_expected_chat_request(monkeypatch):
    settings = Settings(
        mistral_api_key="mistral-test-key",
        mistral_model="mistral-test-model",
        llm_provider_order="mistral",
    )
    request = {}

    def fake_post(url, **kwargs):
        request.update(url=url, **kwargs)
        return FakeResponse(
            200,
            {"choices": [{"message": {"content": "answer"}}]},
        )

    monkeypatch.setattr("app.ai.llm.requests.post", fake_post)
    client = LLMClient(settings)

    assert client.text(
        system="Be concise.",
        messages=[{"role": "user", "content": "ping"}],
    ) == "answer"
    assert request["url"] == "https://api.mistral.ai/v1/chat/completions"
    assert request["headers"]["Authorization"] == "Bearer mistral-test-key"
    assert request["json"]["model"] == "mistral-test-model"
    assert request["json"]["messages"][0] == {
        "role": "system",
        "content": "Be concise.",
    }


def test_requires_at_least_one_provider_key(monkeypatch):
    for name in (
        "GROQ_API_KEY",
        "GEMINI_API_KEY",
        "MISTRAL_API_KEY",
        "ANTHROPIC_API_KEY",
    ):
        monkeypatch.delenv(name, raising=False)
    settings = Settings(_env_file=None)

    with pytest.raises(RuntimeError, match="No LLM provider API key"):
        LLMClient(settings)


class FakeTextBlock:
    type = "text"

    def __init__(self, text: str):
        self.text = text


class FakeAnthropicResponse:
    def __init__(self, text: str):
        self.content = [FakeTextBlock(text)]


def _signature_with(names: set[str]) -> inspect.Signature:
    return inspect.Signature(
        [
            inspect.Parameter(name, inspect.Parameter.KEYWORD_ONLY)
            for name in sorted(names)
        ]
    )


class FakeMessages:
    """Minimal stand-in for ``anthropic.resources.messages.Messages``.

    ``accepts_temperature`` controls the simulated SDK signature. SDK 2.x
    dropped the ``temperature`` keyword, SDK 1.x accepted it.
    ``signature_available=False`` simulates an object that cannot be
    introspected, forcing the defensive fallback.
    """

    def __init__(self, accepts_temperature: bool, signature_available: bool = True):
        self.calls: list[dict] = []

        def create(**kwargs):
            self.calls.append(kwargs)
            return FakeAnthropicResponse('{"ok": true}')

        if not signature_available:
            create.__signature__ = "not a signature"
        else:
            names = {"model", "system", "messages", "max_tokens"}
            if accepts_temperature:
                names.add("temperature")
            create.__signature__ = _signature_with(names)

        self.create = create


class FakeAnthropicClient:
    def __init__(self, messages: FakeMessages):
        self.messages = messages


def test_anthropic_sdk_v2_without_temperature_signature(monkeypatch):
    """Anthropic SDK 2.x removed ``temperature`` from ``messages.create``."""
    messages = FakeMessages(accepts_temperature=False)
    client = LLMClient(
        Settings(anthropic_api_key="test-key", llm_provider_order="anthropic"),
        client=FakeAnthropicClient(messages),
    )

    assert client.json_object(
        system="Return JSON.",
        messages=[{"role": "user", "content": "ping"}],
        temperature=0.4,
    ) == {"ok": True}

    assert len(messages.calls) == 1
    assert "temperature" not in messages.calls[0]
    assert messages.calls[0]["max_tokens"] > 0


def test_anthropic_sdk_v1_still_receives_temperature():
    """Older SDKs expose ``temperature`` and must still receive it."""
    messages = FakeMessages(accepts_temperature=True)
    client = LLMClient(
        Settings(anthropic_api_key="test-key", llm_provider_order="anthropic"),
        client=FakeAnthropicClient(messages),
    )

    assert client.json_object(
        system="Return JSON.",
        messages=[{"role": "user", "content": "ping"}],
        temperature=0.4,
    ) == {"ok": True}

    assert messages.calls[0]["temperature"] == 0.4


def test_anthropic_uninspectable_signature_omits_temperature():
    """If introspection fails, omit ``temperature`` rather than crash."""
    messages = FakeMessages(accepts_temperature=False, signature_available=False)
    client = LLMClient(
        Settings(anthropic_api_key="test-key", llm_provider_order="anthropic"),
        client=FakeAnthropicClient(messages),
    )

    assert client.json_object(
        system="Return JSON.",
        messages=[{"role": "user", "content": "ping"}],
        temperature=0.4,
    ) == {"ok": True}

    assert "temperature" not in messages.calls[0]


def test_all_provider_failures_are_reported_without_api_keys(monkeypatch):
    settings = Settings(
        groq_api_key="secret-groq",
        gemini_api_key="secret-gemini",
        llm_provider_order="groq,gemini",
    )
    monkeypatch.setattr(
        "app.ai.llm.requests.post",
        lambda *args, **kwargs: FakeResponse(503, {}),
    )
    client = LLMClient(settings)

    with pytest.raises(LLMError) as error:
        client.text(system="system", messages=[{"role": "user", "content": "ping"}])
    message = str(error.value)
    assert "groq: API returned HTTP 503" in message
    assert "gemini: API returned HTTP 503" in message
    assert "secret-groq" not in message
    assert "secret-gemini" not in message
