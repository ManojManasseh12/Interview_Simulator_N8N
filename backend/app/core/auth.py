"""JWT authentication and per-session authorization for the FastAPI backend.

Local/demo default: ``AUTH_DISABLED=true`` so every request is an admin.
Production: set ``AUTH_DISABLED=false`` and a strong ``JWT_SECRET``.

Tokens carry a role:

- ``admin``     — hiring manager: create/list/delete any interview.
- ``candidate`` — may only read and answer the session in its ``session_id``.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from fastapi import Depends, HTTPException, Request

from app.core.config import Settings, get_settings

ISSUER = "interview-simulator"
_UNAUTHORIZED_HEADERS = {"WWW-Authenticate": "Bearer"}


def _settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or get_settings()


def create_access_token(
    *,
    subject: str,
    role: str = "candidate",
    session_id: str | None = None,
    expires_minutes: int | None = None,
    settings: Settings | None = None,
) -> str:
    """Mint a signed HS256 token for the API."""
    settings = settings or get_settings()
    now = datetime.now(timezone.utc)
    expire = now + timedelta(
        minutes=expires_minutes
        if expires_minutes is not None
        else settings.jwt_expire_minutes
    )
    claims: dict[str, Any] = {
        "sub": subject,
        "role": role,
        "iss": ISSUER,
        "iat": now,
        "exp": expire,
    }
    if session_id:
        claims["session_id"] = session_id
    return jwt.encode(claims, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_token(token: str, settings: Settings | None = None) -> dict[str, Any]:
    """Verify signature/expiry and return claims. Raises ``jwt.PyJWTError``."""
    settings = settings or get_settings()
    return jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[settings.jwt_algorithm],
        issuer=ISSUER,
        options={"require": ["exp", "sub"]},
    )


def _unauthorized(detail: str = "Not authenticated") -> HTTPException:
    return HTTPException(status_code=401, detail=detail, headers=_UNAUTHORIZED_HEADERS)


def get_current_user(request: Request) -> dict[str, Any]:
    """FastAPI dependency: verified claims, or a dev admin when auth is off."""
    settings = _settings(request)
    if settings.auth_disabled:
        return {"sub": "dev", "role": "admin", "session_id": None}

    header = request.headers.get("Authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise _unauthorized()

    try:
        claims = decode_token(token.strip(), settings)
    except jwt.PyJWTError:
        raise _unauthorized("Invalid or expired token")

    if claims.get("role") not in {"admin", "candidate"}:
        raise _unauthorized("Invalid role")
    return claims


def require_admin(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin role required")
    return user


def require_session_access(
    session_id: str,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Admin can access any session; a candidate only its own token's session."""
    if user.get("role") == "admin":
        return user
    if user.get("session_id") != session_id:
        raise HTTPException(status_code=403, detail="Not allowed to access this session")
    return user
