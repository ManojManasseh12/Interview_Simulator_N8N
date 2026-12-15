"""Streamlit chat UI for the adaptive interview.

``INTERVIEW_BACKEND`` selects how the UI reaches the interview engine:

- ``local`` drives :class:`InterviewEngine` in-process and persists in SQLite.
- ``n8n``   calls the n8n Cloud webhooks.
- ``api``   calls the FastAPI backend in :mod:`app.api` over HTTP.
"""

from __future__ import annotations

import json

import streamlit as st

from app.ai.interviewer import InterviewEngine, InterviewError
from app.ai.report import ReportError, build_report
from app.ai.schemas import InterviewReport, InterviewState, SessionSetup, TurnLogEntry
from app.core.config import Settings, get_settings
from app.db.repository import InterviewRepository
from app.services.api_client import ApiError, InterviewApiClient
from app.services.n8n_client import N8NClient, N8NError
from app.services.pdf import render_report_pdf

EXAMPLE_JD = """Senior Backend Engineer — Payments Platform

We are hiring a backend engineer to design and scale our payments APIs.
Responsibilities: design REST APIs, own reliability (latency, retries,
idempotency), model data in PostgreSQL, debug production incidents.
Requirements: strong Python and API design, relational databases,
distributed systems, clear communication.
"""


@st.cache_resource
def get_engine() -> InterviewEngine:
    return InterviewEngine()


@st.cache_resource
def get_n8n() -> N8NClient:
    return N8NClient()


@st.cache_resource
def get_repository() -> InterviewRepository:
    return InterviewRepository()


@st.cache_resource
def get_api() -> InterviewApiClient:
    return InterviewApiClient()


def _save_state(state: InterviewState) -> None:
    """Persist after every turn so a refresh cannot lose the interview."""
    try:
        get_repository().save_state(state)
    except Exception as exc:  # noqa: BLE001 - persistence must not break the UI
        st.warning(f"Could not save the interview locally: {exc}")


def _activate_state(state: InterviewState) -> None:
    st.session_state["interview_state"] = state
    st.session_state.pop("interview_report", None)
    st.session_state.pop("interview_boot_checked", None)
    st.query_params["session"] = state.session.session_id
    st.rerun()


def _load_stored_session(session_id: str) -> None:
    state = get_repository().load_state(session_id)
    if state is None:
        st.error(f"No stored interview {session_id!r}.")
        return
    _activate_state(state)


def _load_api_session(session_id: str) -> None:
    with st.spinner("Fetching session from the API…"):
        try:
            state = get_api().get_session(session_id)
        except ApiError as exc:
            st.error(f"Could not load session {session_id!r}: {exc}")
            return
    _activate_state(state)


def _render_api_setup(settings: Settings) -> None:
    st.markdown("### Start an interview")
    st.caption(
        "The Streamlit frontend calls the FastAPI backend. Set `AUTH_DISABLED=true` "
        "for local demos, or provide an admin `API_TOKEN`."
    )

    query_id = str(st.query_params.get("session", "")).strip()
    if query_id and not st.session_state.get("interview_boot_checked"):
        st.session_state["interview_boot_checked"] = True
        _load_api_session(query_id)

    with st.form("api_setup"):
        job_title = st.text_input("Job title", value="Backend Engineer")
        job_description = st.text_area("Job description", value=EXAMPLE_JD, height=220)
        seniority = st.selectbox("Seniority", ["junior", "mid", "senior"], index=1)
        submitted = st.form_submit_button("Start interview", type="primary")

    if submitted:
        if not job_description.strip():
            st.warning("Please paste a job description.")
            return
        with st.spinner("Preparing your interview on the API…"):
            try:
                state = get_api().create_session(
                    job_title=job_title,
                    job_description=job_description,
                    seniority=seniority,
                )
            except ApiError as exc:
                st.error(f"Could not start the interview: {exc}")
                return
        _activate_state(state)

    try:
        recent = get_api().list_sessions()[:5]
    except ApiError:
        recent = []
    if recent:
        with st.expander("Resume a stored interview", expanded=False):
            for row in recent:
                label = (
                    f"{row['session_id']} · {row['job_title']} · "
                    f"{row['turns']} turn(s) · {row['status']}"
                )
                if st.button(label, key=f"api_resume_{row['session_id']}"):
                    _load_api_session(row["session_id"])


