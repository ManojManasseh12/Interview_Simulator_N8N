"""Trace sanitizing and optional LangSmith configuration."""

from __future__ import annotations

import os

from app.core.config import Settings
from app.observability.langsmith import configure_tracing, langsmith_enabled
from app.observability.sanitize import sanitize_for_trace


def test_secrets_and_pii_are_redacted():
    payload = {
        "answer": "Email me at jane.doe@example.com or +1 (555) 123-4567",
        "api_key": "sk-ant-super-secret-value",
        "authorization": "Bearer abcdefghijklmnop",
        "nested": {"note": "call 555-987-6543"},
    }
    safe = sanitize_for_trace(payload)
    assert "jane.doe@example.com" not in str(safe)
    assert "555" not in safe["answer"]
    assert safe["api_key"] == "<REDACTED>"
    assert safe["authorization"] == "<REDACTED>"
    assert "<PHONE>" in safe["nested"]["note"]


def test_long_strings_are_truncated():
    safe = sanitize_for_trace({"text": "x" * 5_000})
    assert len(safe["text"]) < 5_000
    assert safe["text"].endswith("<truncated>")


def test_method_receiver_is_dropped():
    class Client:
        def call(self, answer):
            return answer

    safe = sanitize_for_trace(Client().call)
    assert "self" not in safe


def test_tracing_is_off_without_key(monkeypatch):
    monkeypatch.delenv("LANGSMITH_TRACING", raising=False)
    settings = Settings(_env_file=None, langsmith_tracing=True, langsmith_api_key="")
    assert langsmith_enabled(settings) is False
    assert configure_tracing(settings) is False


def test_tracing_configures_environment_when_enabled(monkeypatch):
    for name in ("LANGSMITH_TRACING", "LANGSMITH_API_KEY", "LANGSMITH_PROJECT"):
        monkeypatch.delenv(name, raising=False)
    settings = Settings(
        _env_file=None,
        langsmith_tracing=True,
        langsmith_api_key="lsv2-test",
        langsmith_project="interview-test",
    )
    assert configure_tracing(settings) is True
    assert os.environ["LANGSMITH_TRACING"] == "true"
    assert os.environ["LANGSMITH_API_KEY"] == "lsv2-test"
    assert os.environ["LANGSMITH_PROJECT"] == "interview-test"
