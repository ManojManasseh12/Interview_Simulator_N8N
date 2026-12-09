#!/usr/bin/env python3
"""Mint a JWT for the interview API.

Examples
--------
Admin (hiring manager) token valid for the configured default lifetime::

    python scripts/mint_token.py --subject manager --role admin

Candidate token scoped to one interview::

    python scripts/mint_token.py --subject jane --role candidate --session INT-AB12CD
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.auth import create_access_token  # noqa: E402
from app.core.config import get_settings  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Mint an interview API JWT")
    parser.add_argument("--subject", required=True, help="User identifier / name")
    parser.add_argument(
        "--role", choices=["admin", "candidate"], default="candidate"
    )
    parser.add_argument(
        "--session",
        default="",
        help="Session id a candidate token may access (required for candidates)",
    )
    parser.add_argument(
        "--expires-minutes",
        type=int,
        default=None,
        help="Override JWT_EXPIRE_MINUTES",
    )
    parser.add_argument(
        "--secret",
        default="",
        help="Override JWT_SECRET (defaults to the configured value)",
    )
    args = parser.parse_args()

    if args.role == "candidate" and not args.session.strip():
        print("Candidate tokens must be scoped with --session.", file=sys.stderr)
        return 2

    settings = get_settings()
    if args.secret.strip():
        settings.jwt_secret = args.secret.strip()
    if settings.auth_disabled:
        print(
            "Warning: AUTH_DISABLED=true, so the API ignores tokens right now. "
            "Set AUTH_DISABLED=false to enforce them.",
            file=sys.stderr,
        )
    if settings.auth_enabled:
        print(
            "Warning: Supabase Auth is enabled, so the API only accepts "
            "Supabase-issued tokens. This local token will be rejected.",
            file=sys.stderr,
        )

    token = create_access_token(
        subject=args.subject.strip(),
        role=args.role,
        session_id=args.session.strip() or None,
        expires_minutes=args.expires_minutes,
        settings=settings,
    )
    print(token)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
