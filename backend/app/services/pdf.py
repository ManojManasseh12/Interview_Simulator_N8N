"""Render an ``InterviewReport`` to a downloadable PDF using fpdf2."""

from __future__ import annotations

from datetime import datetime

from fpdf import FPDF
from fpdf.enums import XPos, YPos

from app.ai.schemas import InterviewReport, TurnLogEntry


def _safe(text: str) -> str:
    """Core PDF fonts are latin-1; replace anything else instead of crashing."""
    return str(text).encode("latin-1", "replace").decode("latin-1")


class _ReportPDF(FPDF):
    def header(self) -> None:
        self.set_font("Helvetica", "B", 10)
        self.set_text_color(120, 120, 120)
        self.cell(
            0,
            8,
            _safe("Adaptive Interview Simulator"),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
            align="R",
        )
        self.set_text_color(0, 0, 0)
        self.ln(2)

    def footer(self) -> None:
        self.set_y(-15)
        self.set_font("Helvetica", "I", 8)
        self.set_text_color(120, 120, 120)
        self.cell(0, 8, _safe(f"Page {self.page_no()}"), align="C")


def _table_header(pdf: FPDF, headers: list[str], widths: list[float]) -> None:
    pdf.set_font("Helvetica", "B", 10)
    pdf.set_fill_color(235, 238, 245)
    for header, width in zip(headers, widths):
        pdf.cell(
            width,
            8,
            _safe(header),
            border=1,
            fill=True,
            new_x=XPos.RIGHT,
            new_y=YPos.TOP,
        )
    pdf.ln(8)


def _table_row(pdf: FPDF, values: list[str], widths: list[float]) -> None:
    pdf.set_font("Helvetica", "", 10)
    for value, width in zip(values, widths):
        pdf.cell(
            width,
            8,
            _safe(value),
            border=1,
            new_x=XPos.RIGHT,
            new_y=YPos.TOP,
        )
    pdf.ln(8)


def render_report_pdf(
    report: InterviewReport,
    history: list[TurnLogEntry] | None = None,
    *,
    compress: bool = True,
) -> bytes:
    """Return the PDF as bytes, ready for ``st.download_button`` or a file."""
    pdf = _ReportPDF()
    pdf.set_compression(compress)
    pdf.set_auto_page_break(auto=True, margin=18)
    pdf.add_page()

    pdf.set_font("Helvetica", "B", 20)
    pdf.cell(0, 12, _safe("Interview Report"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font("Helvetica", "", 11)
    pdf.set_text_color(90, 90, 90)
    pdf.cell(
        0,
        7,
        _safe(
            f"{report.job_title}  ·  {getattr(report.seniority, 'value', report.seniority)}"
            f"  ·  {report.session_id}"
        ),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    pdf.cell(
        0,
        7,
        _safe(f"Generated {datetime.now().strftime('%Y-%m-%d %H:%M')}  ·  {report.total_turns} turns"),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    pdf.set_text_color(0, 0, 0)
    pdf.ln(4)

    # Headline result
    pdf.set_font("Helvetica", "B", 14)
    pdf.cell(
        0,
        9,
        _safe(f"Overall score: {report.overall_score:.2f} / 5    Recommendation: {report.recommendation}"),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    if report.not_assessed:
        pdf.set_font("Helvetica", "", 9)
        pdf.set_text_color(110, 110, 110)
        pdf.cell(
            0,
            6,
            _safe(
                f"Coverage: {report.assessed_count} of {report.competency_count} "
                f"competencies assessed — not assessed: {', '.join(report.not_assessed)}"
            ),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )
        pdf.set_text_color(0, 0, 0)
    pdf.ln(3)

    # Competency table
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, _safe("Score by competency"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    widths = [95, 35, 30, 30]
    _table_header(pdf, ["Competency", "Average", "Weight", "Turns"], widths)
    for score in report.competencies:
        _table_row(
            pdf,
            [score.competency, f"{score.average:.2f}", str(score.weight), str(score.turns)],
            widths,
        )
    pdf.ln(4)

    # Summary
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, _safe("Summary"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font("Helvetica", "", 10)
    pdf.multi_cell(
        0, 6, _safe(report.summary), new_x=XPos.LMARGIN, new_y=YPos.NEXT
    )
    pdf.ln(3)

    for title, items in (("Strengths", report.strengths), ("Gaps", report.gaps)):
        pdf.set_font("Helvetica", "B", 12)
        pdf.cell(0, 8, _safe(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        pdf.set_font("Helvetica", "", 10)
        for item in items or ["—"]:
            pdf.multi_cell(
                0, 6, _safe(f"- {item}"), new_x=XPos.LMARGIN, new_y=YPos.NEXT
            )
        pdf.ln(2)

    # Turn-by-turn evidence
    if history:
        pdf.add_page()
        pdf.set_font("Helvetica", "B", 13)
        pdf.cell(0, 9, _safe("Turn-by-turn evidence"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        pdf.ln(2)
        for entry in history:
            decision = getattr(entry.decision, "value", entry.decision)
            marker = " · OFF-TOPIC" if entry.off_topic else ""
            marker += " · NO ANSWER" if entry.no_answer else ""
            pdf.set_font("Helvetica", "B", 10)
            pdf.multi_cell(
                0,
                6,
                _safe(
                    f"Turn {entry.turn_number} · {entry.competency} · "
                    f"score {entry.score}/5 · decision {decision}{marker}"
                ),
                new_x=XPos.LMARGIN,
                new_y=YPos.NEXT,
            )
            pdf.set_font("Helvetica", "", 9)
            pdf.multi_cell(
                0, 5, _safe(f"Q: {entry.question}"), new_x=XPos.LMARGIN, new_y=YPos.NEXT
            )
            pdf.multi_cell(
                0, 5, _safe(f"A: {entry.answer}"), new_x=XPos.LMARGIN, new_y=YPos.NEXT
            )
            pdf.set_font("Helvetica", "I", 9)
            pdf.multi_cell(
                0,
                5,
                _safe(f"Why this follow-up: {entry.why_note}"),
                new_x=XPos.LMARGIN,
                new_y=YPos.NEXT,
            )
            pdf.ln(3)

    output = pdf.output()
    return bytes(output)
