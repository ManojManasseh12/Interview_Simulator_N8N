"""Thin, resilient wrapper around supported LLM providers.

Responsibilities:
  * one place that knows provider transports, models, and fallback order
  * strict JSON extraction (models sometimes wrap JSON in prose or fences)
  * a single automatic "repair" retry when JSON is invalid

No interview logic lives here — only transport + parsing.
"""

from __future__ import annotations

import inspect
import json
import logging
import time
from typing import Any, Sequence
from urllib.parse import quote

import anthropic
import requests

from app.core.config import Settings, get_settings
from app.observability import traced

logger = logging.getLogger(__name__)

_RETRYABLE = (
    anthropic.APIConnectionError,
    anthropic.RateLimitError,
    anthropic.InternalServerError,
)
_OPENAI_COMPATIBLE = {
    "groq": "https://api.groq.com/openai/v1/chat/completions",
    "mistral": "https://api.mistral.ai/v1/chat/completions",
}

Message = dict[str, str]


class LLMError(RuntimeError):
    """Raised when providers cannot be reached or return unusable output."""


class LLMProviderPermanentError(LLMError):
    """A provider error that should disable that provider for this worker."""

    def __init__(self, provider: str, status_code: int) -> None:
        super().__init__(f"permanent HTTP {status_code}")
        self.provider = provider
        self.status_code = status_code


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


