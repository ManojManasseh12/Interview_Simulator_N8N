"""Redact secrets and candidate PII before a trace leaves the process.

LangSmith is a third party, so traces are a copy of interview data. The model
and the UI still receive the real values; only trace payloads are sanitized.

Rules:
- secret-looking keys become ``<REDACTED>``;
- API keys, JWTs and Authorization values are redacted anywhere in a string;
- emails and phone numbers become ``<EMAIL>`` / ``<PHONE>``;
- long strings are truncated and recursion is bounded.
"""

from __future__ import annotations

import re
from typing import Any

MAX_STRING_CHARS = 1_200
MAX_ITEMS = 50
MAX_DEPTH = 6

SENSITIVE_KEYS = {
    "api_key",
    "apikey",
    "authorization",
    "cookie",
    "jwt_secret",
    "password",
    "refresh_token",
    "secret",
    "set-cookie",
    "token",
    "access_token",
    "x-api-key",
}

_SECRET_PATTERNS = [
    re.compile(r"\bsk[-_][A-Za-z0-9_-]{8,}\b"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b"),
    re.compile(r"(?i)\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}"),
]
_EMAIL = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_PHONE = re.compile(r"(?<!\d)(?:\+?\d[\d\s().-]{7,}\d)(?!\d)")

_DROPPED_KEYS = {"self", "cls"}


def redact_text(value: str) -> str:
    """Redact known secret shapes, emails and phone numbers."""
    if not isinstance(value, str):
        return value
    for pattern in _SECRET_PATTERNS:
        value = pattern.sub("<REDACTED>", value)
    value = _EMAIL.sub("<EMAIL>", value)
    value = _PHONE.sub("<PHONE>", value)
    return value


def _truncate(value: str) -> str:
    if len(value) <= MAX_STRING_CHARS:
        return value
    return value[:MAX_STRING_CHARS] + "…<truncated>"


def _coerce(value: Any, depth: int) -> Any:
    if depth > MAX_DEPTH:
        return "<truncated:depth>"
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, bytes):
        return _truncate(redact_text(value.decode("utf-8", errors="replace")))
    if isinstance(value, str):
        return _truncate(redact_text(value))
    if isinstance(value, dict):
        result: dict[str, Any] = {}
        for index, (raw_key, item) in enumerate(value.items()):
            if index >= MAX_ITEMS:
                result["<truncated:keys>"] = True
                break
            key = str(raw_key)
            if key in _DROPPED_KEYS:
                continue
            if key.lower() in SENSITIVE_KEYS:
                result[key] = "<REDACTED>"
            else:
                result[key] = _coerce(item, depth + 1)
        return result
    if isinstance(value, (list, tuple, set)):
        return [_coerce(item, depth + 1) for item in list(value)[:MAX_ITEMS]]
    model_dump = getattr(value, "model_dump", None)
    if callable(model_dump):
        try:
            return _coerce(model_dump(mode="json"), depth + 1)
        except Exception:
            pass
    if hasattr(value, "__dict__"):
        public = {
            key: item
            for key, item in vars(value).items()
            if not key.startswith("_")
        }
        if public:
            return _coerce(public, depth + 1)
    return _truncate(redact_text(str(value)))


def sanitize_for_trace(value: Any) -> Any:
    """Return a JSON-safe, redacted copy suitable for a LangSmith run."""
    return _coerce(value, 0)
