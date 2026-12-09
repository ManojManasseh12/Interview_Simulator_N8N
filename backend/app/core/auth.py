"""Authentication and per-session authorization for the FastAPI backend.

Two modes are supported, in this order:

1. **Supabase Auth** (preferred) — when ``SUPABASE_AUTH_JWKS_URL`` is set the
   API only trusts Supabase-issued access tokens. The frontend signs users in
   with the anon key; the backend fetches the project's public JWKS, verifies
   signature, issuer and expiry, and mirrors the account into
   ``public.profiles``. This mirrors ``apifix-ai`` and never sees passwords.
2. **Local/demo** — without Supabase auth, ``AUTH_DISABLED=true`` makes every
   request an admin. Setting ``AUTH_DISABLED=false`` switches to the original
   HS256 bearer tokens minted by ``create_access_token``.

Local HS256 tokens carry a role:

- ``admin``     — hiring manager: create/list/delete any interview.
- ``candidate`` — may only read and answer the session in its ``session_id``.

A verified Supabase user is treated as a workspace ``admin``: signing in grants
access to the hiring-manager UI. Per-user session ownership can be layered on
later with custom Supabase claims without changing the database tables.
"""

from __future__ import annotations

import logging
import threading
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from fastapi import Depends, HTTPException, Request
from jwt import PyJWKClient

from app.core.config import Settings, get_settings
from app.db.profiles import record_login

logger = logging.getLogger(__name__)

ISSUER = "interview-simulator"
_UNAUTHORIZED_HEADERS = {"WWW-Authenticate": "Bearer"}

# How long the fetched Supabase JWKS document stays cached before a refresh.
_JWKS_CACHE_LIFETIME_S = 3600
# Clock skew tolerated when checking the ``exp`` claim.
_TOKEN_LEEWAY_S = 30

_jwk_clients: dict[str, PyJWKClient] = {}
_jwk_lock = threading.Lock()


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
    """Mint a signed HS256 token for the local API mode."""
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
    """Verify a local HS256 token. Raises ``jwt.PyJWTError``."""
    settings = settings or get_settings()
    return jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[settings.jwt_algorithm],
        issuer=ISSUER,
        options={"require": ["exp", "sub"]},
    )


def _get_jwk_client(settings: Settings) -> PyJWKClient:
    """Return a cached JWKS client for the configured Supabase project."""
    url = settings.supabase_auth_jwks_url.strip()
    with _jwk_lock:
        client = _jwk_clients.get(url)
        if client is None:
            client = PyJWKClient(
                url,
                cache_jwk_set=True,
                lifespan=_JWKS_CACHE_LIFETIME_S,
            )
            _jwk_clients[url] = client
        return client


def _decode_supabase_token(token: str, settings: Settings) -> dict[str, Any]:
    """Verify a Supabase access token and return its claims.

    The allowed algorithm is taken from the matched JWKS key itself, so a
    token signed with an unexpected algorithm can never pass.
    """
    signing_key = _get_jwk_client(settings).get_signing_key_from_jwt(token)
    algorithm = getattr(signing_key, "algorithm_name", None) or "ES256"
    return jwt.decode(
        token,
        signing_key.key,
        algorithms=[algorithm],
        audience="authenticated",
        issuer=settings.auth_issuer,
        leeway=_TOKEN_LEEWAY_S,
        options={"require": ["exp", "sub"]},
    )


def _unauthorized(detail: str = "Not authenticated") -> HTTPException:
    return HTTPException(status_code=401, detail=detail, headers=_UNAUTHORIZED_HEADERS)


def _bearer_token(request: Request) -> str:
    header = request.headers.get("Authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise _unauthorized()
    return token.strip()


def _supabase_user(request: Request, settings: Settings) -> dict[str, Any]:
    """Verify the bearer token against the Supabase JWKS."""
    token = _bearer_token(request)
    try:
        claims = _decode_supabase_token(token, settings)
    except jwt.PyJWKClientError:
        # JWKS unreachable or no matching key: fail closed, but log why.
        logger.warning("Could not verify token against the auth JWKS", exc_info=True)
        raise _unauthorized("Token verification failed")
    except jwt.PyJWTError as exc:
        # Bad signature, expired, wrong issuer/audience, missing claims. Log at
        # warning so a misconfiguration (e.g. missing ES256 crypto backend) is
        # visible instead of looking like a user's expired session.
        logger.warning(
            "Rejected invalid Supabase access token: %s: %s",
            type(exc).__name__,
            exc,
        )
        raise _unauthorized("Invalid or expired token")

    user = {
        "user_id": claims["sub"],
        "sub": claims["sub"],
        "email": claims.get("email"),
        # Signed-in workspace users can manage interviews. The original
        # role/session_id claims still apply to local HS256 tokens below.
        "role": "admin",
        "supabase_role": claims.get("role"),
        "app_metadata": claims.get("app_metadata"),
        "session_id": None,
    }
    # Mirror the account into public.profiles so signed-in users show up in
    # the Supabase Table Editor (auth.users is not exposed there).
    record_login(
        user,
        settings=settings,
        repository=getattr(request.app.state, "repository", None),
    )
    return user


def get_current_user(request: Request) -> dict[str, Any]:
    """FastAPI dependency: verified claims, a dev admin, or a 401.

    Supabase auth takes precedence when configured; otherwise the original
    ``AUTH_DISABLED`` / local-JWT behaviour is preserved for tests and demos.
    """
    settings = _settings(request)

    if settings.auth_enabled:
        return _supabase_user(request, settings)

    if settings.auth_disabled:
        return {"sub": "dev", "role": "admin", "session_id": None}

    token = _bearer_token(request)
    try:
        claims = decode_token(token, settings)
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
