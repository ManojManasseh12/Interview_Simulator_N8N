"""Tests for Stage 1 streaming voice (ticket auth + WebSocket relay).

A fake provider session stands in for Deepgram so these tests never touch the
network. They cover ticket lifetime, ownership, frame/duration limits, friendly
upstream errors, and clean shutdown.
"""

from __future__ import annotations

import asyncio
import json

import pytest

from app.core.auth import create_access_token
from app.services.voice_stream import (
    FRIENDLY_STREAM_ERROR,
    VoiceEvent,
    VoiceTicketError,
    VoiceTicketStore,
)
from tests.api_helpers import auth_header

SESSION_BODY = {
    "job_title": "Backend Engineer",
    "job_description": "Design APIs, model data in PostgreSQL, debug incidents.",
    "seniority": "mid",
}


class FakeProviderSession:
    """A provider connection with an in-memory event queue."""

    def __init__(self) -> None:
        self.queue: asyncio.Queue[VoiceEvent | None] = asyncio.Queue()
        self.audio: list[bytes] = []
        self.stop_called = False
        self.closed = False
        self.final_text = "Hello from the fake provider"

    async def send_audio(self, data: bytes) -> None:
        self.audio.append(data)

    async def send_stop(self) -> None:
        self.stop_called = True
        await self.queue.put(VoiceEvent("final", self.final_text))
        await self.queue.put(VoiceEvent("done", ""))

    async def events(self):
        while True:
            event = await self.queue.get()
            if event is None:
                return
            yield event

    async def aclose(self) -> None:
        self.closed = True
        try:
            self.queue.put_nowait(None)
        except asyncio.QueueFull:  # pragma: no cover
            pass


class FakeStreamFactory:
    def __init__(self, session: FakeProviderSession | None = None) -> None:
        self.session = session or FakeProviderSession()
        self.opened_for: list[str] = []

    async def open(self, session_id: str) -> FakeProviderSession:
        self.opened_for.append(session_id)
        return self.session


def _new_session(api) -> str:
    created = api.client.post("/api/sessions", json=SESSION_BODY)
    assert created.status_code == 201
    return created.json()["session"]["session_id"]


def _streaming_api(api_factory, **overrides):
    defaults = {
        "voice_stream_enabled": True,
        "deepgram_api_key": "test-deepgram-key",
    }
    defaults.update(overrides)
    return api_factory(**defaults)


def _ticket(api, session_id: str) -> dict:
    response = api.client.post(f"/api/sessions/{session_id}/voice-ticket")
    assert response.status_code == 200, response.text
    return response.json()


def _auth(ws, ticket: str) -> None:
    """Authenticate the socket with its first message (never the URL)."""
    ws.send_json({"type": "auth", "ticket": ticket})


def _ready(ws) -> None:
    assert ws.receive_json() == {"type": "ready"}


def _install_fake(api, session: FakeProviderSession) -> FakeStreamFactory:
    factory = FakeStreamFactory(session)
    api.client.app.state.voice_stream_factory = factory
    return factory


# ── ticket store (unit) ──────────────────────────────────────


def test_ticket_is_single_use():
    now = [0.0]
    store = VoiceTicketStore(
        30, clock=lambda: now[0], token_factory=lambda: "ticket-1"
    )
    ticket = store.mint("session-a", subject="candidate")

    assert ticket.expires_at == 30
    consumed = store.consume("ticket-1")
    assert consumed.session_id == "session-a"
    assert consumed.subject == "candidate"

    with pytest.raises(VoiceTicketError):
        store.consume("ticket-1")


def test_ticket_expires_after_ttl():
    now = [100.0]
    store = VoiceTicketStore(
        30, clock=lambda: now[0], token_factory=lambda: "ticket-2"
    )
    store.mint("session-a")

    now[0] += 31
    with pytest.raises(VoiceTicketError):
        store.consume("ticket-2")


def test_ticket_cannot_be_used_for_another_session():
    store = VoiceTicketStore(30, token_factory=lambda: "ticket-3")
    store.mint("session-a")

    with pytest.raises(VoiceTicketError):
        store.consume("ticket-3", session_id="session-b")
    # The mismatch still burns the ticket.
    with pytest.raises(VoiceTicketError):
        store.consume("ticket-3", session_id="session-a")


