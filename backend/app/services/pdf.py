"""Render an ``InterviewReport`` to a downloadable PDF using fpdf2.

The report embeds DejaVu Sans so typographic characters ("—", "trade-offs"
written with a non-breaking hyphen) render instead of turning into "?".
"""

from __future__ import annotations

import re
from datetime import datetime

from fpdf import FPDF
from fpdf.enums import XPos, YPos

from app.ai.schemas import InterviewReport, TurnLogEntry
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
        # Dark header band with the product name on every page.
        self.set_fill_color(24, 24, 27)
        self.rect(0, 0, self.w, 16, style="F")
        self.set_text_color(255, 255, 255)
        self.set_font(self.font_family, "B", 9)
        self.set_xy(self.l_margin, 4)
        self.cell(0, 8, _safe("Adaptive Interview Simulator"), align="L")
        self.set_xy(self.l_margin, 4)
        self.set_font(self.font_family, "", 8)
        self.set_text_color(200, 200, 205)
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


def render_report_pdf(
    report: InterviewReport,
    history: list[TurnLogEntry] | None = None,
    *,
    compress: bool = True,
) -> bytes:
    """Return the PDF as bytes, ready for ``st.download_button`` or a file."""
    pdf = _ReportPDF()
    pdf.font_family = _register_fonts(pdf)
    pdf.set_compression(compress)
    pdf.set_margins(15, 22, 15)
    pdf.set_auto_page_break(auto=True, margin=18)
    pdf.alias_nb_pages()
    pdf.add_page()

    pdf.set_font(pdf.font_family, "B", 20)
    pdf.cell(0, 11, _safe("Interview Report"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font(pdf.font_family, "", 10)
    pdf.set_text_color(90, 94, 102)
    pdf.cell(
        0,
        6,
        _safe(
            f"{report.job_title}  ·  {getattr(report.seniority, 'value', report.seniority)}"
            f"  ·  {report.session_id}"
        ),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    pdf.cell(
        0,
        6,
        _safe(
            f"Generated {datetime.now().strftime('%Y-%m-%d %H:%M')}"
            f"  ·  {report.total_turns} turns"
            + (f"  ·  Model: {report.model}" if report.model else "")
        ),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    pdf.set_text_color(0, 0, 0)
    pdf.ln(5)

    # Headline result: score, recommendation chip, coverage.
    pdf.set_font(pdf.font_family, "B", 15)
    pdf.cell(
        0,
        9,
        _safe(f"Overall score: {report.overall_score:.2f} / 5"),
        new_x=XPos.LMARGIN,
        new_y=YPos.NEXT,
    )
    _recommendation_chip(pdf, report.recommendation)
    pdf.ln(9)
    pdf.set_font(pdf.font_family, "", 9)
    pdf.set_text_color(105, 108, 116)
    coverage = (
        f"{report.assessed_count} of {report.competency_count} competencies assessed"
        if report.competency_count
        else "Coverage unavailable"
    )
    if report.not_assessed:
        coverage += f"  —  not assessed: {', '.join(report.not_assessed)}"
    pdf.multi_cell(
        0, 5.5, _safe(coverage), new_x=XPos.LMARGIN, new_y=YPos.NEXT
    )
    if report.ended_early:
        pdf.set_text_color(150, 90, 30)
        pdf.multi_cell(
            0,
            5.5,
            _safe("This interview ended early because the candidate gave no answers."),
            new_x=XPos.LMARGIN,
            new_y=YPos.NEXT,
        )
    pdf.set_text_color(0, 0, 0)
    pdf.ln(4)

    # Competency table, including greyed "Not assessed" rows.
    pdf.set_font(pdf.font_family, "B", 12)
    pdf.cell(0, 8, _safe("Score by competency"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    widths = [87, 33, 33, 27]
    _table_header(pdf, ["Competency", "Average", "Weight", "Turns"], widths)
    for score in report.competencies:
        _table_row(
            pdf,
            [
                score.competency,
                f"{score.average:.2f}",
                str(score.weight),
                str(score.turns),
            ],
            widths,
        )
    weights = {c.competency: c.weight for c in report.competencies}
    for name in report.not_assessed:
        _table_row(
            pdf,
            [name, "Not assessed", str(weights.get(name, "—")), "0"],
            widths,
            muted=True,
        )
    pdf.ln(5)

    # Evidence quotes (one per assessed competency).
    if report.evidence:
        pdf.set_font(pdf.font_family, "B", 12)
        pdf.cell(0, 8, _safe("Evidence"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        for item in report.evidence:
            pdf.set_font(pdf.font_family, "B", 9)
            pdf.cell(
                0,
                5.5,
                _safe(
                    f"{item.competency}  ·  turn {item.turn_number}"
                    f"  ·  {item.score}/5"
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
            pdf.set_text_color(0, 0, 0)
            pdf.ln(2)
        pdf.ln(2)

    # Summary
    pdf.set_font(pdf.font_family, "B", 12)
    pdf.cell(0, 8, _safe("Summary"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.set_font(pdf.font_family, "", 9.5)
    pdf.multi_cell(0, 5.5, _safe(report.summary), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    pdf.ln(3)

    for title, items in (("Strengths", report.strengths), ("Gaps", report.gaps)):
        pdf.set_font(pdf.font_family, "B", 12)
        pdf.cell(0, 8, _safe(title), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        pdf.set_font(pdf.font_family, "", 9.5)
        for item in items or ["—"]:
            pdf.multi_cell(
                0, 5.5, _safe(f"• {item}"), new_x=XPos.LMARGIN, new_y=YPos.NEXT
            )
        pdf.ln(2)

    # Turn-by-turn evidence
    if history:
        pdf.add_page()
        pdf.set_font(pdf.font_family, "B", 13)
        pdf.cell(0, 9, _safe("Transcript"), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        pdf.ln(2)
        for entry in history:
            decision = getattr(entry.decision, "value", entry.decision)
            marker = " · OFF-TOPIC" if entry.off_topic else ""
            marker += " · NO ANSWER" if entry.no_answer else ""
            pdf.set_font(pdf.font_family, "B", 9.5)
            pdf.multi_cell(
                0,
                5.5,
                _safe(
                    f"Turn {entry.turn_number} · {entry.competency} · "
                    f"score {entry.score}/5 · decision {decision}{marker}"
                ),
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
            pdf.set_text_color(90, 94, 102)
            pdf.multi_cell(
                0,
                5,
                _safe(f"Why this follow-up: {entry.why_note}"),
                new_x=XPos.LMARGIN,
                new_y=YPos.NEXT,
            )
            pdf.set_text_color(0, 0, 0)
            pdf.ln(3)

    output = pdf.output()
    return bytes(output)
