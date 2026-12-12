"""Speech-to-text providers for the optional voice answer flow.

Voice is only an input method: this module turns a short audio clip into the
same text answer the interview engine already scores. It never touches the
scheduler, scoring, report, or prompts.

Providers are tried in ``VOICE_PROVIDER_ORDER``; only ones with a configured
key are used. Errors are raised as typed exceptions so the route can map them
to friendly HTTP responses without leaking provider details.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

import requests

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)

#: MediaRecorder emits webm/opus in Chromium and Firefox, mp4 in Safari.
_CONTENT_TYPE_EXTENSIONS = {
    "audio/webm": "audio.webm",
    "video/webm": "audio.webm",
    "audio/ogg": "audio.ogg",
    "audio/opus": "audio.ogg",
    "audio/mp4": "audio.m4a",
    "audio/m4a": "audio.m4a",
    "audio/x-m4a": "audio.m4a",
    "audio/mpeg": "audio.mp3",
    "audio/mp3": "audio.mp3",
    "audio/wav": "audio.wav",
    "audio/x-wav": "audio.wav",
    "audio/wave": "audio.wav",
    "application/octet-stream": "audio.webm",
}

_GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
_OPENAI_URL = "https://api.openai.com/v1/audio/transcriptions"
_DEEPGRAM_URL = "https://api.deepgram.com/v1/listen"


class VoiceError(RuntimeError):
    """Base class for transcription failures."""


class VoiceTooLarge(VoiceError):
    """The uploaded clip exceeds the configured byte limit."""


class VoiceUnsupported(VoiceError):
    """The uploaded clip is not a supported audio type."""


class VoiceEmpty(VoiceError):
    """The clip produced no usable text."""


class VoiceTooLong(VoiceError):
    """The clip is longer than the configured limit."""


class VoiceUnavailable(VoiceError):
    """Every configured provider failed."""


class VoiceRateLimited(VoiceUnavailable):
    """Every configured provider rejected the request due to rate limits."""


@dataclass(frozen=True)
class Transcription:
    text: str
    provider: str


def _bare_content_type(content_type: str) -> str:
    return (content_type or "").split(";", 1)[0].strip().lower()


def _filename(content_type: str) -> str:
    return _CONTENT_TYPE_EXTENSIONS.get(_bare_content_type(content_type), "audio.webm")


def _normalise(text: str) -> str:
    return " ".join(str(text or "").split()).strip()


class VoiceClient:
    """Transcribe short audio clips with the first configured provider that works."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    @property
    def providers(self) -> tuple[str, ...]:
        return self.settings.configured_stt_providers

    def transcribe(
        self,
        audio: bytes,
        content_type: str,
        *,
        duration_ms: int | None = None,
    ) -> Transcription:
        """Return a transcript, or raise a typed ``VoiceError`` subclass."""
        if not audio:
            raise VoiceEmpty("No audio was received.")
        if len(audio) > self.settings.voice_max_bytes:
            raise VoiceTooLarge("The recording is too large.")
        if _bare_content_type(content_type) not in _CONTENT_TYPE_EXTENSIONS:
            raise VoiceUnsupported("That audio format is not supported.")
        if duration_ms is not None and duration_ms > self.settings.voice_max_seconds * 1000:
            raise VoiceTooLong("That recording is too long.")

        providers = self.providers
        if not providers:
            raise VoiceUnavailable("No speech-to-text provider is configured.")

        rate_limited = 0
        for provider in providers:
            try:
                if provider == "groq":
                    text = self._groq(audio, content_type)
                elif provider == "openai":
                    text = self._openai(audio, content_type)
                elif provider == "deepgram":
                    text = self._deepgram(audio, content_type)
                else:  # pragma: no cover - guarded by configured_stt_providers
                    continue
            except VoiceRateLimited:
                rate_limited += 1
                logger.warning(
                    "STT provider %s is rate-limited; trying the next configured provider",
                    provider,
                )
                continue
            except (requests.RequestException, VoiceError, ValueError, KeyError) as exc:
                logger.warning(
                    "STT provider %s failed (%s); trying the next configured provider",
                    provider,
                    type(exc).__name__,
                )
                continue

            cleaned = _normalise(text)
            if cleaned:
                return Transcription(text=cleaned, provider=provider)
            logger.warning("STT provider %s returned an empty transcript", provider)

        if rate_limited == len(providers):
            raise VoiceRateLimited("All configured STT providers are rate-limited.")
        raise VoiceUnavailable("All configured STT providers failed.")

    # ── providers ─────────────────────────────────────────────
    def _groq(self, audio: bytes, content_type: str) -> str:
        response = requests.post(
            _GROQ_URL,
            headers={
                "Authorization": f"Bearer {self.settings.groq_api_key.strip()}",
            },
            files={
                "file": (
                    _filename(content_type),
                    audio,
                    _bare_content_type(content_type),
                )
            },
            data={"model": self.settings.groq_transcribe_model},
            timeout=self.settings.voice_timeout_seconds,
        )
        return self._openai_compatible_text(response, "groq")

    def _openai(self, audio: bytes, content_type: str) -> str:
        response = requests.post(
            _OPENAI_URL,
            headers={
                "Authorization": f"Bearer {self.settings.openai_api_key.strip()}",
            },
            files={
                "file": (
                    _filename(content_type),
                    audio,
                    _bare_content_type(content_type),
                )
            },
            data={"model": self.settings.openai_transcribe_model},
            timeout=self.settings.voice_timeout_seconds,
        )
        return self._openai_compatible_text(response, "openai")

    def _deepgram(self, audio: bytes, content_type: str) -> str:
        response = requests.post(
            _DEEPGRAM_URL,
            headers={
                "Authorization": f"Token {self.settings.deepgram_api_key.strip()}",
                "Content-Type": _bare_content_type(content_type),
            },
            params={
                "model": self.settings.deepgram_transcribe_model,
                "smart_format": "true",
            },
            data=audio,
            timeout=self.settings.voice_timeout_seconds,
        )
        self._raise_for_status(response, "deepgram")
        payload = response.json()
        return str(
            payload["results"]["channels"][0]["alternatives"][0]["transcript"]
        )

    @staticmethod
    def _openai_compatible_text(response: requests.Response, provider: str) -> str:
        VoiceClient._raise_for_status(response, provider)
        payload = response.json()
        return str(payload.get("text", ""))

    @staticmethod
    def _raise_for_status(response: requests.Response, provider: str) -> None:
        if response.status_code == 429:
            raise VoiceRateLimited(f"{provider} returned HTTP 429")
        if response.status_code >= 400:
            raise VoiceError(f"{provider} returned HTTP {response.status_code}")