# ── ticket endpoint ──────────────────────────────────────────


def test_voice_ticket_requires_authentication(api_factory):
    api = _streaming_api(api_factory, auth_disabled=False)
    response = api.client.post("/api/sessions/INT-ANY/voice-ticket")
    assert response.status_code == 401


def test_voice_ticket_is_scoped_to_own_session(api_factory):
    api = _streaming_api(api_factory, auth_disabled=False)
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
        f"/api/sessions/{first['session']['session_id']}/voice-ticket",
        headers=candidate,
    )
    assert allowed.status_code == 200
    assert allowed.json()["ticket"]

    denied = api.client.post(
        f"/api/sessions/{second['session']['session_id']}/voice-ticket",
        headers=candidate,
    )
    assert denied.status_code == 403


def test_voice_ticket_endpoint_reports_unavailable_without_provider(api_factory):
    api = api_factory()
    session_id = _new_session(api)

    response = api.client.post(f"/api/sessions/{session_id}/voice-ticket")
    assert response.status_code == 503
    assert "type your answer" in response.json()["detail"]


def test_voice_ticket_does_not_leak_the_provider_key(api_factory):
    api = _streaming_api(api_factory)
    session_id = _new_session(api)

    response = api.client.post(f"/api/sessions/{session_id}/voice-ticket")
    assert response.status_code == 200
    assert "test-deepgram-key" not in response.text
    assert "expires_in" in response.json()


def test_health_reports_streaming_capability_without_the_key(api_factory):
    api = _streaming_api(api_factory)

    response = api.client.get("/api/health")
    assert response.status_code == 200
    streaming = response.json()["voice"]["streaming"]
    assert streaming["enabled"] is True
    assert streaming["provider"] == "deepgram"
    assert streaming["sample_rate"] == 16000
    assert "test-deepgram-key" not in response.text


def test_health_reports_streaming_disabled_by_default(api_factory):
    api = api_factory()

    streaming = api.client.get("/api/health").json()["voice"]["streaming"]
    assert streaming["enabled"] is False
    assert streaming["provider"] is None


def test_health_names_configured_voice_providers_for_consent(api_factory):
    api = _streaming_api(api_factory, groq_api_key="test-groq-key")

    voice = api.client.get("/api/health").json()["voice"]
    assert voice["providers"] == ["groq", "deepgram"]
    assert "test-groq-key" not in api.client.get("/api/health").text
    assert "test-deepgram-key" not in api.client.get("/api/health").text


def test_health_hides_providers_when_mode_is_browser_only(api_factory):
    api = _streaming_api(api_factory, voice_stt_mode="browser")

    voice = api.client.get("/api/health").json()["voice"]
    assert voice["providers"] == []


def test_voice_socket_rejects_disallowed_origin(api_factory):
    api = _streaming_api(api_factory)
    _install_fake(api, FakeProviderSession())
    session_id = _new_session(api)
    ticket = _ticket(api, session_id)["ticket"]

    with api.client.websocket_connect(
        "/ws/voice", headers={"origin": "https://evil.example"}
    ) as ws:
        assert ws.receive_json()["type"] == "error"
        assert ws.receive_json()["type"] == "done"

    # The rejected handshake does not burn the ticket.
    with api.client.websocket_connect(
        "/ws/voice", headers={"origin": "http://localhost:3000"}
    ) as ws:
        _auth(ws, ticket)
        _ready(ws)
        ws.send_text(json.dumps({"type": "stop"}))
        assert ws.receive_json()["type"] == "final"


def test_voice_socket_requires_auth_as_first_message(api_factory):
    api = _streaming_api(api_factory, voice_stream_auth_timeout_seconds=0.1)
    _install_fake(api, FakeProviderSession())
    session_id = _new_session(api)
    ticket = _ticket(api, session_id)["ticket"]

    with api.client.websocket_connect(f"/ws/voice?ticket={ticket}") as ws:
        # A ticket in the query string is ignored; the first message must auth.
        ws.send_text(json.dumps({"type": "stop"}))
        assert ws.receive_json()["type"] == "error"
        assert ws.receive_json()["type"] == "done"


