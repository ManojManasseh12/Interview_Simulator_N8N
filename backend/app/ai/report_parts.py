"""Helper steps for building the final scored interview report."""

from __future__ import annotations

import logging
import re

from app.ai.evidence import turn_has_verified_evidence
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
from app.core.config import Settings

logger = logging.getLogger(__name__)

#: Longest answer excerpt included as evidence in the report.
MAX_QUOTE_CHARS = 180

_CITATION_RE = re.compile(r"\bturns?\s+(\d+(?:\s*,\s*\d+)*)", re.IGNORECASE)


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


def build_evidence(state: InterviewState) -> list[CompetencyEvidence]:
    """One supporting answer per assessed competency (best score, then longest).

    Deliberately skips non-answers: "d" is not evidence for or against a
    competency and must not be presented as a quote.
    """
    grouped: dict[str, list[TurnLogEntry]] = {}
    for entry in state.history:
        if is_evidence(entry):
            grouped.setdefault(entry.competency, []).append(entry)
    items: list[CompetencyEvidence] = []
    for competency, entries in grouped.items():
        verified_entries = [
            entry for entry in entries if turn_has_verified_evidence(entry)
        ]
        pool = verified_entries or entries
        entry = max(pool, key=lambda item: (item.score, len(item.answer)))
        verified = bool(verified_entries)
        quote_source = entry.evidence.strip() if verified else entry.answer
        items.append(
            CompetencyEvidence(
                competency=competency,
                turn_number=entry.turn_number,
                score=entry.score,
                quote=_excerpt(quote_source),
                rationale=entry.rationale.strip(),
                evidence_verified=verified,
                low_confidence=not verified,
            )
        )
    return items


def _cites_turn(text: str, valid_turns: set[int]) -> bool:
    """True when a strength or gap cites an actual transcript turn."""
    citations = [
        int(number)
        for match in _CITATION_RE.finditer(text)
        for number in re.findall(r"\d+", match.group(1))
    ]
    return bool(citations) and all(number in valid_turns for number in citations)


def model_name(settings: Settings) -> str:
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


def limited_evidence_notes(history: list[TurnLogEntry]) -> list[str]:
    """Neutral turn-level observations for a weak interview.

    These are not strengths: placing them under a Strengths heading would make
    a caveated observation look like a positive result.
    """
    limited = sorted(
        (
            (entry.turn_number, " ".join(entry.strengths.split()))
            for entry in history
            if entry.strengths.strip() and is_evidence(entry)
        ),
        key=lambda item: item[0],
    )
    return [
        f"Limited evidence — turn {number}: {text}"
        for number, text in limited[:2]
    ]


def _strengths_from_scores(
    ranked: list[CompetencyScore],
    history: list[TurnLogEntry],
    turn_numbers: dict[str, list[int]],
) -> list[str]:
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
    return strengths


def _heuristic_strengths(
    ranked: list[CompetencyScore],
    history: list[TurnLogEntry],
    turn_numbers: dict[str, list[int]],
) -> list[str]:
    strengths = _strengths_from_scores(ranked, history, turn_numbers)
    if not strengths:
        strengths = ["None demonstrated"]
    return strengths


def _heuristic_gaps(
    ranked: list[CompetencyScore],
    history: list[TurnLogEntry],
    turn_numbers: dict[str, list[int]],
    not_assessed: list[str],
    skipped_competencies: list[str],
    no_usable_answer_competencies: list[str],
) -> list[str]:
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
    low_confidence = [score.competency for score in ranked if score.low_confidence]
    if low_confidence:
        gaps.append(
            "Limited quote support: one or more scored turns have no verbatim "
            f"quote match for {', '.join(low_confidence)}."
        )
    if not_assessed:
        gaps.append(f"Not assessed: {', '.join(not_assessed)}.")
    if skipped_competencies:
        gaps.append(f"Skipped: {', '.join(skipped_competencies)}.")
    if no_usable_answer_competencies:
        gaps.append(
            f"No usable answer: {', '.join(no_usable_answer_competencies)}."
        )
    return gaps


def _join_names(names: list[str]) -> str:
    """Join competency names for prose: "a", "a and b", "a, b, and c"."""
    lowered = [name.lower() for name in names]
    if len(lowered) <= 1:
        return lowered[0] if lowered else ""
    if len(lowered) == 2:
        return f"{lowered[0]} and {lowered[1]}"
    return ", ".join(lowered[:-1]) + f", and {lowered[-1]}"


