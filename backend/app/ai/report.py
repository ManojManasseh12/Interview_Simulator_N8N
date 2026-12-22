"""Competency aggregation and the final scored report.

Deterministic maths lives here (averages, weights, recommendation thresholds).
The configured LLM provider only writes the prose summary, and a heuristic
fallback keeps the report usable if that call fails.
"""

from __future__ import annotations

from app.ai.anchors import resolve_anchors
from app.ai.evidence import turn_has_verified_evidence
from app.ai.llm import LLMClient
from app.ai.report_parts import (
    MAX_QUOTE_CHARS,
    _turn_numbers,
    build_evidence,
    build_insufficient_report,
    classify_unassessed,
    early_end_reason,
    generate_model_summary,
    heuristic_summary,
    limited_evidence_notes,
    merge_summary_bullets,
    model_name,
)
from app.ai.schemas import (
    CompetencyEvidence,
    CompetencyScore,
    InterviewReport,
    InterviewState,
    TurnLogEntry,
    is_evidence,
)
from app.core.config import Settings, get_settings

__all__ = [
    "COVERAGE_THRESHOLD",
    "CRITICAL_MIN_TURNS",
    "CRITICAL_SCORE_THRESHOLD",
    "CRITICAL_WEIGHT_THRESHOLD",
    "MAX_QUOTE_CHARS",
    "ReportError",
    "aggregate_scores",
    "build_report",
    "critical_weaknesses",
    "overall_score",
    "recommendation_from_score",
    "render_report_markdown",
]

#: Below this share of competencies assessed, the evidence is insufficient.
COVERAGE_THRESHOLD = 0.6

#: Informational critical-weakness definition:
#:   * role-critical = competency weight 4 or 5 on the 1-5 weight scale;
#:   * low score = competency average below 3.0 ("meets expectations");
#:   * enough evidence = at least one assessable (scored) turn.
#: Skipped, no-answer and unassessed competencies are coverage/support issues,
#: not proven weaknesses. These warnings never alter the recommendation.
CRITICAL_WEIGHT_THRESHOLD = 4
CRITICAL_SCORE_THRESHOLD = 3.0
CRITICAL_MIN_TURNS = 1


class ReportError(RuntimeError):
    """Raised when a report cannot be built."""


def aggregate_scores(state: InterviewState) -> list[CompetencyScore]:
    """Average the per-turn scores for every competency that was assessed.

    Skipped and unusable turns are absence of evidence, not a low score.
    """
    entries: dict[str, list[TurnLogEntry]] = {}
    for entry in state.history:
        if not is_evidence(entry):
            continue
        entries.setdefault(entry.competency, []).append(entry)
    aggregated: list[CompetencyScore] = []
    for competency in state.session.competencies:
        turns = entries.get(competency.name)
        if not turns:
            continue
        values = [entry.score for entry in turns]
        verified_turns = sum(
            1 for entry in turns if turn_has_verified_evidence(entry)
        )
        aggregated.append(
            CompetencyScore(
                competency=competency.name,
                average=round(sum(values) / len(values), 1),
                turns=len(values),
                weight=competency.weight,
                anchors=resolve_anchors(competency, state.session.seniority),
                verified_turns=verified_turns,
                # Any unmatched scored turn limits quote support; one matched
                # quote must not hide the other unsupported scores.
                low_confidence=verified_turns < len(turns),
            )
        )
    return aggregated


def critical_weaknesses(scores: list[CompetencyScore]) -> list[str]:
    """Deterministic informational warnings; never used by recommendation logic."""
    warnings: list[str] = []
    for score in scores:
        if score.weight < CRITICAL_WEIGHT_THRESHOLD:
            continue
        if score.average >= CRITICAL_SCORE_THRESHOLD:
            continue
        if score.turns < CRITICAL_MIN_TURNS:
            continue
        turn_word = "turn" if score.turns == 1 else "turns"
        warnings.append(
            f"{score.competency} — average {score.average:.1f}/5 across "
            f"{score.turns} scored {turn_word} (role-critical weight "
            f"{score.weight}/5; {score.verified_turns}/{score.turns} verbatim "
            "quotes matched). Informational only; recommendation unchanged."
        )
    return warnings


def overall_score(scores: list[CompetencyScore]) -> float:
    """Weighted average of competency averages, rounded to one decimal.

    One decimal is the product rule: the screen and the PDF must never show
    two different numbers for the same interview.
    """
    total_weight = sum(s.weight for s in scores)
    if total_weight == 0:
        raise ReportError("Cannot score an interview with no answered competencies.")
    weighted = sum(s.average * s.weight for s in scores) / total_weight
    return round(max(1.0, min(5.0, weighted)), 1)


