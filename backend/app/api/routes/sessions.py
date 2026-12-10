"""Interview session endpoints.

Authorization:
- ``POST /sessions``, ``GET /sessions``, ``DELETE`` require the ``admin`` role.
- ``GET``, ``answers``, ``report`` require admin or the matching candidate token.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response
from fastapi.responses import Response as FastAPIResponse

from app.ai.interviewer import InterviewEngine, InterviewError
from app.ai.report import ReportError, build_report
from app.ai.schemas import CandidateProfile, InterviewState
from app.api.deps import get_app_settings, get_engine, get_repository
from app.api.schemas import AnswerCreate, ProfileCreate, SessionCreate, TurnResponse
from app.core.auth import require_admin, require_session_access
from app.core.config import Settings
from app.db.repository import InterviewRepository
from app.services.n8n_client import N8NClient, N8NError
from app.services.pdf import render_report_pdf

logger = logging.getLogger(__name__)


def _llm_failure(
    exc: InterviewError,
    message: str = "We couldn't evaluate your answer. Please retry in a moment.",
) -> HTTPException:
    """Log provider details server-side and return a safe message to clients.

    The raw error names every provider that failed and often includes billing
    state. That is useful in the logs, not in the candidate's browser.
    """
    logger.exception("Interview engine call failed: %s", exc)
    return HTTPException(status_code=502, detail=message)

router = APIRouter(prefix="/sessions", tags=["sessions"])


def _load_or_404(repository: InterviewRepository, session_id: str) -> InterviewState:
    state = repository.load_state(session_id)
    if state is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return state


def _expiry(state: InterviewState) -> datetime | None:
    expires = state.session.invite_expires_at
    if expires is not None and expires.tzinfo is None:
        return expires.replace(tzinfo=timezone.utc)
    return expires


def _ensure_invite_active(state: InterviewState) -> None:
    expires = _expiry(state)
    if expires is not None and datetime.now(timezone.utc) > expires:
        raise HTTPException(
            status_code=410,
            detail="This invite has expired. Ask the hiring manager to send a new one.",
        )


def _notify_hiring_manager(settings: Settings, state: InterviewState) -> None:
    """Best-effort n8n webhook; a mail failure must never fail the answer."""
    if not settings.notify_webhook_url:
        return
    try:
        N8NClient(settings=settings).notify_completion(
            session_id=state.session.session_id,
            job_title=state.session.job_title,
            candidate_name=state.session.candidate_name,
            candidate_email=state.session.candidate_email,
            report_url=(
                f"{settings.frontend_origin}/interviews/"
                f"{state.session.session_id}"
            ),
        )
    except N8NError as exc:
        logger.warning("Could not send completion notification: %s", exc)


@router.post("", status_code=201)
def create_session(
    body: SessionCreate,
    engine: InterviewEngine = Depends(get_engine),
    repository: InterviewRepository = Depends(get_repository),
    _: dict = Depends(require_admin),
) -> dict:
    try:
        state = engine.create_session(
            job_title=body.job_title,
            job_description=body.job_description,
            seniority=body.seniority,
        )
    except InterviewError as exc:
        raise _llm_failure(exc, "We couldn't prepare the interview. Please retry in a moment.") from exc
    repository.save_state(state)
    return state.model_dump(mode="json")


@router.get("")
def list_sessions(
    repository: InterviewRepository = Depends(get_repository),
    _: dict = Depends(require_admin),
) -> list[dict]:
    return repository.list_sessions()


@router.get("/{session_id}")
def get_session(
    session_id: str,
    repository: InterviewRepository = Depends(get_repository),
    _: dict = Depends(require_session_access),
) -> dict:
    return _load_or_404(repository, session_id).model_dump(mode="json")


@router.post("/{session_id}/start")
def start_session(
    session_id: str,
    body: ProfileCreate,
    engine: InterviewEngine = Depends(get_engine),
    repository: InterviewRepository = Depends(get_repository),
    _: dict = Depends(require_session_access),
) -> dict:
    """Start an invited interview after the candidate submits their profile."""
    state = _load_or_404(repository, session_id)
    if state.completed:
        raise HTTPException(status_code=409, detail="Interview is already complete")
    if state.session.status != "invited" or state.current_question:
        raise HTTPException(status_code=409, detail="Interview has already started")
    _ensure_invite_active(state)
    if not body.consent:
        raise HTTPException(
            status_code=400,
            detail="Consent is required before the interview can start",
        )

    profile = CandidateProfile(
        current_role=body.current_role,
        years_experience=body.years_experience,
        key_skills=body.key_skills,
        bio=body.bio,
        consent=body.consent,
    )
    try:
        state = engine.start_session(state, profile)
    except InterviewError as exc:
        raise _llm_failure(exc, "We couldn't start the interview. Please retry in a moment.") from exc

    repository.save_state(state)
    return state.model_dump(mode="json")


@router.post("/{session_id}/answers", response_model=TurnResponse)
def submit_answer(
    session_id: str,
    body: AnswerCreate,
    background: BackgroundTasks,
    engine: InterviewEngine = Depends(get_engine),
    repository: InterviewRepository = Depends(get_repository),
    settings: Settings = Depends(get_app_settings),
    _: dict = Depends(require_session_access),
) -> TurnResponse:
    state = _load_or_404(repository, session_id)
    if state.completed:
        raise HTTPException(status_code=409, detail="Interview is already complete")
    if state.session.status == "invited":
        _ensure_invite_active(state)
        raise HTTPException(
            status_code=409,
            detail="Interview has not started. Submit the pre-interview form first.",
        )
    try:
        state = engine.submit_answer(state, body.answer)
    except InterviewError as exc:
        raise _llm_failure(exc) from exc
    repository.save_state(state)

    if state.completed and state.session.candidate_email:
        # Never block the candidate's response on email delivery.
        background.add_task(_notify_hiring_manager, settings, state)

    turn = state.history[-1].model_dump(mode="json")
    return TurnResponse(
        state=state.model_dump(mode="json"),
        turn=turn,
        completed=state.completed,
        next_question=state.current_question,
    )


def _get_report(
    state: InterviewState,
    engine: InterviewEngine,
    repository: InterviewRepository,
):
    if not state.completed:
        raise HTTPException(status_code=409, detail="Interview is not complete yet")
    report = repository.load_report(state.session.session_id)
    if report is None:
        try:
            report = build_report(
                state, client=engine.client, settings=engine.settings
            )
        except ReportError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        repository.save_report(report)
    return report


@router.get("/{session_id}/report")
def get_report(
    session_id: str,
    engine: InterviewEngine = Depends(get_engine),
    repository: InterviewRepository = Depends(get_repository),
    _: dict = Depends(require_session_access),
) -> dict:
    state = _load_or_404(repository, session_id)
    return _get_report(state, engine, repository).model_dump(mode="json")


@router.get("/{session_id}/report.pdf")
def get_report_pdf(
    session_id: str,
    engine: InterviewEngine = Depends(get_engine),
    repository: InterviewRepository = Depends(get_repository),
    _: dict = Depends(require_session_access),
) -> Response:
    state = _load_or_404(repository, session_id)
    report = _get_report(state, engine, repository)
    payload = render_report_pdf(report, state.history)
    return FastAPIResponse(
        content=payload,
        media_type="application/pdf",
        headers={
            "Content-Disposition": (
                f'attachment; filename="{report.session_id}_interview_report.pdf"'
            )
        },
    )


@router.delete("/{session_id}", status_code=204)
def delete_session(
    session_id: str,
    engine: InterviewEngine = Depends(get_engine),
    repository: InterviewRepository = Depends(get_repository),
    _: dict = Depends(require_admin),
) -> Response:
    if not repository.delete_session(session_id):
        raise HTTPException(status_code=404, detail="Session not found")
    engine.delete_checkpoints(session_id)
    return Response(status_code=204)
