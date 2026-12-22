"""Interview session endpoints.

Authorization:
- ``POST /sessions``, ``GET /sessions``, ``DELETE`` require the ``admin`` role.
- ``GET``, ``answers``, ``report`` require admin or the matching candidate token.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
)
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
from app.services.voice import (
    VoiceClient,
    VoiceEmpty,
    VoiceError,
    VoiceRateLimited,
    VoiceTooLarge,
    VoiceTooLong,
    VoiceUnavailable,
    VoiceUnsupported,
)

logger = logging.getLogger(__name__)


def _llm_failure(
    exc: InterviewError,
    message: str = "We couldn't evaluate your answer. Please retry.",
    code: str = "evaluation_failed",
) -> HTTPException:
    """Log provider details server-side and return a safe message to clients.

    The raw error names every provider that failed and often includes billing
    state. That is useful in the logs, not in the candidate's browser.
    """
    logger.exception("Interview engine call failed: %s", exc)
    return HTTPException(
        status_code=502,
        detail={"message": message, "code": code},
    )

router = APIRouter(prefix="/sessions", tags=["sessions"])


def _load_or_404(repository: InterviewRepository, session_id: str) -> InterviewState:
    state = repository.load_state(session_id)
    if state is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return state


def _is_admin(user: dict) -> bool:
    return user.get("role") == "admin"


#: Fields a candidate may see on each turn. Scores, decisions, off-topic
#: flags, strengths, gaps and why-notes are reviewer evidence and never leave
#: the server for a candidate (the UI hiding them is not an access control).
_CANDIDATE_TURN_FIELDS = (
    "turn_number",
    "competency",
    "question",
    "answer",
    "no_answer",
    "skipped",
)


def _viewer_state(state: InterviewState, user: dict) -> dict:
    """Serialize a session for the caller's role."""
    payload = state.model_dump(mode="json")
    if _is_admin(user):
        return payload
    payload["history"] = [
        {field: entry[field] for field in _CANDIDATE_TURN_FIELDS if field in entry}
        for entry in payload.get("history", [])
    ]
    # The scoring rubric (anchors) is reviewer-only, like weights and scores.
    session = payload.get("session")
    if isinstance(session, dict) and isinstance(session.get("competencies"), list):
        session["competencies"] = [
            {key: value for key, value in competency.items() if key != "anchors"}
            for competency in session["competencies"]
            if isinstance(competency, dict)
        ]
    return payload


def _viewer_turn(entry: dict, user: dict) -> dict:
    if _is_admin(user):
        return entry
    return {field: entry[field] for field in _CANDIDATE_TURN_FIELDS if field in entry}


def _require_report_access(user: dict) -> None:
    if not _is_admin(user):
        raise HTTPException(
            status_code=403,
            detail="Scored reports are only available to the hiring team",
        )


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
        raise _llm_failure(
            exc,
            "We couldn't prepare the interview. Please retry.",
            code="setup_failed",
        ) from exc
    repository.save_state(state)
    return state.model_dump(mode="json")