def recommendation_from_score(
    score: float | None,
    *,
    assessed_count: int = 0,
    competency_count: int = 0,
    assessed_weight: float | None = None,
    total_weight: float | None = None,
    ended_early: bool = False,
) -> str:
    """Map a score to a recommendation, downgrading when evidence is thin.

    A no-hire based on two of five competencies is unfair; coverage below 60%
    is reported as inconclusive instead.
    """
    if ended_early or score is None:
        return "inconclusive"
    if assessed_weight is not None and total_weight is not None and total_weight > 0:
        coverage = assessed_weight / total_weight
    elif competency_count:
        coverage = assessed_count / competency_count
    else:
        coverage = 1.0
    if coverage < COVERAGE_THRESHOLD:
        return "inconclusive"
    if score >= 4.0:
        return "hire"
    if score >= 3.0:
        return "maybe"
    return "no-hire"


def _score_recommendation(
    state: InterviewState,
    scores: list[CompetencyScore],
    overall: float,
    total_competencies: int,
    ended_early: bool,
) -> tuple[str, bool]:
    assessed_weight = sum(score.weight for score in scores)
    total_weight = sum(competency.weight for competency in state.session.competencies)
    low_coverage = (
        total_weight > 0
        and assessed_weight / total_weight < COVERAGE_THRESHOLD
    )
    recommendation = recommendation_from_score(
        overall,
        assessed_count=len(scores),
        competency_count=total_competencies,
        assessed_weight=assessed_weight,
        total_weight=total_weight,
        ended_early=ended_early,
    )
    return recommendation, low_coverage


def build_report(
    state: InterviewState,
    client: LLMClient | None = None,
    settings: Settings | None = None,
) -> InterviewReport:
    """Build the final scored report for a completed interview."""
    if not state.history:
        raise ReportError("Cannot build a report before the candidate has answered.")
    settings = settings or get_settings()
    scores = aggregate_scores(state)
    total_competencies = len(state.session.competencies)
    not_assessed, skipped_competencies, no_usable_answer_competencies = (
        classify_unassessed(state, scores)
    )
    if not scores:
        return build_insufficient_report(
            state,
            total_competencies,
            not_assessed,
            skipped_competencies,
            no_usable_answer_competencies,
        )

    overall = overall_score(scores)
    ended_early = state.session.status == "ended_early"
    recommendation, low_coverage = _score_recommendation(
        state, scores, overall, total_competencies, ended_early
    )
    # When most of the role was never assessed, a model-written narrative
    # tends to invent engagement that did not happen. Use the honest heuristic.
    model_parts = None
    if not ended_early and not low_coverage:
        model_parts = generate_model_summary(state, scores, client, settings)
    heuristic = heuristic_summary(
        scores,
        overall,
        history=state.history,
        not_assessed=not_assessed,
        skipped_competencies=skipped_competencies,
        no_usable_answer_competencies=no_usable_answer_competencies,
        competency_count=total_competencies,
        ended_early=ended_early,
        ended_early_reason=early_end_reason(state),
        turn_numbers=_turn_numbers(state),
    )
    summary, strengths, gaps = merge_summary_bullets(
        state, scores, model_parts, heuristic
    )
    scored_entries = [entry for entry in state.history if is_evidence(entry)]
    verified_evidence_turns = sum(
        1 for entry in scored_entries if turn_has_verified_evidence(entry)
    )
    notes = (
        limited_evidence_notes(state.history)
        if scores and all(score.average <= 2.0 for score in scores)
        else []
    )
    return InterviewReport(
        session_id=state.session.session_id,
        job_title=state.session.job_title,
        seniority=state.session.seniority,
        total_turns=state.answers_given,
        candidate_name=state.session.candidate_name,
        interview_date=state.session.created_at,
        competencies=scores,
        overall_score=overall,
        summary=summary,
        recommendation=recommendation,
        strengths=strengths,
        gaps=gaps,
        competency_count=total_competencies,
        assessed_count=len(scores),
        skipped_competencies=skipped_competencies,
        no_usable_answer_competencies=no_usable_answer_competencies,
        not_assessed=not_assessed,
        ended_early=ended_early,
        ended_early_reason=early_end_reason(state) if ended_early else "",
        evidence=build_evidence(state),
        low_confidence_competencies=[
            score.competency for score in scores if score.low_confidence
        ],
        verified_evidence_turns=verified_evidence_turns,
        scored_turns=len(scored_entries),
        notes=notes,
        critical_weaknesses=critical_weaknesses(scores),
        model=state.model_used or model_name(settings),
    )