def _summary_text(
    ranked: list[CompetencyScore],
    overall: float,
    total: int,
    ended_early: bool,
    ended_early_reason: str,
    assessed_count: int,
) -> str:
    if ended_early:
        summary = (
            f"{ended_early_reason} Only {assessed_count} of {total} competencies "
            f"were assessed. "
        )
    else:
        summary = (
            f"The candidate completed the adaptive interview with an overall score "
            f"of {overall:.1f}/5 across {assessed_count} of {total} competencies. "
        )
        if len(ranked) > 1 and ranked[0].average == ranked[-1].average:
            names = _join_names([score.competency for score in ranked])
            summary += (
                f"All assessed areas tied at {ranked[0].average:.1f}/5: {names}. "
            )
        else:
            if ranked:
                top_score = ranked[0].average
                top = [score for score in ranked if score.average == top_score]
                if len(top) == 1:
                    summary += (
                        f"The strongest assessed area was "
                        f"{top[0].competency.lower()} ({top_score:.1f}/5). "
                    )
                else:
                    names = _join_names([score.competency for score in top])
                    summary += (
                        f"The strongest assessed areas were {names} "
                        f"({top_score:.1f}/5). "
                    )
            if len(ranked) > 1:
                low_score = ranked[-1].average
                bottom = [score for score in ranked if score.average == low_score]
                if len(bottom) == 1:
                    summary += (
                        f"The weakest assessed area was "
                        f"{bottom[0].competency.lower()} ({low_score:.1f}/5). "
                    )
                else:
                    names = _join_names([score.competency for score in bottom])
                    summary += (
                        f"The weakest assessed areas were {names} "
                        f"({low_score:.1f}/5). "
                    )
    low_confidence = [score.competency for score in ranked if score.low_confidence]
    if low_confidence:
        summary += (
            "Limited quote support: one or more scored turns have no verbatim "
            f"quote match for {', '.join(low_confidence)}. "
        )
    summary += "This is decision support, not an automated hiring decision."
    return summary


def heuristic_summary(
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
    """Deterministic report prose and bullets when the model cannot write them."""
    ranked = sorted(scores, key=lambda s: s.average, reverse=True)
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
    strengths = _heuristic_strengths(ranked, history, turn_numbers)
    gaps = _heuristic_gaps(
        ranked,
        history,
        turn_numbers,
        not_assessed,
        skipped_competencies,
        no_usable_answer_competencies,
    )
    summary = _summary_text(
        ranked,
        overall,
        total,
        ended_early,
        ended_early_reason,
        len(scores),
    )
    return summary, strengths, gaps


def early_end_reason(state: InterviewState) -> str:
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


def classify_unassessed(
    state: InterviewState, scores: list[CompetencyScore]
) -> tuple[list[str], list[str], list[str]]:
    """Split unassessed competencies into not-assessed, skipped, no-usable."""
    assessed_names = {score.competency for score in scores}
    asked_names = state.asked_competencies()
    skipped_competencies: list[str] = []
    no_usable_answer_competencies: list[str] = []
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
    return not_assessed, skipped_competencies, no_usable_answer_competencies


def build_insufficient_report(
    state: InterviewState,
    total_competencies: int,
    not_assessed: list[str],
    skipped_competencies: list[str],
    no_usable_answer_competencies: list[str],
) -> InterviewReport:
    """Report returned when no competency has an assessable answer."""
    ended_early = state.session.status == "ended_early"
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
        ended_early=ended_early,
        ended_early_reason=early_end_reason(state) if ended_early else "",
        evidence=[],
        low_confidence_competencies=[],
        verified_evidence_turns=0,
        scored_turns=0,
        notes=[],
        critical_weaknesses=[],
        model=state.model_used,
    )


def generate_model_summary(
    state: InterviewState,
    scores: list[CompetencyScore],
    client: LLMClient | None,
    settings: Settings,
) -> tuple[str, list[str], list[str]] | None:
    """Ask the model for report prose; return None on any failure."""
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
        return None
    return summary, strengths, gaps


def merge_summary_bullets(
    state: InterviewState,
    scores: list[CompetencyScore],
    model_parts: tuple[str, list[str], list[str]] | None,
    heuristic: tuple[str, list[str], list[str]],
) -> tuple[str, list[str], list[str]]:
    """Prefer model prose, falling back to cited heuristic bullets."""
    summary, strengths, gaps = model_parts or ("", [], [])
    heuristic_summary_text, heuristic_strengths, heuristic_gaps = heuristic
    if not summary:
        summary = heuristic_summary_text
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
    return summary, strengths, gaps
