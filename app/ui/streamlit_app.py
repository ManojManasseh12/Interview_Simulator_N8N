"""Streamlit chat UI for the adaptive interview.

Local mode only in this commit: the UI drives ``InterviewEngine`` directly.
The n8n webhook path is layered on in the n8n commits without changing this UI.
"""

from __future__ import annotations

import streamlit as st

from app.ai.interviewer import InterviewEngine, InterviewError
from app.ai.report import ReportError, build_report
from app.ai.schemas import InterviewReport, InterviewState
from app.core.config import Settings, get_settings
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


def _reset_interview() -> None:
    for key in list(st.session_state.keys()):
        if key.startswith("interview_"):
            del st.session_state[key]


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
        st.session_state["interview_state"] = state
        st.session_state.pop("interview_report", None)
        st.rerun()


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


def _render_report(report: InterviewReport, history) -> None:
    st.divider()
    st.markdown("### Final report")
    col_a, col_b, col_c = st.columns(3)
    col_a.metric("Overall score", f"{report.overall_score:.2f} / 5")
    col_b.metric("Recommendation", report.recommendation)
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
        data=render_report_pdf(report, history),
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
                    state = get_engine().submit_answer(state, answer)
                except InterviewError as exc:
                    st.error(f"Could not process that answer: {exc}")
                    return
            st.session_state["interview_state"] = state
            st.rerun()

    if state.completed:
        st.success("Interview complete.")
        report = st.session_state.get("interview_report")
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
                st.session_state["interview_report"] = report
        if report is not None:
            _render_report(report, state.history)


def main() -> None:
    settings = get_settings()
    st.set_page_config(page_title=settings.app_title, page_icon="🎤", layout="wide")
    st.title(f"🎤 {settings.app_title}")
    st.caption('"An interview that actually reacts to what you just said."')

    if not settings.has_claude_key:
        st.error(
            "ANTHROPIC_API_KEY is missing. Copy `.env.example` to `.env` and add a "
            "real key from https://console.anthropic.com/."
        )
        st.stop()

    state = st.session_state.get("interview_state")
    if state is None:
        _render_setup(settings)
        return

    with st.sidebar:
        st.markdown(f"**Session:** `{state.session.session_id}`")
        st.markdown(f"**Backend:** `{settings.interview_backend}`")
        if st.button("Start a new interview"):
            _reset_interview()
            st.rerun()

    _render_interview(state, settings)
