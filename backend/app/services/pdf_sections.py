"""Building blocks for rendering an ``InterviewReport`` to PDF.

Each helper draws one section of the report on an existing ``FPDF`` canvas so
``render_report_pdf`` stays a short coordinator.
"""

from __future__ import annotations

import re
from datetime import datetime

from fpdf import FPDF
from fpdf.enums import XPos, YPos

from app.ai.schemas import (
    CompetencyScore,
    InterviewReport,
    TurnLogEntry,
    is_evidence,
)
from app.core.config import PROJECT_ROOT

FONT_DIR = PROJECT_ROOT / "assets" / "fonts"
FONT_REGULAR = FONT_DIR / "DejaVuSans.ttf"
FONT_BOLD = FONT_DIR / "DejaVuSans-Bold.ttf"
FONT_FAMILY = "DejaVu"

_RECOMMENDATION_COLORS = {
    "strong-hire": (16, 122, 72),
    "hire": (22, 128, 92),
    "maybe": (180, 120, 20),
    "no-hire": (176, 42, 42),
    "inconclusive": (90, 96, 110),
}

_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")

_SENIORITY_LABELS = {"junior": "Junior", "mid": "Mid", "senior": "Senior"}
_DECISION_LABELS = {
    "probe": "Probe",
    "advance": "Advance",
    "escalate": "Escalate",
    "redirect": "Redirect",
}


def seniority_label(value: object) -> str:
    """Capitalise a seniority band for display ("mid" -> "Mid")."""
    raw = getattr(value, "value", str(value))
    return _SENIORITY_LABELS.get(str(raw).lower(), str(raw).title())


def decision_label(value: object) -> str:
    """Capitalise a decision label for display ("probe" -> "Probe")."""
    raw = getattr(value, "value", str(value))
    return _DECISION_LABELS.get(str(raw).lower(), str(raw).title())


def turns_label(count: int) -> str:
    """Write "1 turn" and "4 turns", never "4 turn(s)"."""
    return f"{count} turn" if count == 1 else f"{count} turns"


def _safe(text: str) -> str:
    """Drop control characters the PDF library cannot lay out."""
    return _CONTROL_CHARS.sub("", str(text)).replace("\t", " ")


def _register_fonts(pdf: FPDF) -> str:
    """Register the bundled Unicode font, falling back to Helvetica."""
    if FONT_REGULAR.exists():
        pdf.add_font(FONT_FAMILY, "", str(FONT_REGULAR))
        if FONT_BOLD.exists():
            pdf.add_font(FONT_FAMILY, "B", str(FONT_BOLD))
        return FONT_FAMILY
    return "Helvetica"


class _ReportPDF(FPDF):
    font_family = "Helvetica"

    def header(self) -> None:
        # Dark header band with the product name and a small subtitle on every page.
        self.set_fill_color(24, 24, 27)
        self.rect(0, 0, self.w, 16, style="F")
        self.set_text_color(255, 255, 255)
        self.set_font(self.font_family, "B", 9)
        self.set_xy(self.l_margin, 4)
        self.cell(24, 8, _safe("Cuewise"), align="L")
        self.set_font(self.font_family, "", 8)
        self.set_text_color(200, 200, 205)
        self.cell(64, 8, _safe("Adaptive Interview Simulator"), align="L")
        self.set_xy(self.l_margin, 4)
        self.cell(0, 8, _safe("Decision support, not an automated decision"), align="R")
        self.set_text_color(0, 0, 0)
        self.set_y(22)

    def footer(self) -> None:
        self.set_y(-14)
        self.set_font(self.font_family, "", 8)
        self.set_text_color(120, 120, 125)
        self.cell(0, 6, _safe("Generated from the interview transcript"), align="L")
        self.cell(0, 6, _safe(f"Page {self.page_no()} of {{nb}}"), align="R")


def _table_header(pdf: FPDF, headers: list[str], widths: list[float]) -> None:
    pdf.set_font(pdf.font_family, "B", 9)
    pdf.set_fill_color(238, 240, 245)
    pdf.set_draw_color(214, 218, 226)
    for header, width in zip(headers, widths):
        pdf.cell(
            width,
            8,
            _safe(header),
            border="B",
            fill=True,
            new_x=XPos.RIGHT,
            new_y=YPos.TOP,
        )
    pdf.ln(8)


