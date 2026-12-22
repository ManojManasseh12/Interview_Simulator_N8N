"""Live (streaming) speech-to-text for the optional voice answer flow.

Stage 1 of streaming voice keeps the same principle as ``voice.py``: speech is
only an input method. The browser streams raw mono PCM16 over a short-lived,
ticket-protected WebSocket; this module relays those bytes to a provider's
live API and turns the provider's messages into a tiny, stable event format:

    {"type": "partial" | "final" | "error" | "done", "text": "..."}

Provider keys never leave the backend. Provider error payloads are never
forwarded; callers only see a generic, friendly message. Audio is never logged
or stored.
"""

from __future__ import annotations

import asyncio
import json
import logging
import secrets
import time
from dataclasses import dataclass
from typing import AsyncIterator, Callable, Protocol

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)

#: Generic message shown to the browser for any upstream failure.
FRIENDLY_STREAM_ERROR = (
    "Live transcription stopped. You can type your answer or try again."
)

#: Maximum queued provider events before we stop reading (backpressure guard).
_EVENT_QUEUE_MAX = 100


class VoiceTicketError(RuntimeError):
    """The ticket was missing, unknown, already used, or expired."""


@dataclass(frozen=True)
class VoiceTicket:
    """A single-use grant to open one voice WebSocket."""

    ticket: str
    session_id: str
    expires_at: float
    subject: str = ""


class VoiceTicketStore:
    """In-process, single-use ticket store.

    Tickets are short-lived bearer values, so they are kept only in memory.
    This is sufficient for a single worker: a multi-worker deployment would
    need a shared store (for example Redis) so any worker can validate a
    ticket. The raw ticket is never logged.
    """

    def __init__(
        self,
        ttl_seconds: float,
        *,
        clock: Callable[[], float] = time.monotonic,
        token_factory: Callable[[], str] = lambda: secrets.token_urlsafe(32),
    ) -> None:
        self.ttl_seconds = ttl_seconds
        self._clock = clock
        self._token_factory = token_factory
        self._tickets: dict[str, VoiceTicket] = {}

    def mint(self, session_id: str, *, subject: str = "") -> VoiceTicket:
        self._sweep()
        token = self._token_factory()
        ticket = VoiceTicket(
            ticket=token,
            session_id=session_id,
            expires_at=self._clock() + self.ttl_seconds,
            subject=subject,
        )
        self._tickets[token] = ticket
        return ticket

    def consume(self, token: str | None, *, session_id: str | None = None) -> VoiceTicket:
        """Validate and invalidate a ticket atomically.

        A ticket is consumed even when the session does not match, so a leaked
        ticket cannot be retried against other sessions.
        """
        if not token:
            raise VoiceTicketError("missing ticket")
        ticket = self._tickets.pop(token, None)
        if ticket is None:
            raise VoiceTicketError("unknown or already used ticket")
        if ticket.expires_at <= self._clock():
            raise VoiceTicketError("expired ticket")
        if session_id is not None and ticket.session_id != session_id:
            raise VoiceTicketError("ticket is for another session")
        return ticket

    def _sweep(self) -> None:
        now = self._clock()
        expired = [token for token, item in self._tickets.items() if item.expires_at <= now]
        for token in expired:
            self._tickets.pop(token, None)

    def __len__(self) -> int:  # pragma: no cover - debugging helper
        return len(self._tickets)


class VoiceSessionGuard:
    """Allow one active voice socket per session, with a global cap.

    ``max_active`` bounds the total number of sockets handled by this worker
    so one client cannot open many sessions and exhaust provider connections.
    ``0`` keeps the global cap disabled (useful for tests).
    """

    def __init__(self, max_active: int = 0) -> None:
        self.max_active = max(0, max_active)
        self._active: set[str] = set()
        self._lock = asyncio.Lock()

    async def acquire(self, session_id: str) -> str:
        """Reserve a slot.

        Returns ``"ok"``, ``"session"`` when this interview already has a
        socket, or ``"capacity"`` when the worker-wide cap is reached.
        """
        async with self._lock:
            if session_id in self._active:
                return "session"
            if self.max_active and len(self._active) >= self.max_active:
                return "capacity"
            self._active.add(session_id)
            return "ok"

    async def release(self, session_id: str) -> None:
        async with self._lock:
            self._active.discard(session_id)

    @property
    def active_count(self) -> int:
        return len(self._active)


@dataclass(frozen=True)
class VoiceEvent:
    """Provider-neutral message sent to the browser."""

    type: str  # "partial" | "final" | "error" | "done"
    text: str = ""


