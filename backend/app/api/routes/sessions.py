"""Interview session endpoints.

Authorization:
- ``POST /sessions``, ``GET /sessions``, ``DELETE`` require the ``admin`` role.
- ``GET``, ``answers``, ``report`` require admin or the matching candidate token.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import Response as FastAPIResponse

from app.ai.interviewer import InterviewEngine, InterviewError
from app.ai.report import ReportError, build_report
from app.ai.schemas import InterviewState
from app.api.deps import get_engine, get_repository
from app.api.schemas import AnswerCreate, SessionCreate, TurnResponse
from app.core.auth import require_admin, require_session_access
from app.db.repository import InterviewRepository
from app.services.pdf import render_report_pdf

router = APIRouter(prefix="/sessions", tags=["sessions"])


def _load_or_404(repository: InterviewRepository, session_id: str) -> InterviewState:
    state = repository.load_state(session_id)
    if state is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return state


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
        raise HTTPException(status_code=502, detail=str(exc)) from exc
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


@router.post("/{session_id}/answers", response_model=TurnResponse)
def submit_answer(
    session_id: str,
    body: AnswerCreate,
    engine: InterviewEngine = Depends(get_engine),
    repository: InterviewRepository = Depends(get_repository),
    _: dict = Depends(require_session_access),
) -> TurnResponse:
    state = _load_or_404(repository, session_id)
    if state.completed:
        raise HTTPException(status_code=409, detail="Interview is already complete")
    try:
        state = engine.submit_answer(state, body.answer)
    except InterviewError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    repository.save_state(state)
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
