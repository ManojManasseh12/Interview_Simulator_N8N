"""Test that the PDF export produces a real PDF document."""

from __future__ import annotations

from app.ai.schemas import (
    CompetencyEvidence,
    CompetencyScore,
    InterviewReport,
    ScoringAnchors,
    TurnLogEntry,
)
from app.services.pdf import (
    decision_label,
    render_report_pdf,
    seniority_label,
    turns_label,
)
from app.services.pdf_sections import (
    _draw_transcript_entry,
    draw_anchors_section,
    draw_competency_table,
    draw_evidence_section,
    draw_summary_section,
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


class _CapturePDF:
    """Collect text written by PDF section helpers without encoding fonts."""

    font_family = "DejaVu"

    def __init__(self) -> None:
        self.texts: list[str] = []

    def set_font(self, *args, **kwargs) -> None:
        pass

    def set_text_color(self, *args, **kwargs) -> None:
        pass

    def set_fill_color(self, *args, **kwargs) -> None:
        pass

    def set_draw_color(self, *args, **kwargs) -> None:
        pass

    def cell(self, *args, **kwargs) -> None:
        for arg in args:
            if isinstance(arg, str):
                self.texts.append(arg)

    def multi_cell(self, *args, **kwargs) -> None:
        for arg in args:
            if isinstance(arg, str):
                self.texts.append(arg)

    def ln(self, *args, **kwargs) -> None:
        pass


def _scored_report() -> InterviewReport:
    return InterviewReport(
        session_id="INT-EVIDENCE",
        job_title="Backend Engineer",
        seniority="mid",
        total_turns=2,
        competencies=[
            CompetencyScore(
                competency="API design",
                average=4.0,
                turns=1,
                weight=3,
                anchors=ScoringAnchors(
                    score_1="No API contract.",
                    score_3="Basic API design.",
                    score_5="Designs failure handling and trade-offs.",
                ),
                verified_turns=1,
                low_confidence=False,
            ),
            CompetencyScore(
                competency="Databases",
                average=2.0,
                turns=1,
                weight=2,
                anchors=ScoringAnchors(
                    score_1="No database fundamentals.",
                    score_3="Basic schema design.",
                    score_5="Scales schemas with replication trade-offs.",
                ),
                verified_turns=0,
                low_confidence=True,
            ),
        ],
        overall_score=3.2,
        summary="Summary text.",
        recommendation="maybe",
        strengths=[],
        gaps=[],
        evidence=[
            CompetencyEvidence(
                competency="API design",
                turn_number=1,
                score=4,
                quote="token bucket",
                rationale="Concrete rate-limiter design.",
                evidence_verified=True,
                low_confidence=False,
            ),
            CompetencyEvidence(
                competency="Databases",
                turn_number=2,
                score=2,
                quote="I would use Postgres.",
                rationale="Limited depth.",
                evidence_verified=False,
                low_confidence=True,
            ),
        ],
    )


def test_pdf_sections_show_anchors_evidence_and_confidence():
    report = _scored_report()
    pdf = _CapturePDF()

    draw_competency_table(pdf, report)
    draw_anchors_section(pdf, report)
    draw_evidence_section(pdf, report)

    text = "\n".join(pdf.texts)
    assert "Evidence" in text
    assert "Matched (1/1)" in text
    assert "No match (0/1)" in text
    assert "Scoring anchors" in text
    assert "Designs failure handling and trade-offs." in text
    assert "Verbatim quote matched" in text
    assert "No verbatim quote match — quote not found in answer" in text
    assert "Rationale: Concrete rate-limiter design." in text
    assert "Rationale: Limited depth." in text


def test_pdf_transcript_shows_score_rationale_and_evidence_status():
    pdf = _CapturePDF()
    entry = TurnLogEntry(
        turn_number=1,
        competency="API design",
        question="How would you rate limit?",
        answer="We use a token bucket in Redis.",
        score=4,
        decision="advance",
        why_note="Strong concrete example.",
        evidence="token bucket",
        rationale="Matches the strong API anchor.",
        evidence_verified=True,
        low_confidence=False,
    )
    _draw_transcript_entry(pdf, entry)

    text = "\n".join(pdf.texts)
    assert "Score rationale: Matches the strong API anchor." in text
    assert "Evidence (quote matched): token bucket" in text
    assert "Why this follow-up: Strong concrete example." in text

    entry.evidence = "invented quote"
    entry.evidence_verified = False
    pdf = _CapturePDF()
    _draw_transcript_entry(pdf, entry)
    assert "Evidence (quote not matched): invented quote" in "\n".join(pdf.texts)


def test_pdf_renders_reports_with_evidence_metadata():
    data = render_report_pdf(_scored_report(), compress=False)
    assert data.startswith(b"%PDF")
    assert len(data) > 1000


def test_pdf_sections_render_critical_weaknesses_and_notes():
    report = _scored_report()
    report.critical_weaknesses = [
        "Databases — average 2.0/5 (role-critical weight 5/5). "
        "Informational only; recommendation unchanged."
    ]
    report.notes = ["Limited evidence — turn 2: named an index."]
    pdf = _CapturePDF()

    draw_summary_section(pdf, report)

    text = "\n".join(pdf.texts)
    assert "Role-critical competency watchlist (informational)" in text
    assert "Databases — average 2.0/5" in text
    assert "Additional notes" in text
    assert "Limited evidence — turn 2: named an index." in text