def _session_from_n8n(data: dict) -> SessionSetup:
    competencies = data.get("competencies") or []
    if isinstance(competencies, str):
        competencies = json.loads(competencies)
    return SessionSetup(
        session_id=str(data.get("session_id", "")),
        job_title=str(data.get("job_title", "Untitled role")),
        job_description=str(data.get("job_description", "")),
        seniority=data.get("seniority", "mid"),
        competencies=competencies,
        first_question=str(data.get("first_question", "Tell me about yourself.")),
        status=str(data.get("status", "ready")),
    )


def _load_n8n_session(session_id: str) -> None:
    with st.spinner("Fetching session from n8n…"):
        try:
            data = get_n8n().get_session(session_id)
            session = _session_from_n8n(data)
        except Exception as exc:  # noqa: BLE001 - show a friendly UI error
            st.error(f"Could not load session {session_id!r}: {exc}")
            return
    state = InterviewState(session=session, current_question=session.first_question)
    _save_state(state)
    _activate_state(state)


def _apply_n8n_turn(state: InterviewState, data: dict, answer: str) -> InterviewState:
    entry = TurnLogEntry(
        turn_number=int(data.get("turn_number", state.turn_number)),
        competency=str(data.get("competency") or state.current_competency or "General"),
        question=state.current_question,
        answer=answer,
        score=int(data.get("score", 1)),
        decision=str(data.get("decision", "probe")),
        off_topic=bool(data.get("off_topic", False)),
        why_note=str(data.get("why_note", "")),
        strengths=str(data.get("strengths", "")),
        gaps=str(data.get("gaps", "")),
    )
    state.history.append(entry)
    state.completed = bool(data.get("interview_complete", False))
    if not state.completed:
        state.current_question = str(data.get("next_question", "")).strip()
        if entry.decision == "advance":
            untouched = state.untouched_competencies()
            state.current_competency = untouched[0] if untouched else ""
        else:
            state.current_competency = entry.competency
    return state


def _reset_interview() -> None:
    for key in list(st.session_state.keys()):
        if key.startswith("interview_"):
            del st.session_state[key]
    st.query_params.clear()


def _render_setup(settings: Settings) -> None:
    st.markdown("### Start an interview")
    st.caption(
        "In the full setup, a hiring manager submits this through the n8n Form Trigger. "
        "This form is the local equivalent for development and demos."
    )
    with st.form("setup"):
        job_title = st.text_input("Job title", value="Backend Engineer")
        job_description = st.text_area("Job description", value=EXAMPLE_JD, height=220)
        seniority = st.selectbox("Seniority", ["junior", "mid", "senior"], index=1)
        submitted = st.form_submit_button("Start interview", type="primary")

    if submitted:
        if not job_description.strip():
            st.warning("Please paste a job description.")
            return
        with st.spinner("Reading the job description and preparing your interview…"):
            try:
                state = get_engine().create_session(
                    job_title=job_title,
                    job_description=job_description,
                    seniority=seniority,
                )
            except InterviewError as exc:
                st.error(f"Could not start the interview: {exc}")
                return
        _save_state(state)
        _activate_state(state)

    recent = get_repository().list_sessions(limit=5)
    if recent:
        with st.expander("Resume a stored interview", expanded=False):
            for row in recent:
                label = (
                    f"{row['session_id']} · {row['job_title']} · "
                    f"{row['turns']} turn(s) · {row['status']}"
                )
                if st.button(label, key=f"resume_{row['session_id']}"):
                    _load_stored_session(row["session_id"])