@router.get("")
def list_sessions(
    repository: InterviewRepository = Depends(get_repository),
    _: dict = Depends(require_admin),
    q: str | None = Query(default=None, max_length=120),
    status: str | None = Query(default=None, max_length=32),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> list[dict]:
    return repository.list_sessions(
        limit=limit, offset=offset, q=q, status=status
    )


@router.get("/{session_id}")
def get_session(
    session_id: str,
    repository: InterviewRepository = Depends(get_repository),
    user: dict = Depends(require_session_access),
) -> dict:
    return _viewer_state(_load_or_404(repository, session_id), user)


@router.post("/{session_id}/start")
def start_session(
    session_id: str,
    body: ProfileCreate,
    engine: InterviewEngine = Depends(get_engine),
    repository: InterviewRepository = Depends(get_repository),
    user: dict = Depends(require_session_access),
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
        raise _llm_failure(
            exc,
            "We couldn't start the interview. Please retry.",
            code="setup_failed",
        ) from exc

    repository.save_state(state)
    return _viewer_state(state, user)


@router.post("/{session_id}/answers", response_model=TurnResponse)
def submit_answer(
    session_id: str,
    body: AnswerCreate,
    background: BackgroundTasks,
    engine: InterviewEngine = Depends(get_engine),
    repository: InterviewRepository = Depends(get_repository),
    settings: Settings = Depends(get_app_settings),
    user: dict = Depends(require_session_access),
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
        state = engine.submit_answer(state, body.answer, skip=body.skip)
    except InterviewError as exc:
        raise _llm_failure(exc) from exc
    repository.save_state(state)

    if state.completed and state.session.candidate_email:
        # Never block the candidate's response on email delivery.
        background.add_task(_notify_hiring_manager, settings, state)

    turn = _viewer_turn(state.history[-1].model_dump(mode="json"), user)
    return TurnResponse(
        state=_viewer_state(state, user),
        turn=turn,
        completed=state.completed,
        next_question=state.current_question,
    )


@router.post("/{session_id}/transcribe")
async def transcribe_answer(
    session_id: str,
    audio: UploadFile = File(...),
    duration_ms: int | None = Form(default=None),
    repository: InterviewRepository = Depends(get_repository),
    settings: Settings = Depends(get_app_settings),
    _: dict = Depends(require_session_access),
) -> dict:
    """Turn a short audio clip into text for the existing answer box.

    Voice is an input method only: the transcript is returned to the browser,
    where the candidate can edit it before submitting through ``/answers``.
    Nothing here changes the interview state, and audio is never stored.
    """
    state = _load_or_404(repository, session_id)
    if state.completed:
        raise HTTPException(status_code=409, detail="Interview is already complete")
    if settings.voice_stt_mode == "browser":
        raise HTTPException(
            status_code=503,
            detail="Server transcription is turned off. You can type your answer.",
        )

    payload = await audio.read(settings.voice_max_bytes + 1)
    if len(payload) > settings.voice_max_bytes:
        raise HTTPException(
            status_code=413,
            detail="That recording is too large. Keep it under a couple of minutes.",
        )
    content_type = audio.content_type or ""

    try:
        result = VoiceClient(settings=settings).transcribe(
            payload, content_type, duration_ms=duration_ms
        )
    except VoiceTooLarge as exc:
        raise HTTPException(
            status_code=413,
            detail="That recording is too large. Keep it under a couple of minutes.",
        ) from exc
    except VoiceUnsupported as exc:
        raise HTTPException(
            status_code=415,
            detail="That audio format is not supported. Please type your answer.",
        ) from exc
    except (VoiceEmpty, VoiceTooLong) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except VoiceRateLimited as exc:
        logger.warning("All configured speech-to-text providers are rate-limited")
        raise HTTPException(
            status_code=429,
            detail=(
                "Transcription is rate-limited right now. Please wait and try "
                "again, or type your answer."
            ),
        ) from exc
    except VoiceUnavailable as exc:
        logger.warning("Voice transcription unavailable: %s", exc)
        raise HTTPException(
            status_code=502,
            detail="We couldn't transcribe that. Please type it or retry.",
        ) from exc
    except VoiceError as exc:
        logger.warning("Voice transcription failed: %s", exc)
        raise HTTPException(
            status_code=502,
            detail="We couldn't transcribe that. Please type it or retry.",
        ) from exc

    logger.info(
        "Transcribed %d bytes for session %s with %s",
        len(payload),
        session_id,
        result.provider,
    )
    return {"text": result.text, "provider": result.provider}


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
    user: dict = Depends(require_session_access),
) -> dict:
    _require_report_access(user)
    state = _load_or_404(repository, session_id)
    return _get_report(state, engine, repository).model_dump(mode="json")


@router.get("/{session_id}/report.pdf")
def get_report_pdf(
    session_id: str,
    engine: InterviewEngine = Depends(get_engine),
    repository: InterviewRepository = Depends(get_repository),
    user: dict = Depends(require_session_access),
) -> Response:
    _require_report_access(user)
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
