"""Competency aggregation and the final scored report.

Deterministic maths lives here (averages, weights, recommendation thresholds).
Claude only writes the prose summary, and a heuristic fallback keeps the report
usable if that call fails.
"""

from __future__ import annotations

import logging
import re

from app.ai.llm import LLMClient, LLMError
from app.ai.prompts import render_report_prompt
from app.ai.schemas import (
    CompetencyEvidence,
    CompetencyScore,
    InterviewReport,
    InterviewState,
    TurnLogEntry,
)
from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)

#: Below this share of competencies assessed, the evidence is insufficient.
COVERAGE_THRESHOLD = 0.6

#: Longest answer excerpt included as evidence in the report.
MAX_QUOTE_CHARS = 180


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


def recommendation_from_score(
    score: float,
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
    if ended_early:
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


def _turn_numbers(state: InterviewState) -> dict[str, list[int]]:
    turns: dict[str, list[int]] = {}
    for entry in state.history:
        turns.setdefault(entry.competency, []).append(entry.turn_number)
    return turns


def _excerpt(answer: str, limit: int = MAX_QUOTE_CHARS) -> str:
    """Trim an answer to a readable quote on a word boundary."""
    text = " ".join(answer.split())
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(" ,;:-")
    return f"{cut}…"


def _evidence(state: InterviewState) -> list[CompetencyEvidence]:
    """One supporting answer per assessed competency (best score, then longest).

    Deliberately skips non-answers: "d" is not evidence for or against a
    competency and must not be presented as a quote.
    """
    best: dict[str, TurnLogEntry] = {}
    for entry in state.history:
        if entry.no_answer or not entry.answer.strip():
            continue
        current = best.get(entry.competency)
        if current is None or (entry.score, len(entry.answer)) > (
            current.score,
            len(current.answer),
        ):
            best[entry.competency] = entry
    return [
        CompetencyEvidence(
            competency=entry.competency,
            turn_number=entry.turn_number,
            score=entry.score,
            quote=_excerpt(entry.answer),
        )
        for entry in best.values()
    ]


_CITATION_RE = re.compile(r"\bturns?\s+(\d+(?:\s*,\s*\d+)*)", re.IGNORECASE)


def _cites_turn(text: str, valid_turns: set[int]) -> bool:
    """True when a strength or gap cites an actual transcript turn."""
    citations = [
        int(number)
        for match in _CITATION_RE.finditer(text)
        for number in re.findall(r"\d+", match.group(1))
    ]
    return bool(citations) and all(number in valid_turns for number in citations)


def _model_name(settings: Settings) -> str:
    providers = settings.configured_llm_providers
    if not providers:
        return ""
    provider = providers[0]
    if provider == "anthropic":
        return settings.anthropic_model_effective
    return getattr(settings, f"{provider}_model", "")


def _heuristic_summary(
    scores: list[CompetencyScore],
    overall: float,
    *,
    not_assessed: list[str] | None = None,
    ended_early: bool = False,
    total_turns: int = 0,
    turn_numbers: dict[str, list[int]] | None = None,
) -> tuple[str, list[str], list[str]]:
    ranked = sorted(scores, key=lambda s: s.average, reverse=True)
    weakest = ranked[-1] if ranked else None
    not_assessed = not_assessed or []
    turn_numbers = turn_numbers or {}
    total = len(scores) + len(not_assessed)

    strengths = [
        f"{s.competency} — turns {_turns(turn_numbers, s.competency)}: "
        f"{s.average:.1f}/5"
        for s in ranked[:3]
        if s.average >= 3.0
    ]
    gaps = [
        f"{s.competency} — turns {_turns(turn_numbers, s.competency)}: "
        f"{s.average:.1f}/5"
        for s in reversed(ranked[-3:])
        if s.average < 3.0
    ]
    if scores and all(score.average <= 2 for score in scores):
        strengths = ["None demonstrated"]
    elif not strengths:
        strengths = ["None demonstrated"]
    if not gaps:
        cited_turns = sorted(
            turn for values in turn_numbers.values() for turn in values
        )
        turn_citation = ", ".join(str(turn) for turn in cited_turns)
        gaps = (
            [f"No material gaps identified (turns {turn_citation})."]
            if turn_citation
            else []
        )
    if not_assessed:
        gaps.append(f"Not assessed: {', '.join(not_assessed)}.")

    if ended_early:
        summary = (
            f"The interview ended early after {total_turns} turn(s) because the "
            f"candidate gave no substantive answers. Only {len(scores)} of {total} "
            f"competencies were assessed. "
        )
    else:
        summary = (
            f"The candidate completed the adaptive interview with an overall score "
            f"of {overall:.1f}/5 across {len(scores)} of {total} competencies. "
        )
        if ranked:
            summary += (
                f"The strongest assessed area was {ranked[0].competency.lower()} "
                f"({ranked[0].average:.1f}/5). "
            )
        if weakest and weakest is not ranked[0]:
            summary += (
                f"The weakest assessed area was {weakest.competency.lower()} "
                f"({weakest.average:.1f}/5). "
            )
    summary += "This is decision support, not an automated hiring decision."
    return summary, strengths, gaps


def _turns(turn_numbers: dict[str, list[int]], competency: str) -> str:
    values = turn_numbers.get(competency) or []
    return ", ".join(str(v) for v in values) if values else "—"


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
    if not scores:
        raise ReportError("No scores were recorded for any competency.")
    overall = overall_score(scores)

    total_competencies = len(state.session.competencies)
    assessed_names = {score.competency for score in scores}
    not_assessed = [
        c.name for c in state.session.competencies if c.name not in assessed_names
    ]
    ended_early = state.session.status == "ended_early"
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

    summary = ""
    strengths: list[str] = []
    gaps: list[str] = []
    turn_numbers = _turn_numbers(state)
    heuristic_strengths: list[str] = []
    heuristic_gaps: list[str] = []

    # When most of the role was never assessed, a model-written narrative
    # tends to invent engagement that did not happen. Use the honest heuristic.
    use_llm = not ended_early and not low_coverage
    if use_llm:
        try:
            client = client or LLMClient(settings)
            prompt = render_report_prompt(
                job_title=state.session.job_title,
                seniority=getattr(
                    state.session.seniority, "value", str(state.session.seniority)
                ),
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
            strengths = [
                str(x).strip() for x in data.get("strengths", []) if str(x).strip()
            ][:5]
            gaps = [
                str(x).strip() for x in data.get("gaps", []) if str(x).strip()
            ][:5]
        except (LLMError, Exception) as exc:  # noqa: BLE001 - never fail the report
            logger.warning("Report summary generation failed, using heuristic: %s", exc)

    heuristic_summary, heuristic_strengths, heuristic_gaps = _heuristic_summary(
        scores,
        overall,
        not_assessed=not_assessed,
        ended_early=ended_early,
        total_turns=state.answers_given,
        turn_numbers=turn_numbers,
    )
    if not summary:
        summary = heuristic_summary
    # Every strength and gap must cite the turns that support it. If the model
    # ignored that rule, fall back to the cited heuristic bullets rather than
    # printing unsupported claims.
    valid_turns = {entry.turn_number for entry in state.history}
    if scores and all(score.average <= 2 for score in scores):
        strengths = ["None demonstrated"]
    else:
        cited_strengths = [
            item for item in strengths if _cites_turn(item, valid_turns)
        ]
        strengths = cited_strengths or heuristic_strengths
    cited_gaps = [item for item in gaps if _cites_turn(item, valid_turns)]
    gaps = cited_gaps or heuristic_gaps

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
        competency_count=total_competencies,
        assessed_count=len(scores),
        not_assessed=not_assessed,
        ended_early=ended_early,
        evidence=_evidence(state),
        model=_model_name(settings),
    )


def render_report_markdown(report: InterviewReport) -> str:
    """Human-readable markdown version, used by the CLI and Streamlit."""
    lines: list[str] = []
    lines.append(f"## Interview Report — {report.job_title}")
    lines.append("")
    lines.append(
        f"**Session:** {report.session_id}  |  "
        f"**Seniority:** {getattr(report.seniority, 'value', report.seniority)}  |  "
        f"**Turns:** {report.total_turns}"
    )
    lines.append("")
    lines.append(f"**Overall score:** {report.overall_score:.2f}/5 — "
                 f"**Recommendation:** {report.recommendation}")
    coverage_line = (
        f"**Coverage:** {report.assessed_count} of {report.competency_count} "
        "competencies assessed"
    )
    if report.not_assessed:
        coverage_line += f" — not assessed: {', '.join(report.not_assessed)}"
    lines.append(coverage_line)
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