def _table_row(
    pdf: FPDF,
    values: list[str],
    widths: list[float],
    *,
    muted: bool = False,
) -> None:
    pdf.set_font(pdf.font_family, "", 9)
    pdf.set_text_color(150, 152, 160) if muted else pdf.set_text_color(40, 40, 44)
    pdf.set_draw_color(228, 231, 237)
    for value, width in zip(values, widths):
        pdf.cell(
            width,
            7.5,
            _safe(value),
            border="B",
            new_x=XPos.RIGHT,
            new_y=YPos.TOP,
        )
    pdf.set_text_color(0, 0, 0)
    pdf.ln(7.5)


def _recommendation_chip(pdf: FPDF, recommendation: str) -> None:
    label = recommendation.replace("-", " ").title()
    fill = _RECOMMENDATION_COLORS.get(recommendation, (90, 96, 110))
    pdf.set_font(pdf.font_family, "B", 11)
    width = pdf.get_string_width(label) + 12
    x = pdf.get_x()
    y = pdf.get_y()
    pdf.set_fill_color(*fill)
    pdf.set_text_color(255, 255, 255)
    pdf.rect(x, y, width, 9, style="F")
    pdf.set_xy(x, y)
    pdf.cell(width, 9, _safe(label), align="C")
    pdf.set_text_color(0, 0, 0)
    pdf.set_xy(x + width + 4, y)


def _coverage_bar(pdf: FPDF, assessed: int, total: int) -> None:
    """A thin coverage bar beside the recommendation chip."""
    x = pdf.get_x()
    y = pdf.get_y() + 2
    width, height = 48, 4
    ratio = assessed / total if total else 0
    pdf.set_fill_color(226, 229, 236)
    pdf.rect(x, y, width, height, style="F")
    pdf.set_fill_color(70, 110, 200)
    pdf.rect(x, y, width * max(0.0, min(1.0, ratio)), height, style="F")
    pdf.set_xy(x, y + height + 1)
    pdf.set_font(pdf.font_family, "", 8)
    pdf.set_text_color(105, 108, 116)
    label = (
        f"{assessed} of {total} assessed" if total else "Coverage unavailable"
    )
    pdf.cell(0, 4, _safe(label))
    pdf.set_text_color(0, 0, 0)
    pdf.set_xy(pdf.l_margin, y + height + 6)


