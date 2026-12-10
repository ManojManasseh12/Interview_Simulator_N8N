"""Who am I?

The frontend uses this to hide hiring-manager navigation from candidates. It
is presentation only; every protected endpoint re-checks the role server-side.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request

from app.core.auth import get_current_user

router = APIRouter(tags=["auth"])


@router.get("/me")
def me(
    request: Request, user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, Any]:
    session_id = user.get("session_id")
    email = (user.get("email") or "").strip().lower()

    # Email-matched candidates have no session_id claim yet. Point them at
    # their most recent open invite so the UI can offer a direct link.
    repository = getattr(request.app.state, "repository", None)
    if user.get("role") == "candidate" and not session_id and repository is not None:
        for summary in repository.list_sessions(limit=100):
            if (
                (summary.get("candidate_email") or "").strip().lower() == email
                and summary.get("status") in {"invited", "in_progress"}
            ):
                session_id = summary["session_id"]
                break

    return {
        "email": user.get("email"),
        "role": user.get("role"),
        "session_id": session_id,
    }