def _render_n8n_loader(settings: Settings) -> None:
    st.markdown("### Load an interview")
    st.caption(
        "In n8n mode the hiring manager creates the session through the n8n Form "
        "Trigger, then shares the generated link."
    )
    query_id = str(st.query_params.get("session", "")).strip()
    if query_id and not st.session_state.get("interview_boot_checked"):
        st.session_state["interview_boot_checked"] = True
        _load_n8n_session(query_id)

    session_id = st.text_input("Session ID", value=query_id, placeholder="INT-AB12CD")
    if st.button("Load interview", type="primary"):
        if not session_id.strip():
            st.warning("Enter the session ID from the n8n form.")
            return
        _load_n8n_session(session_id.strip())


def _render_history(state: InterviewState) -> None:
    for entry in state.history:
        with st.chat_message("assistant"):
            st.markdown(entry.question)
        with st.chat_message("user"):
            st.markdown(entry.answer)
        st.info(f"**Why this follow-up:** {entry.why_note}", icon="🧭")
        with st.expander(
            f"Turn {entry.turn_number} · {entry.competency} · "
            f"{entry.score}/5 · {entry.decision}"
        ):
            st.markdown(f"**Strengths:** {entry.strengths or '—'}")
            st.markdown(f"**Gaps:** {entry.gaps or '—'}")
            if entry.off_topic:
                st.warning("Off-topic answer — the interviewer redirected gracefully.")


def _render_report(report: InterviewReport, history, pdf_bytes: bytes | None = None) -> None:
    st.divider()
    st.markdown("### Final report")
    col_a, col_b, col_c = st.columns(3)
    col_a.metric(
        "Overall score",
        f"{report.overall_score:.2f} / 5"
        if report.overall_score is not None
        else "—",
    )
    col_b.metric(
        "Recommendation",
        report.recommendation
        if report.overall_score is not None
        else "Insufficient evidence",
    )
    col_c.metric("Turns", report.total_turns)

    st.markdown("#### Score by competency")
    st.bar_chart({s.competency: s.average for s in report.competencies})
    st.table(
        [
            {
                "Competency": s.competency,
                "Average": round(s.average, 2),
                "Weight": s.weight,
                "Turns": s.turns,
            }
            for s in report.competencies
        ]
        + [
            {"Competency": name, "Average": "Skipped", "Weight": "—", "Turns": "—"}
            for name in report.skipped_competencies
        ]
        + [
            {
                "Competency": name,
                "Average": "No usable answer",
                "Weight": "—",
                "Turns": "—",
            }
            for name in report.no_usable_answer_competencies
        ]
        + [
            {
                "Competency": name,
                "Average": "Not assessed",
                "Weight": "—",
                "Turns": 0,
            }
            for name in report.not_assessed
        ]
    )

    st.markdown("#### Summary")
    st.write(report.summary)

    col_s, col_g = st.columns(2)
    with col_s:
        st.markdown("**Strengths**")
        for item in report.strengths or ["—"]:
            st.markdown(f"- {item}")
    with col_g:
        st.markdown("**Gaps**")
        for item in report.gaps or ["—"]:
            st.markdown(f"- {item}")

    st.caption(
        "Decision support only — this report should not be used as an automated "
        "hiring decision."
    )
    st.download_button(
        "⬇️ Download PDF report",
        data=pdf_bytes if pdf_bytes is not None else render_report_pdf(report, history),
        file_name=f"{report.session_id}_interview_report.pdf",
        mime="application/pdf",
        type="primary",
    )


