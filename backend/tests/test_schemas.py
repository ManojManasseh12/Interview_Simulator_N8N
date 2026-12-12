"""Tests for forgiving schema coercion and state helpers."""

from __future__ import annotations

from app.ai.schemas import Competency, Decision, InterviewReport, SessionSetup, TurnResult
from tests.conftest import make_entry


def _result(**overrides) -> TurnResult:
    payload = {
        "evaluation": {"competency": "API design", "score": 3},
        "decision": "probe",
        "why_note": "because",
        "next_question": "next?",
    }
    payload.update(overrides)
    return TurnResult.model_validate(payload)


def test_score_string_is_coerced():
    result = _result(evaluation={"competency": "API design", "score": "4"})
    assert result.evaluation.score == 4


def test_score_out_of_range_is_clamped():
    result = _result(evaluation={"competency": "API design", "score": 9})
    assert result.evaluation.score == 5


def test_decision_is_case_insensitive():
    result = _result(decision="Probe")
    assert result.decision == Decision.probe


def test_string_booleans_are_coerced():
    result = _result(off_topic="true", interview_complete="false")
    assert result.off_topic is True
    assert result.interview_complete is False


def test_unknown_fields_are_ignored():
    result = _result(extra_field="ignored")
    assert not hasattr(result, "extra_field")


def test_session_setup_deduplicates_competency_names_case_insensitively(session):
    setup = SessionSetup.model_validate(
        {
            **session.model_dump(),
            "competencies": [
                Competency(name="API design", weight=3),
                Competency(name="api DESIGN", weight=1),
                Competency(name="Databases", weight=2),
            ],
        }
    )

    assert [competency.name for competency in setup.competencies] == [
        "API design",
        "Databases",
    ]


def test_state_scores_and_coverage(state):
    state.history = [
        make_entry(1, "API design", 2, "probe"),
        make_entry(2, "API design", 3, "advance"),
        make_entry(3, "Databases", 4, "advance"),
    ]
    assert state.scores_by_competency()["API design"] == [2, 3]
    assert state.asked_competencies() == {"API design", "Databases"}
    assert state.untouched_competencies() == ["Debugging", "Communication"]
    assert state.turn_number == 4


def test_probes_on_counts_consecutive_tail(state):
    state.history = [
        make_entry(1, "API design", 2, "probe"),
        make_entry(2, "API design", 2, "probe"),
        make_entry(3, "Databases", 2, "probe"),
    ]
    assert state.probes_on("Databases") == 1
    assert state.probes_on("API design") == 0


def test_report_recommendation_normalisation():
    report = InterviewReport(
        session_id="INT-X",
        job_title="Role",
        seniority="mid",
        total_turns=2,
        competencies=[{"competency": "A", "average": 4.0, "turns": 2, "weight": 1}],
        overall_score=4.0,
        summary="ok",
        recommendation="Strong Hire",
        strengths=[],
        gaps=[],
    )
    assert report.recommendation == "strong-hire"
