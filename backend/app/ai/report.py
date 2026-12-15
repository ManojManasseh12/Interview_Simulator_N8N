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
    is_evidence,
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
    """Average the per-turn scores for every competency that was assessed.

    Skipped and unusable turns are absence of evidence, not a low score.
    """
    scores: dict[str, list[int]] = {}
    for entry in state.history:
        if not is_evidence(entry):
            continue
        scores.setdefault(entry.competency, []).append(entry.score)
    weights = {c.name: c.weight for c in state.session.competencies}
    aggregated: list[CompetencyScore] = []
    for competency in state.session.competencies:
        values = scores.get(competency.name)
        if not values:
            continue
        aggregated.append(
            CompetencyScore(
                competency=competency.name,
                average=round(sum(values) / len(values), 1),
                turns=len(values),
                weight=weights.get(competency.name, 1),
            )
        )
    return aggregated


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


def _turn_numbers(state: InterviewState) -> dict[str, list[int]]:
    turns: dict[str, list[int]] = {}
    for entry in state.history:
        if is_evidence(entry):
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
        if not is_evidence(entry):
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


def _turn_phrase(numbers: list[int]) -> str:
    """Format turn citations with the right singular/plural ("turn 4")."""
    if not numbers:
        return ""
    label = "turn" if len(numbers) == 1 else "turns"
    return f"{label} {', '.join(str(number) for number in numbers)}"


def _best_note(
    history: list[TurnLogEntry],
    competency: str,
    attr: str,
    *,
    highest: bool,
) -> tuple[int, str] | None:
    """The most informative turn-level strength or gap for a competency."""
    notes = [
        entry
        for entry in history
        if entry.competency == competency
        and is_evidence(entry)
        and getattr(entry, attr).strip()
    ]
    if not notes:
        return None
    ordered = sorted(
        notes,
        key=lambda entry: (entry.score, len(getattr(entry, attr))),
        reverse=highest,
    )
    entry = ordered[0]
    return entry.turn_number, " ".join(getattr(entry, attr).split())


