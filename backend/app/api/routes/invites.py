"""Invite endpoint for n8n.

The hiring-manager form lives in n8n. After the form submits, n8n calls this
endpoint with a shared ``X-Service-Token`` (it cannot mint a Supabase JWT), then
emails the returned ``invite_url`` to the candidate.

Creating an invite deliberately does not call the LLM: the session stays in the
``invited`` state until the candidate signs in, fills the pre-interview form,
and calls ``POST /api/sessions/{id}/start``.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException

from app.ai.interviewer import InterviewEngine, InterviewError
from app.api.deps import get_app_settings, get_engine, get_repository
from app.api.schemas import InviteCreate, InviteResponse
from app.core.auth import require_service
from app.core.config import Settings
from app.db.repository import InterviewRepository

router = APIRouter(prefix="/invites", tags=["invites"])


@router.post("", status_code=201, response_model=InviteResponse)
def create_invite(
    body: InviteCreate,
    engine: InterviewEngine = Depends(get_engine),
    repository: InterviewRepository = Depends(get_repository),
    settings: Settings = Depends(get_app_settings),
    _: None = Depends(require_service),
) -> InviteResponse:
    if not settings.invites_enabled:
        raise HTTPException(status_code=503, detail="Invites are not configured")

    days = body.expires_in_days or settings.invite_expiry_days
    expires_at = datetime.now(timezone.utc) + timedelta(days=days)
    try:
        state = engine.create_invited_session(
            job_title=body.job_title,
            job_description=body.job_description,
            seniority=body.seniority,
            candidate_name=body.candidate_name,
            candidate_email=body.candidate_email,
            expires_at=expires_at,
        )
    except InterviewError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    repository.save_state(state)
    session_id = state.session.session_id
    return InviteResponse(
        session_id=session_id,
        status=state.session.status,
        candidate_email=state.session.candidate_email,
        invite_url=f"{settings.frontend_origin}/interviews/{session_id}",
        expires_at=expires_at.isoformat(),
    )
