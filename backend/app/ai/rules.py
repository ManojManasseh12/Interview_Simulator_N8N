"""Hard rules applied after the LLM's judgment.

Split of responsibility:
  * The model decides judgment: the score, the decision *suggestion*, and wording.
  * This module enforces the rules the product guarantees, regardless of what
    the model returned: turn budget, coverage, follow-up caps, non-answer
    handling, question hygiene and early termination.

Every adjustment is recorded in ``RuleOutcome.notes`` so it is visible in logs
and easy to test.
"""

from __future__ import annotations

from app.ai.rule_checks import (
    MAX_QUESTION_WORDS,
    SIMILARITY_THRESHOLD,
    RuleOutcome,
    apply_coverage_reservation,
    apply_early_end,
    apply_followup_cap,
    apply_off_topic_rule,
    apply_question_hygiene,
    apply_scaffolding,
    build_turn_entry,
    choose_next_competency,
    classify_answer,
    enforce_minimum_turns,
    enforce_turn_maximum,
    ensure_next_question,
    fallback_question,
    is_declined,
    is_meaningless,
    is_no_answer,
    looks_like_injection,
    move_after_non_answer,
    question_has_multiple_questions,
    question_too_long,
    questions_similar,
    reclassify_advance,
    schedule_coverage,
    sync_competency_label,
    truncate_question,
)
from app.ai.schemas import InterviewState, TurnResult
from app.core.config import Settings

__all__ = [
    "MAX_QUESTION_WORDS",
    "SIMILARITY_THRESHOLD",
    "RuleOutcome",
    "apply_rules",
    "fallback_question",
    "is_declined",
    "is_meaningless",
    "is_no_answer",
    "looks_like_injection",
    "question_has_multiple_questions",
    "question_too_long",
    "questions_similar",
    "truncate_question",
]


def apply_rules(
    result: TurnResult,
    state: InterviewState,
    settings: Settings,
    answer: str | None = None,
) -> RuleOutcome:
    """Apply product rules to one LLM turn result, in place.

    ``answer`` is the candidate's raw text. It is optional so existing tests
    can call the rules without it; when omitted, no-answer detection is skipped.
    """
    notes: list[str] = []
    meaningless, _, no_answer = classify_answer(result, answer, notes)
    competency = sync_competency_label(result, state, notes)
    current_turn = build_turn_entry(state, result, answer, competency)
    if answer and not no_answer and current_turn.low_confidence:
        notes.append(
            "score evidence quote is missing or not found verbatim in the "
            "answer; quote match unconfirmed (score unchanged)"
        )
    schedule = schedule_coverage(state, current_turn, competency)

    apply_off_topic_rule(result, notes)
    effective_max = settings.max_turns_for(len(state.session.competencies))
    answered_after = state.answers_given + 1
    remaining_after = effective_max - answered_after
    apply_followup_cap(
        result,
        state,
        settings,
        competency,
        schedule.unassessed_excl,
        schedule.untouched_excl,
        notes,
    )
    move_after_non_answer(result, no_answer, schedule.pending, notes)
    no_answers_after = state.consecutive_no_answers + (1 if meaningless else 0)
    early_end_due = no_answers_after >= settings.no_answer_limit
    apply_coverage_reservation(
        result,
        schedule.pending,
        schedule.unassessed_excl,
        remaining_after,
        early_end_due,
        notes,
    )
    reclassify_advance(result, schedule.pending, notes)
    enforce_minimum_turns(result, answered_after, settings, notes)
    enforce_turn_maximum(
        result,
        answered_after,
        effective_max,
        schedule.untouched_excl,
        early_end_due,
        notes,
    )
    apply_early_end(result, early_end_due, no_answers_after, notes)
    simpler = apply_scaffolding(state, result, no_answer, notes)

    declared_next = result.next_competency.strip()
    next_competency = choose_next_competency(
        result, competency, schedule.untouched_excl, schedule.revisit_excl
    )
    regenerate = apply_question_hygiene(
        result, state, declared_next, next_competency, simpler, notes
    )
    ensure_next_question(result, state, competency, simpler, notes)
    return RuleOutcome(
        result=result,
        notes=notes,
        next_competency=result.next_competency,
        regenerate_question=regenerate,
        simpler_question=simpler,
    )
