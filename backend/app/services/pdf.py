"""Render an ``InterviewReport`` to a downloadable PDF using fpdf2.

The report embeds DejaVu Sans so typographic characters ("—", "trade-offs"
written with a non-breaking hyphen) render instead of turning into "?".
"""

from __future__ import annotations

from app.ai.schemas import InterviewReport, TurnLogEntry
from app.services.pdf_sections import (
    _ReportPDF,
    _register_fonts,
    decision_label,
    draw_anchors_section,
    draw_competency_table,
    draw_cover_header,
    draw_evidence_section,
    draw_headline_result,
    draw_summary_section,
    draw_transcript_section,
    seniority_label,
    turns_label,
)

__all__ = [
    "decision_label",
    "render_report_pdf",
    "seniority_label",
    "turns_label",
]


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

    draw_cover_header(pdf, report)
    draw_headline_result(pdf, report)
    draw_competency_table(pdf, report)
    draw_anchors_section(pdf, report)
    draw_evidence_section(pdf, report)
    draw_summary_section(pdf, report)
    draw_transcript_section(pdf, history)

    output = pdf.output()
    return bytes(output)