class StreamingSession(Protocol):
    """A live provider connection as seen by the relay route."""

    async def send_audio(self, data: bytes) -> None: ...

    async def send_stop(self) -> None: ...

    def events(self) -> AsyncIterator[VoiceEvent]: ...

    async def aclose(self) -> None: ...


class StreamFactory(Protocol):
    """Builds a provider session; injectable so tests never hit the network."""

    async def open(self, session_id: str) -> StreamingSession: ...


class DeepgramStreamingSession:
    """Deepgram ``/v1/listen`` WebSocket adapter.

    Documentation used (checked before implementation):

    * Endpoint: ``wss://api.deepgram.com/v1/listen``
    * Auth: ``Authorization: Token <API_KEY>`` request header.
    * Raw audio: ``encoding=linear16&sample_rate=<rate>&channels=1``.
    * Messages: JSON ``Results`` with ``is_final`` / ``speech_final`` and
      ``channel.alternatives[0].transcript``.
    * Pauses: ``endpointing`` (ms) and ``utterance_end_ms``.
    * Silence: send ``{"type": "KeepAlive"}`` text frames every 3-5 seconds.
    * Finish: ``{"type": "Finalize"}`` then ``{"type": "CloseStream"}``.
    """

    def __init__(self, ws, settings: Settings, *, session_id: str) -> None:
        self._ws = ws
        self.settings = settings
        self.session_id = session_id
        self._queue: asyncio.Queue[VoiceEvent | None] = asyncio.Queue(
            maxsize=_EVENT_QUEUE_MAX
        )
        self._committed = ""
        self._reader = asyncio.create_task(self._read_loop())
        self._keepalive = asyncio.create_task(self._keepalive_loop())
        self._closed = False

    @classmethod
    async def connect(
        cls, settings: Settings, *, session_id: str
    ) -> "DeepgramStreamingSession":
        # Imported lazily so tests that inject a fake factory do not need the
        # optional dependency to be importable.
        from websockets.asyncio.client import connect

        params = {
            "model": settings.deepgram_stream_model,
            "encoding": "linear16",
            "sample_rate": str(settings.voice_stream_sample_rate),
            "channels": "1",
            "interim_results": "true",
            "endpointing": str(settings.deepgram_stream_endpointing_ms),
            "utterance_end_ms": str(settings.deepgram_stream_utterance_end_ms),
            "vad_events": "true",
            "smart_format": "true",
            "punctuate": "true",
        }
        query = "&".join(f"{key}={value}" for key, value in params.items())
        url = f"wss://api.deepgram.com/v1/listen?{query}"
        ws = await connect(
            url,
            additional_headers={
                "Authorization": f"Token {settings.deepgram_api_key.strip()}",
            },
            max_size=None,
            open_timeout=10,
            ping_interval=20,
            ping_timeout=20,
            close_timeout=5,
        )
        return cls(ws, settings, session_id=session_id)

    async def send_audio(self, data: bytes) -> None:
        if self._closed:
            return
        await self._ws.send(data)

    async def send_stop(self) -> None:
        """Ask Deepgram to flush the final transcript for the current audio."""
        if self._closed:
            return
        try:
            await self._ws.send(json.dumps({"type": "Finalize"}))
        except Exception:  # pragma: no cover - transport already gone
            logger.info("Deepgram finalize failed for session %s", self.session_id)

    async def events(self) -> AsyncIterator[VoiceEvent]:
        while True:
            event = await self._queue.get()
            if event is None:
                return
            yield event

    async def aclose(self) -> None:
        if self._closed:
            return
        self._closed = True
        try:
            await self._ws.send(json.dumps({"type": "CloseStream"}))
        except Exception:
            pass
        self._keepalive.cancel()
        self._reader.cancel()
        for task in (self._keepalive, self._reader):
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
        try:
            await self._ws.close()
        except Exception:
            pass
        await self._put(None)

    async def _put(self, event: VoiceEvent | None) -> None:
        try:
            self._queue.put_nowait(event)
        except asyncio.QueueFull:  # pragma: no cover - consumer stalled
            logger.warning("Voice event queue full for session %s", self.session_id)

    async def _keepalive_loop(self) -> None:
        interval = self.settings.deepgram_stream_keepalive_seconds
        try:
            while True:
                await asyncio.sleep(interval)
                await self._ws.send(json.dumps({"type": "KeepAlive"}))
        except asyncio.CancelledError:
            raise
        except Exception:
            # The reader will surface the disconnect to the relay.
            return

    async def _read_loop(self) -> None:
        try:
            async for raw in self._ws:
                if isinstance(raw, bytes):
                    continue
                try:
                    payload = json.loads(raw)
                except (TypeError, ValueError):
                    continue
                await self._handle_payload(payload)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # pragma: no cover - transport/provider failure
            # Never log or forward provider details.
            logger.info(
                "Deepgram stream ended for session %s (%s)",
                self.session_id,
                type(exc).__name__,
            )
            await self._put(VoiceEvent("error", FRIENDLY_STREAM_ERROR))
        finally:
            await self._put(None)

    async def _handle_payload(self, payload: dict) -> None:
        if not isinstance(payload, dict):
            return
        kind = payload.get("type")
        if kind == "Results":
            channel = payload.get("channel") or {}
            alternatives = channel.get("alternatives") or []
            transcript = ""
            if alternatives:
                transcript = str(alternatives[0].get("transcript") or "").strip()
            if not transcript:
                return
            if payload.get("is_final") or payload.get("speech_final"):
                self._committed = _join(self._committed, transcript)
                await self._put(VoiceEvent("final", self._committed))
            else:
                await self._put(
                    VoiceEvent("partial", _join(self._committed, transcript))
                )
        elif kind == "Error":
            # Provider message text is deliberately discarded.
            logger.info("Deepgram reported an error for session %s", self.session_id)
            await self._put(VoiceEvent("error", FRIENDLY_STREAM_ERROR))