class LLMClient:
    """Provider-fallback client with strict JSON parsing and repair."""

    def __init__(
        self,
        settings: Settings | None = None,
        client: anthropic.Anthropic | None = None,
        max_attempts: int = 3,
        backoff_seconds: float = 1.5,
    ) -> None:
        self.settings = settings or get_settings()
        self.settings.require_llm_key()
        self.providers = self.settings.configured_llm_providers
        self.max_attempts = max_attempts
        self.backoff_seconds = backoff_seconds
        self._client = client
        self._disabled_providers: set[str] = set()
        # The model that served the most recent call (provenance, not config).
        self.last_model = ""
        if "anthropic" in self.providers and self._client is None:
            self._client = anthropic.Anthropic(
                api_key=self.settings.anthropic_api_key_effective,
                timeout=float(self.settings.llm_timeout_seconds),
                max_retries=0,
            )

    # ── low-level transport ───────────────────────────────────
    @traced("llm.call", run_type="llm")
    def _create(
        self,
        *,
        model: str | None,
        system: str,
        messages: Sequence[Message],
        max_tokens: int,
        temperature: float,
    ) -> str:
        failures: list[str] = []
        for provider in self.providers:
            if provider in self._disabled_providers:
                continue
            try:
                if provider == "anthropic":
                    model_name = model or self.settings.anthropic_model_effective
                    text = self._create_anthropic(
                        model=model_name,
                        system=system,
                        messages=messages,
                        max_tokens=max_tokens,
                        temperature=temperature,
                    )
                    self.last_model = model_name
                    return text
                text = self._create_http(
                    provider=provider,
                    system=system,
                    messages=messages,
                    max_tokens=max_tokens,
                    temperature=temperature,
                )
                self.last_model = getattr(self.settings, f"{provider}_model", "")
                return text
            except LLMProviderPermanentError as exc:
                self._disabled_providers.add(provider)
                failures.append(f"{provider}: {exc}")
                logger.error(
                    "Disabling LLM provider %s after permanent HTTP %d",
                    provider,
                    exc.status_code,
                )
            except LLMError as exc:
                failures.append(f"{provider}: {exc}")
                logger.warning(
                    "LLM provider %s failed; trying the next configured provider",
                    provider,
                )
        if not failures:
            raise LLMError("No configured LLM providers remain available")
        raise LLMError("All configured LLM providers failed (" + "; ".join(failures) + ")")

    def _create_anthropic(
        self,
        *,
        model: str,
        system: str,
        messages: Sequence[Message],
        max_tokens: int,
        temperature: float,
    ) -> str:
        if self._client is None:
            raise LLMError("Anthropic provider is configured but its client is unavailable")
        last_error: Exception | None = None
        for attempt in range(1, self.max_attempts + 1):
            try:
                # Anthropic SDK v2 removed ``temperature`` from the typed
                # ``messages.create`` signature. Introspect instead of assuming:
                # older SDKs accept it, newer ones do not. Omitting it is safe
                # and avoids a TypeError on SDK upgrades.
                create = self._client.messages.create
                try:
                    supported = inspect.signature(create).parameters
                except (TypeError, ValueError):
                    supported = {}
                kwargs: dict[str, Any] = {
                    "model": model,
                    "system": system,
                    "messages": list(messages),
                    "max_tokens": max_tokens,
                }
                if "temperature" in supported:
                    kwargs["temperature"] = temperature
                response = create(**kwargs)
                return "".join(
                    block.text for block in response.content if getattr(block, "type", "") == "text"
                ).strip()
            except anthropic.RateLimitError as exc:
                raise LLMError("provider rate limited the request") from exc
            except _RETRYABLE as exc:  # transient — back off and retry
                last_error = exc
                if attempt == self.max_attempts:
                    break
                delay = self.backoff_seconds * (2 ** (attempt - 1))
                logger.warning(
                    "Anthropic call failed (attempt %d/%d); retrying in %.1fs",
                    attempt,
                    self.max_attempts,
                    delay,
                )
                time.sleep(delay)
            except anthropic.APIStatusError as exc:
                if exc.status_code == 410:
                    raise LLMProviderPermanentError("anthropic", 410) from exc
                detail = getattr(exc, "message", None) or str(exc)
                raise LLMError(f"API returned HTTP {exc.status_code}: {detail}") from exc
        error_type = type(last_error).__name__ if last_error else "unknown error"
        raise LLMError(
            f"request failed after {self.max_attempts} attempts ({error_type})"
        )

    def _create_http(
        self,
        *,
        provider: str,
        system: str,
        messages: Sequence[Message],
        max_tokens: int,
        temperature: float,
    ) -> str:
        api_key = getattr(self.settings, f"{provider}_api_key")
        model = getattr(self.settings, f"{provider}_model")
        if provider == "gemini":
            url = (
                "https://generativelanguage.googleapis.com/v1beta/models/"
                f"{quote(model, safe='')}:generateContent"
            )
            headers = {"x-goog-api-key": api_key}
            contents = [
                {
                    "role": "model" if message["role"] == "assistant" else "user",
                    "parts": [{"text": message["content"]}],
                }
                for message in messages
            ]
            payload = {
                "systemInstruction": {"parts": [{"text": system}]},
                "contents": contents,
                "generationConfig": {
                    "maxOutputTokens": max_tokens,
                    "temperature": temperature,
                },
            }
        else:
            url = _OPENAI_COMPATIBLE[provider]
            headers = {"Authorization": f"Bearer {api_key}"}
            payload = {
                "model": model,
                "messages": [{"role": "system", "content": system}, *messages],
                "max_tokens": max_tokens,
                "temperature": temperature,
            }
        try:
            response = requests.post(
                url,
                headers=headers,
                json=payload,
                timeout=float(self.settings.llm_timeout_seconds),
            )
        except requests.RequestException as exc:
            raise LLMError(f"request failed ({type(exc).__name__})") from exc
        if not response.ok:
            if response.status_code == 410:
                raise LLMProviderPermanentError(provider, 410)
            raise LLMError(f"API returned HTTP {response.status_code}")
        try:
            data = response.json()
            if provider == "gemini":
                parts = data["candidates"][0]["content"]["parts"]
                text = "".join(part.get("text", "") for part in parts)
            else:
                text = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise LLMError("API returned an unexpected response format") from exc
        if not isinstance(text, str) or not text.strip():
            raise LLMError("API returned an empty response")
        return text.strip()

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
            model=(
                self.settings.anthropic_fast_model
                if fast
                else self.settings.anthropic_model_effective
            ),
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
        model = (
            self.settings.anthropic_fast_model
            if fast
            else self.settings.anthropic_model_effective
        )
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
            logger.warning("Invalid JSON from LLM, attempting one repair: %s", first_error)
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
                    f"LLM did not return valid JSON after one repair attempt: {second_error}"
                ) from second_error

    def write_question(
        self,
        *,
        system: str,
        messages: Sequence[Message],
        max_tokens: int = 300,
        temperature: float = 0.6,
    ) -> str:
        """Ask the model to write one question (used when a turn is regenerated)."""
        data = self.json_object(
            system=system,
            messages=messages,
            max_tokens=max_tokens,
            temperature=temperature,
        )
        return str(data.get("next_question") or "").strip()

    def ping(self) -> str:
        """Cheap connectivity check used by setup/tests."""
        return self.text(
            system="You are a health check. Reply with the single word: ok",
            messages=[{"role": "user", "content": "ping"}],
            max_tokens=8,
            temperature=0.0,
            fast=True,
        )


ClaudeClient = LLMClient


if __name__ == "__main__":  # smoke test: python -m app.ai.llm
    logging.basicConfig(level=logging.INFO)
    client = LLMClient()
    print(f"providers: {', '.join(client.providers)}")
    print(f"ping -> {client.ping()!r}")