def test_voice_socket_enforces_global_concurrency_cap(api_factory):
    api = _streaming_api(api_factory, voice_stream_max_concurrent=1)
    _install_fake(api, FakeProviderSession())
    first_session = _new_session(api)
    second_session = _new_session(api)
    first_ticket = _ticket(api, first_session)["ticket"]
    second_ticket = _ticket(api, second_session)["ticket"]

    with api.client.websocket_connect("/ws/voice") as ws1:
        _auth(ws1, first_ticket)
        _ready(ws1)
        with api.client.websocket_connect("/ws/voice") as ws2:
            _auth(ws2, second_ticket)
            error = ws2.receive_json()
            assert error["type"] == "error"
            assert "busy" in error["text"].lower()
            assert ws2.receive_json()["type"] == "done"
        ws1.send_text(json.dumps({"type": "stop"}))
        assert ws1.receive_json()["type"] == "final"
        assert ws1.receive_json()["type"] == "done"


# ── WebSocket relay ─────────────────────────────────────────


def test_voice_socket_rejects_unknown_and_reused_ticket(api_factory):
    api = _streaming_api(api_factory)
    _install_fake(api, FakeProviderSession())
    session_id = _new_session(api)
    ticket = _ticket(api, session_id)["ticket"]

    # Unknown ticket.
    with api.client.websocket_connect("/ws/voice") as ws:
        _auth(ws, "nope")
        assert ws.receive_json()["type"] == "error"
        assert ws.receive_json()["type"] == "done"

    # First use is accepted; the second use is rejected.
    with api.client.websocket_connect("/ws/voice") as ws:
        _auth(ws, ticket)
        _ready(ws)
        ws.send_text(json.dumps({"type": "stop"}))
        assert ws.receive_json()["type"] == "final"
        assert ws.receive_json()["type"] == "done"

    with api.client.websocket_connect("/ws/voice") as ws:
        _auth(ws, ticket)
        assert ws.receive_json()["type"] == "error"
        assert ws.receive_json()["type"] == "done"


def test_voice_socket_streams_audio_and_finalizes_on_stop(api_factory):
    api = _streaming_api(api_factory)
    session = FakeProviderSession()
    factory = _install_fake(api, session)
    session_id = _new_session(api)
    ticket = _ticket(api, session_id)["ticket"]

    frame = b"\x01\x02" * 160  # 10 ms of PCM16 at 16 kHz
    with api.client.websocket_connect("/ws/voice") as ws:
        _auth(ws, ticket)
        _ready(ws)
        ws.send_bytes(frame)
        ws.send_text(json.dumps({"type": "stop"}))
        final = ws.receive_json()
        done = ws.receive_json()

    assert factory.opened_for == [session_id]
    assert session.audio == [frame]
    assert session.stop_called is True
    assert session.closed is True
    assert final == {"type": "final", "text": "Hello from the fake provider"}
    assert done == {"type": "done", "text": ""}


def test_voice_socket_projects_partial_events(api_factory):
    api = _streaming_api(api_factory)
    session = FakeProviderSession()
    _install_fake(api, session)
    session_id = _new_session(api)
    ticket = _ticket(api, session_id)["ticket"]
    session.queue.put_nowait(VoiceEvent("partial", "Hello"))
    session.queue.put_nowait(VoiceEvent("final", "Hello world"))
    session.queue.put_nowait(VoiceEvent("done", ""))

    with api.client.websocket_connect("/ws/voice") as ws:
        _auth(ws, ticket)
        _ready(ws)
        assert ws.receive_json() == {"type": "partial", "text": "Hello"}
        assert ws.receive_json() == {"type": "final", "text": "Hello world"}
        assert ws.receive_json() == {"type": "done", "text": ""}


def test_voice_socket_rejects_oversize_frame(api_factory):
    api = _streaming_api(
        api_factory,
        voice_stream_max_frame_bytes=1024,
    )
    session = FakeProviderSession()
    _install_fake(api, session)
    session_id = _new_session(api)
    ticket = _ticket(api, session_id)["ticket"]

    with api.client.websocket_connect("/ws/voice") as ws:
        _auth(ws, ticket)
        _ready(ws)
        ws.send_bytes(b"x" * 2048)
        error = ws.receive_json()
        done = ws.receive_json()

    assert error["type"] == "error"
    assert "too large" in error["text"].lower()
    assert done["type"] == "done"
    assert session.audio == []
    assert session.closed is True


