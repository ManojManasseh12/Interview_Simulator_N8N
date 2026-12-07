"""Thin, resilient wrapper around the Anthropic Claude API.

Responsibilities:
  * one place that knows how to call Claude (model, timeout, retries)
  * strict JSON extraction (models sometimes wrap JSON in prose or fences)
  * a single automatic "repair" retry when JSON is invalid

No interview logic lives here — only transport + parsing.
"""

from __future__ import annotations

import json
import logging
import time
from typing import Any, Sequence

import anthropic

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)

# Errors worth retrying (transient network / rate limit / server side).
_RETRYABLE = (
    anthropic.APIConnectionError,
    anthropic.RateLimitError,
    anthropic.InternalServerError,
)

Message = dict[str, str]


class LLMError(RuntimeError):
    """Raised when Claude cannot be reached or returns unusable output."""


def extract_json(raw: str) -> dict[str, Any]:
    """Best-effort extraction of a single JSON object from model output.

    Handles ```json fences, leading/trailing prose, and nested braces.
    Raises ``LLMError`` if no balanced object can be found or it is invalid.
    """
    text = raw.strip()

    # Strip a fenced code block if present.
    if text.startswith("```"):
        first_newline = text.find("\n")
        if first_newline != -1:
            text = text[first_newline + 1 :]
        if text.rstrip().endswith("```"):
            text = text.rstrip()[:-3]
        text = text.strip()

    # Fast path.
    try:
        parsed = json.loads(text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    # Scan for the first balanced {...} block, ignoring braces inside strings.
    start = text.find("{")
    if start == -1:
        raise LLMError(f"No JSON object found in model output: {raw[:200]!r}")

    depth = 0
    in_string = False
    escaped = False
    for idx in range(start, len(text)):
        ch = text[idx]
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            continue
        if ch == '"':
            in_string = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                candidate = text[start : idx + 1]
                try:
                    parsed = json.loads(candidate)
                except json.JSONDecodeError as exc:
                    raise LLMError(f"Found JSON-like block but it is invalid: {exc}") from exc
                if isinstance(parsed, dict):
                    return parsed
                break

    raise LLMError(f"Could not extract a JSON object from model output: {raw[:200]!r}")


class ClaudeClient:
    """A minimal Claude client with retries and JSON repair."""

    def __init__(
        self,
        settings: Settings | None = None,
        client: anthropic.Anthropic | None = None,
        max_attempts: int = 3,
        backoff_seconds: float = 1.5,
    ) -> None:
        self.settings = settings or get_settings()
        self.settings.require_claude_key()
        self.model = self.settings.anthropic_model_effective
        self.fast_model = self.settings.anthropic_fast_model or self.model
        self.max_attempts = max_attempts
        self.backoff_seconds = backoff_seconds
        self._client = client or anthropic.Anthropic(
            api_key=self.settings.anthropic_api_key,
            timeout=float(self.settings.anthropic_timeout_seconds),
            max_retries=0,  # we do our own retry loop for clearer logging
        )

    # ── low-level transport ───────────────────────────────────
    def _create(
        self,
        *,
        model: str,
        system: str,
        messages: Sequence[Message],
        max_tokens: int,
        temperature: float,
    ) -> str:
        last_error: Exception | None = None
        for attempt in range(1, self.max_attempts + 1):
            try:
                response = self._client.messages.create(
                    model=model,
                    system=system,
                    messages=list(messages),
                    max_tokens=max_tokens,
                    temperature=temperature,
                )
                return "".join(
                    block.text for block in response.content if getattr(block, "type", "") == "text"
                ).strip()
            except _RETRYABLE as exc:  # transient — back off and retry
                last_error = exc
                if attempt == self.max_attempts:
                    break
                delay = self.backoff_seconds * (2 ** (attempt - 1))
                logger.warning(
                    "Claude call failed (attempt %d/%d): %s — retrying in %.1fs",
                    attempt,
                    self.max_attempts,
                    exc,
                    delay,
                )
                time.sleep(delay)
            except anthropic.APIStatusError as exc:  # non-retryable 4xx
                raise LLMError(f"Claude API rejected the request: {exc}") from exc

        raise LLMError(f"Claude call failed after {self.max_attempts} attempts: {last_error}")

    # ── public helpers ────────────────────────────────────────
    def text(
        self,
        *,
        system: str,
        messages: Sequence[Message],
        max_tokens: int = 1024,
        temperature: float = 0.3,
        fast: bool = False,
    ) -> str:
        """Return a plain-text completion."""
        return self._create(
            model=self.fast_model if fast else self.model,
            system=system,
            messages=messages,
            max_tokens=max_tokens,
            temperature=temperature,
        )

    def json_object(
        self,
        *,
        system: str,
        messages: Sequence[Message],
        max_tokens: int = 1024,
        temperature: float = 0.2,
        fast: bool = False,
    ) -> dict[str, Any]:
        """Return a parsed JSON object, repairing once if the first reply is invalid."""
        model = self.fast_model if fast else self.model
        raw = self._create(
            model=model,
            system=system,
            messages=messages,
            max_tokens=max_tokens,
            temperature=temperature,
        )
        try:
            return extract_json(raw)
        except LLMError as first_error:
            logger.warning("Invalid JSON from Claude, attempting one repair: %s", first_error)
            repair_messages = list(messages) + [
                {"role": "assistant", "content": raw},
                {
                    "role": "user",
                    "content": (
                        "Your previous reply was not a single valid JSON object. "
                        "Return ONLY the JSON object, with no prose and no markdown fences."
                    ),
                },
            ]
            repaired = self._create(
                model=model,
                system=system,
                messages=repair_messages,
                max_tokens=max_tokens,
                temperature=0.0,
            )
            try:
                return extract_json(repaired)
            except LLMError as second_error:
                raise LLMError(
                    f"Claude did not return valid JSON after one repair attempt: {second_error}"
                ) from second_error

    def ping(self) -> str:
        """Cheap connectivity check used by setup/tests."""
        return self.text(
            system="You are a health check. Reply with the single word: ok",
            messages=[{"role": "user", "content": "ping"}],
            max_tokens=8,
            temperature=0.0,
            fast=True,
        )


if __name__ == "__main__":  # smoke test: python -m app.ai.llm
    logging.basicConfig(level=logging.INFO)
    client = ClaudeClient()
    print(f"model: {client.model}")
    print(f"ping -> {client.ping()!r}")
