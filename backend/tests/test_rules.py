"""Tests for the hard rules applied after Claude's judgment."""

from __future__ import annotations

from app.ai.rules import apply_rules
from app.ai.schemas import Competency, Decision, TurnResult
from tests.conftest import make_entry


def _turn(*, competency="API design", score=2, decision="probe", off_topic=False,
          complete=False, next_question="Next question?", why="Because.") -> TurnResult:
    return TurnResult.model_validate(
        {
            "evaluation": {"competency": competency, "score": score},
            "decision": decision,
            "off_topic": off_topic,
            "why_note": why,
            "next_question": next_question,
            "interview_complete": complete,
        }
    )


def test_off_topic_forces_redirect_and_score_one(state, settings):
    outcome = apply_rules(
        _turn(score=4, decision="advance", off_topic=True), state, settings
    )
    assert outcome.result.decision == Decision.redirect
    assert outcome.result.evaluation.score == 1


def test_probe_cap_forces_advance_when_untouched_remain(state, settings):
    state.current_competency = "API design"
    state.history = [make_entry(i, "API design", 2, "probe") for i in range(1, 4)]
    outcome = apply_rules(_turn(decision="probe"), state, settings)
    assert outcome.result.decision == Decision.advance


def test_probe_cap_forces_escalate_when_no_untouched(state, settings):
    state.session.competencies = [Competency(name="API design", weight=3)]
    state.current_competency = "API design"
    state.history = [make_entry(i, "API design", 2, "probe") for i in range(1, 4)]
    outcome = apply_rules(_turn(decision="probe"), state, settings)
    assert outcome.result.decision == Decision.escalate


def test_minimum_turns_blocks_early_completion(state, settings):
    outcome = apply_rules(_turn(score=4, decision="escalate", complete=True), state, settings)
    assert outcome.result.interview_complete is False


def test_coverage_blocks_completion(state, settings):
    state.history = [
        make_entry(i, "API design" if i % 2 else "Databases", 4, "advance")
        for i in range(1, 8)
    ]
    outcome = apply_rules(
        _turn(score=4, decision="advance", complete=True), state, settings
    )
    assert outcome.result.interview_complete is False
    assert "uncovered" in " ".join(outcome.notes)


def test_hard_maximum_does_not_complete_with_untouched_competencies(state, settings):
    state.history = [make_entry(i, "API design", 3, "probe") for i in range(1, 10)]
    outcome = apply_rules(_turn(decision="probe", complete=False), state, settings)
    assert outcome.result.interview_complete is False
    assert outcome.result.decision == Decision.advance
    assert outcome.next_competency in {"Databases", "Debugging", "Communication"}


def test_advance_without_untouched_becomes_escalate(state, settings):
    state.session.competencies = [Competency(name="API design", weight=3)]
    outcome = apply_rules(_turn(score=4, decision="advance"), state, settings)
    assert outcome.result.decision == Decision.escalate


def test_missing_next_question_gets_safe_fallback(state, settings):
    outcome = apply_rules(_turn(next_question=""), state, settings)
    assert outcome.result.next_question.strip()


def test_unknown_competency_is_mapped_to_a_tracked_one(state, settings):
    outcome = apply_rules(_turn(competency="Weird made-up skill"), state, settings)
    valid = {c.name for c in state.session.competencies}
    assert outcome.result.evaluation.competency in valid