def _heuristic_summary(
    scores: list[CompetencyScore],
    overall: float,
    *,
    history: list[TurnLogEntry],
    not_assessed: list[str] | None = None,
    skipped_competencies: list[str] | None = None,
    no_usable_answer_competencies: list[str] | None = None,
    competency_count: int | None = None,
    ended_early: bool = False,
    ended_early_reason: str = "",
    turn_numbers: dict[str, list[int]] | None = None,
) -> tuple[str, list[str], list[str]]:
    ranked = sorted(scores, key=lambda s: s.average, reverse=True)
    weakest = ranked[-1] if ranked else None
    not_assessed = not_assessed or []
    skipped_competencies = skipped_competencies or []
    no_usable_answer_competencies = no_usable_answer_competencies or []
    turn_numbers = turn_numbers or {}
    total = competency_count or (
        len(scores)
        + len(skipped_competencies)
        + len(no_usable_answer_competencies)
        + len(not_assessed)
    )

    # Strengths quote what the candidate actually said, not the average.
    strengths: list[str] = []
    for score in ranked[:3]:
        if score.average < 3.0:
            continue
        note = _best_note(history, score.competency, "strengths", highest=True)
        if note:
            strengths.append(f"{score.competency} — turn {note[0]}: {note[1]}")
        else:
            phrase = _turn_phrase(turn_numbers.get(score.competency, []))
            strengths.append(
                f"{score.competency} — {phrase}: answered with enough depth to assess."
            )
    if not strengths:
        # A weak interview can still contain one real strength. Show it as
        # limited evidence instead of hiding it behind "None demonstrated".
        limited = sorted(
            (
                (entry.turn_number, " ".join(entry.strengths.split()))
                for entry in history
                if entry.strengths.strip() and is_evidence(entry)
            ),
            key=lambda item: item[0],
        )
        strengths = [
            f"Limited evidence — turn {number}: {text}"
            for number, text in limited[:2]
        ]
    if not strengths:
        strengths = ["None demonstrated"]

    # Gaps use the turn-level gap the model recorded, not a restated score.
    gaps: list[str] = []
    for score in ranked:
        if score.average >= 3.0:
            continue
        note = _best_note(history, score.competency, "gaps", highest=False)
        if note:
            gaps.append(f"{score.competency} — turn {note[0]}: {note[1]}")
        else:
            phrase = _turn_phrase(turn_numbers.get(score.competency, []))
            gaps.append(
                f"{score.competency} — {phrase}: answer did not show enough "
                f"depth to assess."
            )
    gaps = gaps[:4]
    if not gaps:
        cited_turns = sorted(
            turn for values in turn_numbers.values() for turn in values
        )
        phrase = _turn_phrase(cited_turns)
        gaps = [f"No material gaps identified ({phrase})."] if phrase else []
    if not_assessed:
        gaps.append(f"Not assessed: {', '.join(not_assessed)}.")
    if skipped_competencies:
        gaps.append(f"Skipped: {', '.join(skipped_competencies)}.")
    if no_usable_answer_competencies:
        gaps.append(
            f"No usable answer: {', '.join(no_usable_answer_competencies)}."
        )

    if ended_early:
        summary = (
            f"{ended_early_reason} Only {len(scores)} of {total} competencies "
            f"were assessed. "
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


def _early_end_reason(state: InterviewState) -> str:
    """Plain-language cause of an early end, naming the actual mechanism."""
    tail = state.consecutive_no_answers
    skips = sum(1 for entry in state.history if entry.skipped)
    if tail:
        reason = (
            f"The interview ended early after {len(state.history)} turns: "
            f"{tail} consecutive replies contained no usable text "
            f"(empty, punctuation, or keyboard mash)."
        )
    else:
        reason = (
            f"The interview ended early after {len(state.history)} turns with "
            f"insufficient evidence."
        )
    if skips:
        verb = "was" if skips == 1 else "were"
        reason += f" {skips} turn{'' if skips == 1 else 's'} {verb} skipped."
    return reason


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
    assessed_names = {score.competency for score in scores}
    asked_names = state.asked_competencies()
    skipped_competencies = []
    no_usable_answer_competencies = []
    not_assessed = [
        c.name for c in state.session.competencies if c.name not in asked_names
    ]
    for competency in state.session.competencies:
        if competency.name in assessed_names or competency.name not in asked_names:
            continue
        turns = [
            entry
            for entry in state.history
            if entry.competency == competency.name
        ]
        if any(entry.skipped for entry in turns):
            skipped_competencies.append(competency.name)
        else:
            no_usable_answer_competencies.append(competency.name)

    if not scores:
        return InterviewReport(
            session_id=state.session.session_id,
            job_title=state.session.job_title,
            seniority=state.session.seniority,
            total_turns=state.answers_given,
            candidate_name=state.session.candidate_name,
            interview_date=state.session.created_at,
            competencies=[],
            overall_score=None,
            summary="No assessable answers were given.",
            recommendation="inconclusive",
            strengths=[],
            gaps=[],
            competency_count=total_competencies,
            assessed_count=0,
            skipped_competencies=skipped_competencies,
            no_usable_answer_competencies=no_usable_answer_competencies,
            not_assessed=not_assessed,
            ended_early=state.session.status == "ended_early",
            ended_early_reason=(
                _early_end_reason(state)
                if state.session.status == "ended_early"
                else ""
            ),
            evidence=[],
            model=state.model_used or _model_name(settings),
        )

    overall = overall_score(scores)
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
                history=[entry for entry in state.history if is_evidence(entry)],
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
        history=state.history,
        not_assessed=not_assessed,
        skipped_competencies=skipped_competencies,
        no_usable_answer_competencies=no_usable_answer_competencies,
        competency_count=total_competencies,
        ended_early=ended_early,
        ended_early_reason=_early_end_reason(state),
        turn_numbers=turn_numbers,
    )
    if not summary:
        summary = heuristic_summary
    # Every strength and gap must cite the turns that support it. If the model
    # ignored that rule, fall back to the cited heuristic bullets rather than
    # printing unsupported claims.
    valid_turns = {entry.turn_number for entry in state.history}
    if scores and all(score.average <= 2 for score in scores):
        # Even a weak interview can show one real strength; keep it as limited
        # evidence rather than hiding it.
        strengths = heuristic_strengths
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
        ended_early_reason=_early_end_reason(state) if ended_early else "",
        evidence=_evidence(state),
        model=state.model_used or _model_name(settings),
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
    score_text = (
        f"{report.overall_score:.1f}/5"
        if report.overall_score is not None
        else "— (insufficient evidence)"
    )
    lines.append(
        f"**Overall score:** {score_text} — "
        f"**Recommendation:** {report.recommendation}"
    )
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
    lines.append(coverage_line)
    lines.append("")
    lines.append("| Competency | Average | Weight | Turns |")
    lines.append("|---|---|---|---|")
    for score in report.competencies:
        lines.append(
            f"| {score.competency} | {score.average:.1f} | {score.weight} | {score.turns} |"
        )
    lines.extend(
        f"| {name} | Skipped | — | — |" for name in report.skipped_competencies
    )
    lines.extend(
        f"| {name} | No usable answer | — | — |"
        for name in report.no_usable_answer_competencies
    )
    lines.extend(
        f"| {name} | Not assessed | — | 0 |" for name in report.not_assessed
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