def _quote_match_label(score: CompetencyScore) -> str:
    if score.verified_turns <= 0:
        return f"No quote match (0/{score.turns})"
    if score.verified_turns < score.turns:
        return f"Partial quote match ({score.verified_turns}/{score.turns})"
    return f"Quote matched ({score.verified_turns}/{score.turns})"


_markdown_evidence_label = _quote_match_label


def _markdown_coverage(report: InterviewReport) -> list[str]:
    coverage_line = (
        f"**Coverage:** {report.assessed_count} of {report.competency_count} "
        "competencies assessed"
    )
    if report.skipped_competencies:
        coverage_line += f" — skipped: {', '.join(report.skipped_competencies)}"
    if report.no_usable_answer_competencies:
        coverage_line += (
            f" — no usable answer: {', '.join(report.no_usable_answer_competencies)}"
        )
    if report.not_assessed:
        coverage_line += f" — not assessed: {', '.join(report.not_assessed)}"
    lines = [coverage_line]
    if report.scored_turns:
        quote_line = (
            f"**Quote matching:** {report.verified_evidence_turns} of "
            f"{report.scored_turns} scored turns have a verbatim quote match"
        )
        if report.low_confidence_competencies:
            quote_line += (
                " — limited quote support: "
                + ", ".join(report.low_confidence_competencies)
            )
        lines.append(quote_line)
        lines.append(
            "Quote matching confirms quoted text appears in the answer; "
            "it does not prove the score is correct."
        )
    return lines


def _markdown_competency_table(report: InterviewReport) -> list[str]:
    lines = [
        "| Competency | Average | Weight | Turns | Quote match |",
        "|---|---|---|---|---|",
    ]
    for score in report.competencies:
        lines.append(
            f"| {score.competency} | {score.average:.1f} | {score.weight} | "
            f"{score.turns} | {_markdown_evidence_label(score)} |"
        )
    lines.extend(
        f"| {name} | Skipped | — | — | — |"
        for name in report.skipped_competencies
    )
    lines.extend(
        f"| {name} | No usable answer | — | — | — |"
        for name in report.no_usable_answer_competencies
    )
    lines.extend(
        f"| {name} | Not assessed | — | 0 | — |" for name in report.not_assessed
    )
    return lines


def _markdown_anchors(report: InterviewReport) -> list[str]:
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
        return []
    lines = ["**Scoring anchors**"]
    for score in anchored:
        lines.append(
            f"- {score.competency} — 1: {score.anchors.score_1} | "
            f"3: {score.anchors.score_3} | 5: {score.anchors.score_5}"
        )
    lines.append("")
    return lines


def _markdown_evidence(items: list[CompetencyEvidence]) -> list[str]:
    if not items:
        return []
    lines = ["**Evidence**"]
    for item in items:
        status = (
            "verbatim quote matched"
            if item.evidence_verified
            else "no verbatim quote match in answer"
        )
        lines.append(
            f"- {item.competency} (turn {item.turn_number}, "
            f"{item.score}/5, {status}): “{item.quote}”"
        )
        if item.rationale:
            lines.append(f"  Rationale: {item.rationale}")
    lines.append("")
    return lines


def render_report_markdown(report: InterviewReport) -> str:
    """Human-readable markdown version, used by the CLI and Streamlit."""
    lines: list[str] = [
        f"## Interview Report — {report.job_title}",
        "",
        f"**Session:** {report.session_id}  |  "
        f"**Seniority:** {getattr(report.seniority, 'value', report.seniority)}  |  "
        f"**Turns:** {report.total_turns}",
        "",
    ]
    score_text = (
        f"{report.overall_score:.1f}/5"
        if report.overall_score is not None
        else "— (insufficient evidence)"
    )
    lines.append(
        f"**Overall score:** {score_text} — "
        f"**Recommendation:** {report.recommendation}"
    )
    lines.extend(_markdown_coverage(report))
    lines.append("")
    lines.extend(_markdown_competency_table(report))
    lines.append("")
    lines.extend(_markdown_anchors(report))
    lines.extend(_markdown_evidence(report.evidence))
    lines.append(f"**Summary:** {report.summary}")
    lines.append("")
    if report.critical_weaknesses:
        lines.append("**Role-critical competency watchlist (informational)**")
        lines.extend(f"- {item}" for item in report.critical_weaknesses)
        lines.append("")
    if report.strengths:
        lines.append("**Strengths**")
        lines.extend(f"- {item}" for item in report.strengths)
        lines.append("")
    if report.gaps:
        lines.append("**Gaps**")
        lines.extend(f"- {item}" for item in report.gaps)
        lines.append("")
    if report.notes:
        lines.append("**Additional notes**")
        lines.extend(f"- {item}" for item in report.notes)
    return "\n".join(lines)
