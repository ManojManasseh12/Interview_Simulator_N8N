"""Competency aggregation and the final scored report.

Deterministic maths lives here (averages, weights, recommendation thresholds).
Claude only writes the prose summary, and a heuristic fallback keeps the report
usable if that call fails.
"""

from __future__ import annotations

import logging

from app.ai.llm import ClaudeClient, LLMError
from app.ai.prompts import render_report_prompt
from app.ai.schemas import (
    CompetencyScore,
    InterviewReport,
    InterviewState,
)
from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)


class ReportError(RuntimeError):
    """Raised when a report cannot be built."""


def aggregate_scores(state: InterviewState) -> list[CompetencyScore]:
    """Average the per-turn scores for every competency that was asked."""
    scores = state.scores_by_competency()
    weights = {c.name: c.weight for c in state.session.competencies}
    aggregated: list[CompetencyScore] = []
    for competency in state.session.competencies:
        values = scores.get(competency.name)
        if not values:
            continue
        aggregated.append(
            CompetencyScore(
                competency=competency.name,
                average=round(sum(values) / len(values), 2),
                turns=len(values),
                weight=weights.get(competency.name, 1),
            )
        )
    return aggregated


def overall_score(scores: list[CompetencyScore]) -> float:
    """Weighted average of competency averages, rounded to two decimals."""
    total_weight = sum(s.weight for s in scores)
    if total_weight == 0:
        raise ReportError("Cannot score an interview with no answered competencies.")
    weighted = sum(s.average * s.weight for s in scores) / total_weight
    return round(max(1.0, min(5.0, weighted)), 2)


def recommendation_from_score(score: float) -> str:
    if score >= 4.0:
        return "hire"
    if score >= 3.0:
        return "maybe"
    return "no-hire"


def _heuristic_summary(scores: list[CompetencyScore], overall: float) -> tuple[str, list[str], list[str]]:
    ranked = sorted(scores, key=lambda s: s.average, reverse=True)
    strongest = ranked[0] if ranked else None
    weakest = ranked[-1] if ranked else None

    strengths = [
        f"{s.competency} (avg {s.average:.1f}/5 over {s.turns} turn(s))"
        for s in ranked[:3]
        if s.average >= 3.0
    ]
    gaps = [
        f"{s.competency} (avg {s.average:.1f}/5 over {s.turns} turn(s))"
        for s in reversed(ranked[-3:])
        if s.average < 4.0
    ]
    if not strengths:
        strengths = [f"Engaged with the interview for {sum(s.turns for s in scores)} turns."]
    if not gaps:
        gaps = ["No major gaps observed — continue with a human interview."]

    summary = (
        f"The candidate completed the adaptive interview with an overall score of "
        f"{overall:.1f}/5. "
    )
    if strongest:
        summary += f"The strongest area was {strongest.competency.lower()} ({strongest.average:.1f}/5). "
    if weakest and weakest is not strongest:
        summary += f"The weakest area was {weakest.competency.lower()} ({weakest.average:.1f}/5). "
    summary += "This is decision support, not an automated hiring decision."
    return summary, strengths, gaps


def build_report(
    state: InterviewState,
    client: ClaudeClient | None = None,
    settings: Settings | None = None,
) -> InterviewReport:
    """Build the final scored report for a completed interview."""
    if not state.history:
        raise ReportError("Cannot build a report before the candidate has answered.")
    settings = settings or get_settings()
    scores = aggregate_scores(state)
    if not scores:
        raise ReportError("No scores were recorded for any competency.")
    overall = overall_score(scores)

    summary = ""
    strengths: list[str] = []
    gaps: list[str] = []
    recommendation = recommendation_from_score(overall)

    try:
        client = client or ClaudeClient(settings)
        prompt = render_report_prompt(
            job_title=state.session.job_title,
            seniority=getattr(state.session.seniority, "value", str(state.session.seniority)),
            total_turns=state.answers_given,
            competency_scores=scores,
            history=state.history,
        )
        data = client.json_object(
            system=prompt,
            messages=[{"role": "user", "content": "Write the report JSON now."}],
            max_tokens=900,
            temperature=0.3,
        )
        summary = str(data.get("summary", "")).strip()
        recommendation = str(data.get("recommendation", recommendation))
        strengths = [str(x).strip() for x in data.get("strengths", []) if str(x).strip()][:5]
        gaps = [str(x).strip() for x in data.get("gaps", []) if str(x).strip()][:5]
    except (LLMError, Exception) as exc:  # noqa: BLE001 - never fail the report
        logger.warning("Report summary generation failed, using heuristic: %s", exc)

    if not summary:
        summary, heuristic_strengths, heuristic_gaps = _heuristic_summary(scores, overall)
        strengths = strengths or heuristic_strengths
        gaps = gaps or heuristic_gaps

    return InterviewReport(
        session_id=state.session.session_id,
        job_title=state.session.job_title,
        seniority=state.session.seniority,
        total_turns=state.answers_given,
        competencies=scores,
        overall_score=overall,
        summary=summary,
        recommendation=recommendation,
        strengths=strengths,
        gaps=gaps,
    )


def render_report_markdown(report: InterviewReport) -> str:
    """Human-readable markdown version, used by the CLI and Streamlit."""
    lines: list[str] = []
    lines.append(f"## Interview Report — {report.job_title}")
    lines.append("")
    lines.append(
        f"**Session:** {report.session_id}  |  "
        f"**Seniority:** {report.seniority}  |  "
        f"**Turns:** {report.total_turns}"
    )
    lines.append("")
    lines.append(f"**Overall score:** {report.overall_score:.2f}/5 — "
                 f"**Recommendation:** {report.recommendation}")
    lines.append("")
    lines.append("| Competency | Average | Weight | Turns |")
    lines.append("|---|---|---|---|")
    for score in report.competencies:
        lines.append(
            f"| {score.competency} | {score.average:.2f} | {score.weight} | {score.turns} |"
        )
    lines.append("")
    lines.append(f"**Summary:** {report.summary}")
    lines.append("")
    if report.strengths:
        lines.append("**Strengths**")
        lines.extend(f"- {item}" for item in report.strengths)
        lines.append("")
    if report.gaps:
        lines.append("**Gaps**")
        lines.extend(f"- {item}" for item in report.gaps)
    return "\n".join(lines)