def draw_cover_header(pdf: FPDF, report: InterviewReport) -> None:
    """Title block with the role, candidate, date and turn count."""
    pdf.set_font(pdf.font_family, "B", 20)
    pdf.cell(0, 11, _safe("Interview Report"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font(pdf.font_family, "", 10)
    pdf.set_text_color(90, 94, 102)
    pdf.cell(
        0,
        6,
        _safe(
            f"{report.job_title}  ·  {seniority_label(report.seniority)}"
            f"  ·  {report.session_id}"
        ),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    interview_date = report.interview_date or datetime.now()
    pdf.cell(
        0,
        6,
        _safe(
            f"Candidate: {report.candidate_name or 'Not specified'}"
            f"  ·  Interview date: {interview_date.strftime('%Y-%m-%d')}"
        ),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    pdf.cell(
        0,
        6,
        _safe(
            f"{turns_label(report.total_turns)}"
            + (f"  ·  Model: {report.model}" if report.model else "")
        ),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    pdf.set_text_color(0, 0, 0)
    pdf.ln(5)


def _coverage_notes(report: InterviewReport) -> str:
    coverage = (
        f"{report.assessed_count} of {report.competency_count} competencies assessed"
        if report.competency_count
        else "Coverage unavailable"
    )
    if report.not_assessed:
        coverage += f"  —  not assessed: {', '.join(report.not_assessed)}"
    if report.skipped_competencies:
        coverage += f"  —  skipped: {', '.join(report.skipped_competencies)}"
    if report.no_usable_answer_competencies:
        coverage += (
            "  —  no usable answer: "
            f"{', '.join(report.no_usable_answer_competencies)}"
        )
    return coverage


def draw_headline_result(pdf: FPDF, report: InterviewReport) -> None:
    """Headline result: score, recommendation chip, coverage bar."""
    pdf.set_font(pdf.font_family, "B", 15)
    overall_score_text = (
        f"{report.overall_score:.1f} / 5"
        if report.overall_score is not None
        else "— (insufficient evidence)"
    )
    pdf.cell(
        0,
        9,
        _safe(f"Overall score: {overall_score_text}"),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    _recommendation_chip(pdf, report.recommendation)
    _coverage_bar(pdf, report.assessed_count, report.competency_count)
    pdf.set_font(pdf.font_family, "", 9)
    pdf.set_text_color(105, 108, 116)
    pdf.multi_cell(
        0, 5.5, _safe(_coverage_notes(report)), new_x=XPos.LMARGIN, new_y=YPos.NEXT
    )
    if report.scored_turns:
        pdf.set_text_color(105, 108, 116)
        pdf.multi_cell(
            0,
            5.5,
            _safe(
                f"Quote matching: {report.verified_evidence_turns} of "
                f"{report.scored_turns} scored turns have a verbatim quote match. "
                "This confirms quoted text appears in the answer, not that the "
                "score is correct."
            ),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )
    if report.ended_early:
        pdf.set_text_color(150, 90, 30)
        pdf.multi_cell(
            0,
            5.5,
            _safe(
                report.ended_early_reason
                or "This interview ended early with insufficient evidence."
            ),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )
    pdf.set_text_color(0, 0, 0)
    pdf.ln(4)


def _evidence_label(score: CompetencyScore) -> str:
    if score.verified_turns <= 0:
        return f"No match (0/{score.turns})"
    if score.verified_turns < score.turns:
        return f"Partial ({score.verified_turns}/{score.turns})"
    return f"Matched ({score.verified_turns}/{score.turns})"


def draw_competency_table(pdf: FPDF, report: InterviewReport) -> None:
    """Competency table includes every topic and distinguishes missing evidence."""
    pdf.set_font(pdf.font_family, "B", 12)
    pdf.cell(0, 8, _safe("Score by competency"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    widths = [67, 26, 25, 18, 44]
    _table_header(
        pdf, ["Competency", "Average", "Weight", "Turns", "Quote match"], widths
    )
    for score in report.competencies:
        _table_row(
            pdf,
            [
                score.competency,
                f"{score.average:.1f}",
                str(score.weight),
                str(score.turns),
                _evidence_label(score),
            ],
            widths,
        )
    weights = {c.competency: c.weight for c in report.competencies}
    for name in report.not_assessed:
        _table_row(
            pdf,
            [name, "Not assessed", str(weights.get(name, "—")), "0", "—"],
            widths,
            muted=True,
        )
    for name in report.skipped_competencies:
        _table_row(
            pdf, [name, "Skipped", "—", "—", "—"], widths, muted=True
        )
    for name in report.no_usable_answer_competencies:
        _table_row(
            pdf,
            [name, "No usable answer", "—", "—", "—"],
            widths,
            muted=True,
        )
    pdf.ln(5)


def draw_anchors_section(pdf: FPDF, report: InterviewReport) -> None:
    """Show the role-specific 1/3/5 scoring anchors behind each score."""
    anchored = [
        score
        for score in report.competencies
        if any(
            (
                score.anchors.score_1,
                score.anchors.score_3,
                score.anchors.score_5,
            )
        )
    ]
    if not anchored:
        return
    pdf.set_font(pdf.font_family, "B", 12)
    pdf.cell(
        0, 8, _safe("Scoring anchors"), new_x=XPos.LMARGIN, new_y=YPos.NEXT
    )
    for score in anchored:
        pdf.set_font(pdf.font_family, "B", 9)
        pdf.cell(
            0,
            5.5,
            _safe(f"{score.competency} (weight {score.weight})"),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )
        pdf.set_font(pdf.font_family, "", 8.5)
        pdf.set_text_color(70, 72, 78)
        for label, text in (
            ("1", score.anchors.score_1),
            ("3", score.anchors.score_3),
            ("5", score.anchors.score_5),
        ):
            if text:
                pdf.multi_cell(
                    0,
                    5,
                    _safe(f"{label}: {text}"),
                    new_x=XPos.LMARGIN,
                    new_y=YPos.NEXT,
                )
        pdf.set_text_color(0, 0, 0)
        pdf.ln(1.5)
    pdf.ln(3)


def draw_evidence_section(pdf: FPDF, report: InterviewReport) -> None:
    """Evidence quotes with rationale and verification status."""
    if not report.evidence:
        return
    pdf.set_font(pdf.font_family, "B", 12)
    pdf.cell(0, 8, _safe("Evidence"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    for item in report.evidence:
        status = (
            "Verbatim quote matched"
            if item.evidence_verified
            else "No verbatim quote match — quote not found in answer"
        )
        pdf.set_font(pdf.font_family, "B", 9)
        pdf.cell(
            0,
            5.5,
            _safe(
                f"{item.competency}  ·  turn {item.turn_number}"
                f"  ·  {item.score}/5  ·  {status}"
            ),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )
        pdf.set_font(pdf.font_family, "", 9)
        pdf.set_text_color(70, 72, 78)
        pdf.multi_cell(
            0,
            5,
            _safe(f'“{item.quote}”'),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )
        if item.rationale:
            pdf.multi_cell(
                0,
                5,
                _safe(f"Rationale: {item.rationale}"),
                new_x=XPos.LMARGIN,
                new_y=YPos.NEXT,
            )
        pdf.set_text_color(0, 0, 0)
        pdf.ln(2)
    pdf.ln(2)


def draw_summary_section(pdf: FPDF, report: InterviewReport) -> None:
    """Summary prose plus informational watchlist, strengths, gaps and notes."""
    pdf.set_font(pdf.font_family, "B", 12)
    pdf.cell(0, 8, _safe("Summary"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font(pdf.font_family, "", 9.5)
    pdf.multi_cell(0, 5.5, _safe(report.summary), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.ln(3)

    sections: list[tuple[str, list[str]]] = []
    if report.critical_weaknesses:
        sections.append(
            ("Role-critical competency watchlist (informational)", report.critical_weaknesses)
        )
    sections.extend((("Strengths", report.strengths), ("Gaps", report.gaps)))
    if report.notes:
        sections.append(("Additional notes", report.notes))
    for title, items in sections:
        pdf.set_font(pdf.font_family, "B", 12)
        pdf.cell(0, 8, _safe(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        pdf.set_font(pdf.font_family, "", 9.5)
        for item in items or ["—"]:
            pdf.multi_cell(
                0, 5.5, _safe(f"• {item}"), new_x=XPos.LMARGIN, new_y=YPos.NEXT
            )
        pdf.ln(2)


def _transcript_status(entry: TurnLogEntry, evidence: bool) -> str:
    if evidence:
        return "Answered"
    return "Skipped" if entry.skipped else "No usable answer"


def _draw_transcript_table(pdf: FPDF, history: list[TurnLogEntry]) -> None:
    transcript_widths = [14, 82, 22, 34, 28]
    _table_header(
        pdf, ["Turn", "Competency", "Score", "Decision", "Status"], transcript_widths
    )
    for entry in history:
        evidence = is_evidence(entry)
        _table_row(
            pdf,
            [
                str(entry.turn_number),
                entry.competency,
                f"{entry.score}/5" if evidence else "—",
                decision_label(entry.decision) if evidence else "—",
                _transcript_status(entry, evidence),
            ],
            transcript_widths,
            muted=not evidence,
        )
    pdf.ln(5)


def _transcript_heading(entry: TurnLogEntry, evidence: bool) -> str:
    marker = " · Off-topic" if evidence and entry.off_topic else ""
    if entry.skipped:
        marker += " · Skipped"
    elif entry.no_answer:
        marker += " · No usable answer"
    return (
        f"Turn {entry.turn_number} · {entry.competency}"
        + (
            f" · score {entry.score}/5 · {decision_label(entry.decision)}"
            if evidence
            else ""
        )
        + marker
    )


def _draw_transcript_entry(pdf: FPDF, entry: TurnLogEntry) -> None:
    evidence = is_evidence(entry)
    pdf.set_font(pdf.font_family, "B", 9.5)
    pdf.multi_cell(
        0,
        5.5,
        _safe(_transcript_heading(entry, evidence)),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    pdf.set_font(pdf.font_family, "", 9)
    pdf.multi_cell(
        0, 5, _safe(f"Q: {entry.question}"), new_x=XPos.LMARGIN, new_y=YPos.NEXT
    )
    pdf.multi_cell(
        0, 5, _safe(f"A: {entry.answer}"), new_x=XPos.LMARGIN, new_y=YPos.NEXT
    )
    if evidence:
        pdf.set_text_color(90, 94, 102)
        if entry.rationale:
            pdf.multi_cell(
                0,
                5,
                _safe(f"Score rationale: {entry.rationale}"),
                new_x=XPos.LMARGIN,
                new_y=YPos.NEXT,
            )
        if entry.evidence:
            status = "quote matched" if entry.evidence_verified else "quote not matched"
            pdf.multi_cell(
                0,
                5,
                _safe(f"Evidence ({status}): {entry.evidence}"),
                new_x=XPos.LMARGIN,
                new_y=YPos.NEXT,
            )
        pdf.multi_cell(
            0,
            5,
            _safe(f"Why this follow-up: {entry.why_note}"),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )
        pdf.set_text_color(0, 0, 0)
    pdf.ln(3)


def draw_transcript_section(pdf: FPDF, history: list[TurnLogEntry] | None) -> None:
    """Turn-by-turn evidence: score table followed by each Q&A entry."""
    if not history:
        return
    pdf.add_page()
    pdf.set_font(pdf.font_family, "B", 13)
    pdf.cell(0, 9, _safe("Transcript"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.ln(1)
    _draw_transcript_table(pdf, history)
    for entry in history:
        _draw_transcript_entry(pdf, entry)
