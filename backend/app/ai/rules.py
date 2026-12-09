"""Hard rules applied after Claude's judgment.

Split of responsibility:
  * Claude decides judgment: the score, probe/advance/escalate/redirect, wording.
  * This module enforces the rules the product guarantees, regardless of what
    the model returned: minimum turns, coverage, probe caps, off-topic handling.

Every adjustment is recorded in ``RuleOutcome.notes`` so it is visible in logs
and easy to test.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from app.ai.schemas import Decision, InterviewState, TurnResult
from app.core.config import Settings


@dataclass
class RuleOutcome:
    """The (possibly adjusted) turn result plus a log of what code overrode."""

    result: TurnResult
    notes: list[str] = field(default_factory=list)


def _valid_competencies(state: InterviewState) -> list[str]:
    return [c.name for c in state.session.competencies]


def _coerce_competency(result: TurnResult, state: InterviewState) -> str | None:
    """Ensure the evaluated competency is one we actually track."""
    valid = _valid_competencies(state)
    current = result.evaluation.competency
    if current in valid:
        return None

    untouched = state.untouched_competencies()
    fallback = untouched[0] if untouched else (state.current_competency or valid[0])
    result.evaluation.competency = fallback
    return f"unknown competency {current!r} mapped to {fallback!r}"


def apply_rules(
    result: TurnResult,
    state: InterviewState,
    settings: Settings,
) -> RuleOutcome:
    """Apply product rules to one Claude turn result, in place."""
    notes: list[str] = []

    # 1. Keep competency names inside the tracked set.
    note = _coerce_competency(result, state)
    if note:
        notes.append(note)
    competency = result.evaluation.competency

    # 2. Off-topic answers are always a redirect and score 1.
    if result.off_topic:
        if result.decision != Decision.redirect:
            result.decision = Decision.redirect
            notes.append("off-topic answer forced decision=redirect")
        if result.evaluation.score != 1:
            result.evaluation.score = 1
            notes.append("off-topic answer forced score=1")

    # 3. Probe cap: after N consecutive probes, move on.
    if result.decision == Decision.probe and state.probes_on(competency) >= settings.max_probes_per_competency:
        untouched = [c for c in state.untouched_competencies() if c != competency]
        result.decision = Decision.advance if untouched else Decision.escalate
        notes.append(
            f"probe cap reached on {competency!r}; forced decision={result.decision.value}"
        )

    # 4. Never end before the minimum number of turns.
    answered_after_this_turn = state.answers_given + 1
    if result.interview_complete and answered_after_this_turn < settings.min_turns:
        result.interview_complete = False
        notes.append(
            f"blocked early completion at turn {answered_after_this_turn} "
            f"(min {settings.min_turns})"
        )

    # 5. Never end until every competency has been asked at least once,
    #    unless we have hit the hard maximum.
    if result.interview_complete and answered_after_this_turn < settings.max_turns:
        remaining = [c for c in state.untouched_competencies() if c != competency]
        if remaining:
            result.interview_complete = False
            notes.append(f"blocked completion; competencies still uncovered: {remaining}")

    # 6. Hard maximum: always complete.
    if answered_after_this_turn >= settings.max_turns:
        if not result.interview_complete:
            notes.append(f"hard maximum of {settings.max_turns} turns reached")
        result.interview_complete = True

    # 7. An "advance" with no untouched competency is really an escalation.
    if result.decision == Decision.advance:
        untouched = [c for c in state.untouched_competencies() if c != competency]
        if not untouched:
            result.decision = Decision.escalate
            notes.append("advance requested with no untouched competencies; forced escalate")

    # 8. A live turn must always carry a next question.
    if not result.interview_complete and not result.next_question.strip():
        result.next_question = (
            f"Can you go deeper on {competency.lower()} and walk me through a concrete example?"
        )
        notes.append("missing next_question; inserted a safe fallback")

    return RuleOutcome(result=result, notes=notes)