def test_voice_socket_enforces_recording_duration(api_factory):
    api = _streaming_api(
        api_factory,
        voice_stream_max_seconds=1,
        voice_stream_sample_rate=16000,
        voice_stream_max_frame_bytes=65536,
    )
    session = FakeProviderSession()
    _install_fake(api, session)
    session_id = _new_session(api)
    ticket = _ticket(api, session_id)["ticket"]

    # 16 kHz * 2 bytes * 1 second = 32_000 bytes; send slightly more.
    with api.client.websocket_connect("/ws/voice") as ws:
        _auth(ws, ticket)
        _ready(ws)
        ws.send_bytes(b"x" * 32_100)
        error = ws.receive_json()
        final = ws.receive_json()
        done = ws.receive_json()

    assert error["type"] == "error"
    assert "2-minute" in error["text"].lower() or "limit" in error["text"].lower()
    assert final == {"type": "final", "text": "Hello from the fake provider"}
    assert done["type"] == "done"
    assert session.stop_called is True
    assert session.closed is True


def test_voice_socket_maps_upstream_error_to_friendly_message(api_factory):
    api = _streaming_api(api_factory)
    session = FakeProviderSession()
    _install_fake(api, session)
    session_id = _new_session(api)
    ticket = _ticket(api, session_id)["ticket"]
    session.queue.put_nowait(VoiceEvent("error", "deepgram secret 500 detail"))

    with api.client.websocket_connect("/ws/voice") as ws:
        _auth(ws, ticket)
        _ready(ws)
        error = ws.receive_json()
        done = ws.receive_json()

    assert error == {"type": "error", "text": FRIENDLY_STREAM_ERROR}
    assert "secret" not in json.dumps(error).lower()
    assert "deepgram" not in json.dumps(error).lower()
    assert done["type"] == "done"
    assert session.closed is True


def test_voice_socket_allows_one_active_socket_per_session(api_factory):
    api = _streaming_api(api_factory)
    _install_fake(api, FakeProviderSession())
    session_id = _new_session(api)
    first = _ticket(api, session_id)["ticket"]
    second = _ticket(api, session_id)["ticket"]

    with api.client.websocket_connect("/ws/voice") as ws1:
        _auth(ws1, first)
        _ready(ws1)
        with api.client.websocket_connect("/ws/voice") as ws2:
            _auth(ws2, second)
            assert ws2.receive_json()["type"] == "error"
            assert ws2.receive_json()["type"] == "done"
        ws1.send_text(json.dumps({"type": "stop"}))
        assert ws1.receive_json()["type"] == "final"
        assert ws1.receive_json()["type"] == "done"


def test_voice_socket_idle_timeout_closes_cleanly(api_factory):
    api = _streaming_api(
        api_factory,
        voice_stream_idle_timeout_seconds=0.1,
    )
    session = FakeProviderSession()
    _install_fake(api, session)
    session_id = _new_session(api)
    ticket = _ticket(api, session_id)["ticket"]

    with api.client.websocket_connect("/ws/voice") as ws:
        _auth(ws, ticket)
        _ready(ws)
        error = ws.receive_json()
        done = ws.receive_json()

    assert error["type"] == "error"
    assert "pause" in error["text"].lower()
    assert done["type"] == "done"
    assert session.closed is True


def test_voice_socket_closes_upstream_when_client_disconnects(api_factory):
    api = _streaming_api(api_factory)
    session = FakeProviderSession()
    _install_fake(api, session)
    session_id = _new_session(api)
    ticket = _ticket(api, session_id)["ticket"]

    with api.client.websocket_connect("/ws/voice") as ws:
        _auth(ws, ticket)
        _ready(ws)
        ws.send_bytes(b"\x00\x00")

    # Leaving the context closes the client side; the provider must be closed
    # and the session guard released for the next ticket.
    assert session.closed is True

    next_session = FakeProviderSession()
    _install_fake(api, next_session)
    next_ticket = _ticket(api, session_id)["ticket"]
    with api.client.websocket_connect("/ws/voice") as ws:
        _auth(ws, next_ticket)
        _ready(ws)
        ws.send_text(json.dumps({"type": "stop"}))
        assert ws.receive_json()["type"] == "final"
    assert next_session.closed is True
