"""Voice ticket and live streaming WebSocket endpoints.

The ticket endpoint is protected by normal authentication and the same
per-session ownership check as every other session route. The WebSocket then
authenticates with that single-use ticket only, because browsers cannot attach
an ``Authorization`` header to a WebSocket handshake.

Nothing here touches interview state: audio becomes text, the candidate edits
it, and only the existing ``POST /answers`` route submits it for scoring.
"""

from __future__ import annotations

import asyncio
import logging

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    WebSocket,
    WebSocketDisconnect,
)

from app.api.deps import get_app_settings, get_repository
from app.core.auth import require_session_access
from app.core.config import Settings
from app.db.repository import InterviewRepository
from app.services.voice_stream import (
    FRIENDLY_STREAM_ERROR,
    VoiceRelay,
    VoiceTicketError,
    VoiceTicketStore,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["voice"])
ws_router = APIRouter(tags=["voice"])

_EXPIRED_MESSAGE = (
    "This voice session expired before it connected. Try again or type your answer."
)
_BUSY_MESSAGE = "A voice recording is already active for this interview."
_CAPACITY_MESSAGE = (
    "Voice input is busy right now. You can type your answer or try again."
)
_ORIGIN_MESSAGE = "Voice input can't connect from this page. Please type your answer."
_UNAVAILABLE_MESSAGE = (
    "Live voice input isn't available right now. You can type your answer."
)


@router.post("/sessions/{session_id}/voice-ticket")
def create_voice_ticket(
    session_id: str,
    request: Request,
    repository: InterviewRepository = Depends(get_repository),
    settings: Settings = Depends(get_app_settings),
    user: dict = Depends(require_session_access),
) -> dict:
    """Mint a single-use, short-lived ticket for the voice WebSocket."""
    if not settings.voice_stream_available:
        raise HTTPException(status_code=503, detail=_UNAVAILABLE_MESSAGE)

    state = repository.load_state(session_id)
    if state is None:
        raise HTTPException(status_code=404, detail="Interview not found")
    if state.completed:
        raise HTTPException(status_code=409, detail="Interview is already complete")

    store: VoiceTicketStore = request.app.state.voice_ticket_store
    ticket = store.mint(
        session_id,
        subject=str(user.get("sub") or user.get("email") or ""),
    )
    return {
        "ticket": ticket.ticket,
        "expires_in": settings.voice_ticket_ttl_seconds,
        "sample_rate": settings.voice_stream_sample_rate,
        "max_seconds": settings.voice_stream_max_seconds,
        "max_frame_bytes": settings.voice_stream_max_frame_bytes,
    }


@ws_router.websocket("/ws/voice")
async def voice_stream(websocket: WebSocket) -> None:
    """Relay binary PCM16 frames to the provider and JSON events back.

    The client authenticates by sending ``{"type": "auth", "ticket": "…"}`` as
    its first message, so the ticket never appears in a URL or access log. The
    server answers with ``{"type": "ready"}`` once the session is admitted.

    Close codes:

    * ``4401`` — missing, unknown, used, or expired ticket.
    * ``4403`` — the browser ``Origin`` is not in the allowed list.
    * ``4409`` — another socket is already active for this session.
    * ``4429`` — the worker-wide concurrent-socket cap is full.
    * ``1011`` — the provider is not configured or could not be reached.
    """
    await websocket.accept()
    settings: Settings = websocket.app.state.settings
    store: VoiceTicketStore = websocket.app.state.voice_ticket_store

    if not _origin_allowed(websocket, settings):
        logger.info("Rejected voice socket from a disallowed origin")
        await _close_with_error(websocket, _ORIGIN_MESSAGE, 4403)
        return

    ticket = await _read_auth_message(websocket, settings)
    try:
        grant = store.consume(ticket)
    except VoiceTicketError as exc:
        logger.info("Rejected voice socket: %s", exc)
        await _close_with_error(websocket, _EXPIRED_MESSAGE, 4401)
        return

    session_id = grant.session_id
    guard = websocket.app.state.voice_session_guard
    admission = await guard.acquire(session_id)
    if admission == "session":
        await _close_with_error(websocket, _BUSY_MESSAGE, 4409)
        return
    if admission == "capacity":
        await _close_with_error(websocket, _CAPACITY_MESSAGE, 4429)
        return

    try:
        repository: InterviewRepository = websocket.app.state.repository
        state = repository.load_state(session_id)
        if state is None or state.completed:
            await _close_with_error(websocket, _EXPIRED_MESSAGE, 4401)
            return

        if not settings.voice_stream_available:
            await _close_with_error(websocket, _UNAVAILABLE_MESSAGE, 1011)
            return

        factory = getattr(websocket.app.state, "voice_stream_factory", None)
        if factory is None:
            await _close_with_error(websocket, _UNAVAILABLE_MESSAGE, 1011)
            return

        # Authenticated and admitted: the client may start streaming audio.
        try:
            await websocket.send_json({"type": "ready"})
        except (WebSocketDisconnect, RuntimeError):
            return

        try:
            provider = await asyncio.wait_for(factory.open(session_id), timeout=10)
        except Exception:
            logger.warning(
                "Voice provider connection failed for session %s", session_id
            )
            await _close_with_error(websocket, FRIENDLY_STREAM_ERROR, 1011)
            return

        relay = VoiceRelay(
            settings=settings,
            provider=provider,
            send_event=websocket.send_json,
            session_id=session_id,
        )
        try:
            await relay.run(websocket.receive)
        except WebSocketDisconnect:
            pass
        except Exception:
            logger.info("Voice relay ended for session %s", session_id)
        finally:
            try:
                await websocket.close()
            except (WebSocketDisconnect, RuntimeError):
                pass
    finally:
        await guard.release(session_id)


def _origin_allowed(websocket: WebSocket, settings: Settings) -> bool:
    """Validate the browser Origin; a missing Origin is allowed for CLI clients.

    A browser cannot forge ``Origin``, so a mismatched value is a strong signal
    that another page is trying to open the socket. Non-browser clients (tests,
    CLIs) do not send one and still need a valid ticket.
    """
    origin = websocket.headers.get("origin")
    if not origin:
        return True
    return origin in settings.voice_ws_origin_list


async def _read_auth_message(websocket: WebSocket, settings: Settings) -> str | None:
    """Read the first frame and pull out the ticket from an auth message."""
    try:
        message = await asyncio.wait_for(
            websocket.receive_json(),
            timeout=settings.voice_stream_auth_timeout_seconds,
        )
    except (asyncio.TimeoutError, WebSocketDisconnect, RuntimeError, ValueError):
        return None
    if not isinstance(message, dict) or message.get("type") != "auth":
        return None
    ticket = message.get("ticket")
    return ticket if isinstance(ticket, str) and ticket else None


async def _close_with_error(
    websocket: WebSocket, message: str, code: int
) -> None:
    """Send a friendly error, a terminating ``done``, then close."""
    try:
        await websocket.send_json({"type": "error", "text": message})
        await websocket.send_json({"type": "done", "text": ""})
    except (WebSocketDisconnect, RuntimeError):
        pass
    try:
        await websocket.close(code=code)
    except (WebSocketDisconnect, RuntimeError):
        pass
