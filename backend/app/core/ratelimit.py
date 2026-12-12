"""In-process sliding-window rate limiting for LLM-backed endpoints.

This is a deliberately small guard so one client cannot drain LLM quota from a
single worker. Multi-worker deployments should also rate-limit at the edge.

Identity is a hash of the Authorization header (raw tokens never sit in memory)
or the client IP. Implemented as pure ASGI so streaming responses are not
buffered.
"""

from __future__ import annotations

import hashlib
import re
import threading
import time
from collections import deque
from typing import Any, Callable

from starlette.datastructures import Headers
from starlette.responses import JSONResponse

from app.core.config import Settings, get_settings

_SESSION_TURN = re.compile(r"^/api/sessions/[^/]+/answers$")
_SESSION_START = re.compile(r"^/api/sessions/[^/]+/start$")
_SESSION_TRANSCRIPTION = re.compile(r"^/api/sessions/[^/]+/transcribe$")
_SESSION_VOICE_TICKET = re.compile(r"^/api/sessions/[^/]+/voice-ticket$")
_SESSION_REPORT = re.compile(r"^/api/sessions/[^/]+/report(?:\.pdf)?$")


def is_limited(method: str, path: str) -> bool:
    """True for endpoints that call an AI provider, build a report, or create a session."""
    if method == "OPTIONS":
        return False
    if method == "POST" and path.rstrip("/") == "/api/sessions":
        return True
    if method == "POST" and (
        _SESSION_TURN.match(path)
        or _SESSION_START.match(path)
        or _SESSION_TRANSCRIPTION.match(path)
        or _SESSION_VOICE_TICKET.match(path)
    ):
        return True
    if method == "GET" and _SESSION_REPORT.match(path):
        return True
    return False


class SlidingWindowLimiter:
    """Count requests per (path, identity) inside a rolling window."""

    def __init__(
        self,
        window_s: float = 60.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.window_s = window_s
        self._clock = clock
        self._lock = threading.Lock()
        self._buckets: dict[tuple[str, str], deque[float]] = {}

    def allow(self, key: str, path: str, limit: int) -> bool:
        if limit <= 0:
            return True
        now = self._clock()
        cutoff = now - self.window_s
        with self._lock:
            bucket = self._buckets.setdefault((path, key), deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                return False
            bucket.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


def _identity(scope: dict[str, Any]) -> str:
    authorization = Headers(scope=scope).get("authorization", "")
    if authorization:
        digest = hashlib.sha256(authorization.encode("utf-8")).hexdigest()
        return f"token:{digest[:32]}"
    client = scope.get("client")
    host = client[0] if client else "unknown"
    return f"ip:{host}"


class RateLimitMiddleware:
    """ASGI middleware that returns 429 with ``Retry-After``."""

    def __init__(self, app, settings: Settings | None = None) -> None:
        self.app = app
        self.settings = settings or get_settings()
        self.limiter = SlidingWindowLimiter(self.settings.rate_limit_window_seconds)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        method = scope.get("method", "GET")
        path = scope.get("path", "")
        if not is_limited(method, path):
            await self.app(scope, receive, send)
            return

        if not self.limiter.allow(
            _identity(scope), path, self.settings.rate_limit_per_minute
        ):
            response = JSONResponse(
                status_code=429,
                content={
                    "detail": "Too many requests. Wait a minute and try again."
                },
                headers={"Retry-After": str(int(self.settings.rate_limit_window_seconds))},
            )
            await response(scope, receive, send)
            return

        await self.app(scope, receive, send)