def _render_interview(state: InterviewState, settings: Settings) -> None:
    session = state.session
    st.subheader(session.job_title)
    cols = st.columns(4)
    cols[0].metric("Seniority", getattr(session.seniority, "value", session.seniority))
    cols[1].metric("Answers", state.answers_given)
    cols[2].metric("Minimum turns", settings.min_turns)
    cols[3].metric("Status", "complete" if state.completed else "in progress")

    st.progress(
        min(state.answers_given / settings.min_turns, 1.0),
        text=(
            f"Turn {state.turn_number} · minimum {settings.min_turns} · "
            f"maximum {settings.max_turns}"
        ),
    )
    st.caption("Competencies: " + ", ".join(c.name for c in session.competencies))

    _render_history(state)

    if not state.completed:
        with st.chat_message("assistant"):
            st.markdown(state.current_question)
        answer = st.chat_input("Type your answer…")
        if answer:
            with st.spinner("Evaluating your answer…"):
                try:
                    if settings.interview_backend == "n8n":
                        data = get_n8n().submit_answer(
                            session_id=state.session.session_id,
                            turn_number=state.turn_number,
                            current_question=state.current_question,
                            current_competency=state.current_competency,
                            history=[e.model_dump(mode="json") for e in state.history],
                            candidate_answer=answer,
                        )
                        state = _apply_n8n_turn(state, data, answer)
                    elif settings.interview_backend == "api":
                        state, _turn = get_api().submit_answer(
                            state.session.session_id, answer
                        )
                    else:
                        state = get_engine().submit_answer(state, answer)
                except (InterviewError, N8NError, ApiError) as exc:
                    st.error(f"Could not process that answer: {exc}")
                    return
            if settings.interview_backend != "api":
                _save_state(state)
            st.session_state["interview_state"] = state
            st.rerun()

    if state.completed:
        st.success("Interview complete.")
        if settings.interview_backend == "api":
            report = st.session_state.get("interview_report")
            pdf_bytes: bytes | None = None
            if report is None:
                with st.spinner("Fetching the scored report from the API…"):
                    try:
                        report = get_api().get_report(state.session.session_id)
                        pdf_bytes = get_api().get_report_pdf(state.session.session_id)
                    except ApiError as exc:
                        st.error(f"Could not fetch the report: {exc}")
                        report = None
            if report is not None:
                st.session_state["interview_report"] = report
                _render_report(report, state.history, pdf_bytes)
            return

        report = st.session_state.get("interview_report")
        if report is None:
            report = get_repository().load_report(state.session.session_id)
        if report is None:
            with st.spinner("Scoring the interview and writing the report…"):
                try:
                    report = build_report(
                        state, client=get_engine().client, settings=settings
                    )
                except ReportError as exc:
                    st.error(f"Could not build the report: {exc}")
                    report = None
            if report is not None:
                get_repository().save_report(report)
        if report is not None:
            st.session_state["interview_report"] = report
            _render_report(report, state.history)


def main() -> None:
    settings = get_settings()
    st.set_page_config(page_title=settings.app_title, page_icon="🎤", layout="wide")
    st.title(f"🎤 {settings.app_title}")
    st.caption('"An interview that actually reacts to what you just said."')

    if settings.interview_backend == "local" and not settings.has_llm_key:
        st.error(
            "No LLM provider API key is configured. Copy `.env.example` to `.env` "
            "and add at least one provider key."
        )
        st.stop()

    state = st.session_state.get("interview_state")
    if state is None:
        query_id = str(st.query_params.get("session", "")).strip()
        if (
            settings.interview_backend == "local"
            and query_id
            and not st.session_state.get("interview_boot_checked")
        ):
            st.session_state["interview_boot_checked"] = True
            stored = get_repository().load_state(query_id)
            if stored is not None:
                _activate_state(stored)
        if settings.interview_backend == "n8n":
            _render_n8n_loader(settings)
        elif settings.interview_backend == "api":
            _render_api_setup(settings)
        else:
            _render_setup(settings)
        return

    with st.sidebar:
        st.markdown(f"**Session:** `{state.session.session_id}`")
        st.markdown(f"**Backend:** `{settings.interview_backend}`")
        if st.button("Start a new interview"):
            _reset_interview()
            st.rerun()

    _render_interview(state, settings)
