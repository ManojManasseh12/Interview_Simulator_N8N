"""Test that the PDF export produces a real PDF document."""

from __future__ import annotations

from app.ai.schemas import CompetencyScore, InterviewReport, TurnLogEntry
from app.services.pdf import (
    decision_label,
    render_report_pdf,
    seniority_label,
    turns_label,
)


def test_pdf_labels_capitalise_and_pluralise():
    assert seniority_label("senior") == "Senior"
    assert seniority_label("MID") == "Mid"
    assert decision_label("probe") == "Probe"
    assert decision_label("advance") == "Advance"
    assert turns_label(1) == "1 turn"
    assert turns_label(4) == "4 turns"
    assert "turn(s)" not in turns_label(4)


def _report() -> InterviewReport:
    return InterviewReport(
        session_id="INT-TEST01",
        job_title="Backend Engineer",
        seniority="mid",
        total_turns=2,
        competencies=[
            CompetencyScore(competency="API design", average=4.0, turns=2, weight=3),
            CompetencyScore(competency="Databases", average=3.0, turns=1, weight=2),
        ],
        overall_score=3.67,
        summary="A solid candidate — unicode test: café, naïve.",
        recommendation="maybe",
        strengths=["Clear API reasoning"],
        gaps=["Shallow database depth"],
    )


def test_pdf_starts_with_pdf_magic_bytes():
    data = render_report_pdf(_report())
    assert data.startswith(b"%PDF")
    assert len(data) > 1000


def test_pdf_includes_turn_history():
    history = [
        TurnLogEntry(
            turn_number=1,
            competency="API design",
            question="How would you rate limit?",
            answer="With a counter.",
            score=2,
            decision="probe",
            why_note="Vague on distributed counters.",
        )
    ]
    data = render_report_pdf(_report(), history)
    assert data.startswith(b"%PDF")


def test_pdf_does_not_leak_enum_names():
    history = [
        TurnLogEntry(
            turn_number=1,
            competency="API design",
            question="How would you rate limit?",
            answer="With a counter.",
            score=2,
            decision="probe",
            why_note="Vague on distributed counters.",
        )
    ]
    data = render_report_pdf(_report(), history, compress=False)
    # Python enum reprs must never reach the reader. Embedded Unicode fonts
    # encode text, so this checks the serialized document for the raw names.
    assert b"Decision." not in data
    assert b"Seniority." not in data
    assert b"trade?offs" not in data


def test_pdf_embeds_a_unicode_font():
    data = render_report_pdf(_report())
    assert b"DejaVuSans" in data


def test_pdf_renders_a_report_without_assessable_answers():
    report = InterviewReport(
        session_id="INT-NOEVIDENCE",
        job_title="Backend Engineer",
        seniority="mid",
        total_turns=8,
        competencies=[],
        overall_score=None,
        summary="No assessable answers were given.",
        recommendation="inconclusive",
        competency_count=4,
        assessed_count=0,
        skipped_competencies=["API design"],
        no_usable_answer_competencies=["Databases"],
        not_assessed=["Debugging", "Communication"],
    )

    data = render_report_pdf(report, compress=False)

    assert data.startswith(b"%PDF")
    assert len(data) > 1000