class DeepgramStreamFactory:
    """Open a Deepgram live session using the configured API key."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    async def open(self, session_id: str) -> StreamingSession:
        if not self.settings.voice_stream_available:
            raise RuntimeError("Live transcription is not configured")
        return await DeepgramStreamingSession.connect(
            self.settings, session_id=session_id
        )


def _join(left: str, right: str) -> str:
    """Join transcript fragments without duplicate or trailing whitespace."""
    left = " ".join(str(left or "").split())
    right = " ".join(str(right or "").split())
    if not left:
        return right
    if not right:
        return left
    return f"{left} {right}"


@dataclass
class _RelayState:
    """Per-run stop flag and finalize deadline shared by the event handlers."""

    stopping: bool = False
    deadline: float | None = None


class VoiceRelay:
    """Relay client audio to a provider session and events back to the browser.

    The relay owns the provider lifecycle. It enforces frame size, recording
    duration, idle timeout, and graceful shutdown, and it never logs audio.
    """

    def __init__(
        self,
        *,
        settings: Settings,
        provider: StreamingSession,
        send_event: Callable[[dict], "asyncio.Future | None"],
        session_id: str,
    ) -> None:
        self.settings = settings
        self.provider = provider
        self._send_event = send_event
        self.session_id = session_id
        self.bytes_received = 0
        self.done_sent = False

    async def run(self, receive: Callable[[], "asyncio.Future"]) -> None:
        """Process frames until stop, error, disconnect, or a limit is hit.

        ``receive`` is an async callable returning Starlette's raw
        ``websocket.receive()`` result. It is injected so the relay can be
        exercised without a real ASGI socket.
        """
        queue: asyncio.Queue[tuple[str, object]] = asyncio.Queue()
        stop_reading = asyncio.Event()
        client_task = asyncio.create_task(
            self._read_client(receive, queue, stop_reading)
        )
        provider_task = asyncio.create_task(self._read_provider(queue))
        max_bytes = (
            self.settings.voice_stream_sample_rate
            * 2  # PCM16 mono
            * self.settings.voice_stream_max_seconds
        )
        state = _RelayState()
        loop = asyncio.get_running_loop()

        try:
            while True:
                timeout = None
                if state.stopping and state.deadline is not None:
                    timeout = state.deadline - loop.time()
                    if timeout <= 0:
                        break
                try:
                    kind, payload = await asyncio.wait_for(
                        queue.get(), timeout=timeout
                    )
                except asyncio.TimeoutError:
                    break
                if not await self._handle_event(
                    kind, payload, max_bytes, state, loop
                ):
                    break
        finally:
            stop_reading.set()
            client_task.cancel()
            provider_task.cancel()
            for task in (client_task, provider_task):
                try:
                    await task
                except (asyncio.CancelledError, Exception):
                    pass
            await self._emit_done()
            try:
                await self.provider.aclose()
            except Exception:
                logger.info(
                    "Failed to close provider cleanly for session %s",
                    self.session_id,
                )

    async def _read_client(
        self,
        receive: Callable[[], "asyncio.Future"],
        queue: asyncio.Queue[tuple[str, object]],
        stop_reading: asyncio.Event,
    ) -> None:
        idle = self.settings.voice_stream_idle_timeout_seconds
        while not stop_reading.is_set():
            try:
                message = await asyncio.wait_for(receive(), timeout=idle)
            except asyncio.TimeoutError:
                await queue.put(("idle", None))
                return
            except asyncio.CancelledError:
                raise
            except Exception:
                await queue.put(("disconnect", None))
                return
            if not isinstance(message, dict):
                await queue.put(("disconnect", None))
                return
            if message.get("type") == "websocket.disconnect":
                await queue.put(("disconnect", None))
                return
            audio = message.get("bytes")
            text = message.get("text")
            if audio is not None:
                await queue.put(("audio", audio))
            elif text is not None:
                await queue.put(("text", text))

    async def _read_provider(
        self, queue: asyncio.Queue[tuple[str, object]]
    ) -> None:
        try:
            async for event in self.provider.events():
                await queue.put(("provider", event))
        except asyncio.CancelledError:
            raise
        except Exception:
            await queue.put(("provider_failed", None))
        finally:
            await queue.put(("provider_closed", None))

    async def _begin_stop(self, state: _RelayState, loop: asyncio.AbstractEventLoop) -> None:
        state.stopping = True
        state.deadline = loop.time() + (
            self.settings.voice_stream_finalize_timeout_seconds
        )
        await self._provider_stop()

    async def _handle_audio(
        self,
        payload: object,
        max_bytes: int,
        state: _RelayState,
        loop: asyncio.AbstractEventLoop,
    ) -> bool:
        assert isinstance(payload, bytes)
        if len(payload) > self.settings.voice_stream_max_frame_bytes:
            await self._emit(
                VoiceEvent(
                    "error",
                    "That audio frame was too large. Please try again.",
                )
            )
            return False
        if self.bytes_received + len(payload) > max_bytes:
            await self._emit(
                VoiceEvent(
                    "error",
                    "That's the 2-minute recording limit. Review the "
                    "transcript, then submit when ready.",
                )
            )
            if not state.stopping:
                await self._begin_stop(state, loop)
            return True
        self.bytes_received += len(payload)
        if not state.stopping:
            try:
                await self.provider.send_audio(payload)
            except Exception:
                await self._emit(VoiceEvent("error", FRIENDLY_STREAM_ERROR))
                return False
        return True

    async def _handle_text(
        self,
        payload: object,
        state: _RelayState,
        loop: asyncio.AbstractEventLoop,
    ) -> None:
        if not isinstance(payload, str):
            return
        if _parse_command(payload) == "stop" and not state.stopping:
            await self._begin_stop(state, loop)

    async def _handle_event(
        self,
        kind: str,
        payload: object,
        max_bytes: int,
        state: _RelayState,
        loop: asyncio.AbstractEventLoop,
    ) -> bool:
        """Dispatch one queue event; return False to end the relay loop."""
        if kind == "audio":
            return await self._handle_audio(payload, max_bytes, state, loop)
        if kind == "text":
            await self._handle_text(payload, state, loop)
            return True
        if kind == "provider":
            assert isinstance(payload, VoiceEvent)
            await self._emit(payload, sanitize=True)
            if payload.type == "done":
                self.done_sent = True
                return False
            return payload.type != "error"
        if kind == "provider_failed":
            await self._emit(VoiceEvent("error", FRIENDLY_STREAM_ERROR))
            return False
        if kind in ("disconnect", "idle"):
            if kind == "idle" and not state.stopping:
                await self._emit(
                    VoiceEvent(
                        "error",
                        "We stopped listening after a pause. You can type "
                        "your answer or try again.",
                    )
                )
            return False
        if kind == "provider_closed":
            return False
        return True

    async def _provider_stop(self) -> None:
        try:
            await self.provider.send_stop()
        except Exception:
            await self._emit(VoiceEvent("error", FRIENDLY_STREAM_ERROR))

    async def _emit(self, event: VoiceEvent, *, sanitize: bool = False) -> None:
        if sanitize and event.type == "error":
            # Provider errors are never forwarded verbatim.
            event = VoiceEvent("error", FRIENDLY_STREAM_ERROR)
        try:
            result = self._send_event({"type": event.type, "text": event.text})
            if asyncio.iscoroutine(result) or isinstance(result, asyncio.Future):
                await result
        except Exception:
            # The browser went away; shutdown continues below.
            return

    async def _emit_done(self) -> None:
        if self.done_sent:
            return
        self.done_sent = True
        try:
            result = self._send_event({"type": "done", "text": ""})
            if asyncio.iscoroutine(result) or isinstance(result, asyncio.Future):
                await result
        except Exception:
            return


def _parse_command(text: str) -> str:
    try:
        payload = json.loads(text)
    except (TypeError, ValueError):
        return ""
    if not isinstance(payload, dict):
        return ""
    return str(payload.get("type") or "").lower()
