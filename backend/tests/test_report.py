"""Tests for scoring aggregation and report building."""

from __future__ import annotations

from app.ai.report import (
    aggregate_scores,
    build_report,
    overall_score,
    recommendation_from_score,
    render_report_markdown,
)
from app.ai.schemas import CompetencyScore, InterviewReport
from tests.conftest import make_entry


def test_aggregate_scores_averages_per_competency(state):
    state.history = [
        make_entry(1, "API design", 2, "probe"),
        make_entry(2, "API design", 4, "advance"),
        make_entry(3, "Databases", 3, "advance"),
    ]
    scores = {s.competency: s for s in aggregate_scores(state)}
    assert scores["API design"].average == 3.0
    assert scores["API design"].turns == 2
    assert scores["Databases"].average == 3.0
    assert "Debugging" not in scores  # never asked


def test_non_evidence_turns_do_not_change_competency_averages(state):
    state.history = [
        make_entry(1, "API design", 1, "advance", no_answer=True),
        make_entry(2, "API design", 5, "advance"),
        make_entry(3, "Databases", 1, "advance", no_answer=True),
        make_entry(4, "Databases", 1, "advance"),
    ]
    state.history[2].skipped = True

    scores = {score.competency: score for score in aggregate_scores(state)}

    assert scores["API design"].average == 5.0
    assert scores["API design"].turns == 1
    assert scores["Databases"].average == 1.0
    assert scores["Databases"].turns == 1


def test_coverage_counts_only_competencies_with_evidence(state, settings):
    state.session.competencies[0].weight = 1
    state.session.competencies[1].weight = 1
    state.session.competencies[2].weight = 1
    state.session.competencies[3].weight = 5
    state.history = [
        make_entry(1, "API design", 5, "advance"),
        make_entry(2, "Databases", 1, "advance", no_answer=True),
        make_entry(3, "Debugging", 1, "advance", no_answer=True),
    ]
    state.history[2].skipped = True

    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no summary provider")),
        settings=settings,
    )

    assert report.assessed_count == 1
    assert report.recommendation == "inconclusive"
    assert report.skipped_competencies == ["Debugging"]
    assert report.no_usable_answer_competencies == ["Databases"]
    assert report.not_assessed == ["Communication"]


def test_junk_only_interview_builds_inconclusive_no_score_report(state, settings):
    state.session.status = "ended_early"
    state.history = [
        make_entry(1, "API design", 1, "advance", no_answer=True),
        make_entry(2, "API design", 1, "advance", no_answer=True),
        make_entry(3, "API design", 1, "advance", no_answer=True),
    ]

    report = build_report(state, settings=settings)

    assert report.recommendation == "inconclusive"
    assert report.overall_score is None
    assert report.summary == "No assessable answers were given."
    assert report.assessed_count == 0
    assert report.no_usable_answer_competencies == ["API design"]
    assert set(report.not_assessed) == {
        "Databases",
        "Debugging",
        "Communication",
    }


def test_skip_only_interview_builds_inconclusive_no_score_report(state, settings):
    state.history = [
        make_entry(index, ("API design", "Databases", "Debugging", "Communication")[
            (index - 1) % 4
        ], 1, "advance", no_answer=True)
        for index in range(1, 9)
    ]
    for entry in state.history:
        entry.skipped = True

    report = build_report(state, settings=settings)

    assert report.recommendation == "inconclusive"
    assert report.overall_score is None
    assert report.summary == "No assessable answers were given."
    assert report.assessed_count == 0
    assert report.model == ""
    assert set(report.skipped_competencies) == {
        "API design",
        "Databases",
        "Debugging",
        "Communication",
    }
    assert report.not_assessed == []
    markdown = render_report_markdown(report)
    assert "— (insufficient evidence)" in markdown
    assert "0 of 4 competencies assessed" in markdown
    assert "| API design | Skipped |" in markdown


def test_overall_score_is_weighted():
    scores = [
        CompetencyScore(competency="A", average=4.0, turns=2, weight=3),
        CompetencyScore(competency="B", average=2.0, turns=1, weight=1),
    ]
    assert overall_score(scores) == 3.5


def test_recommendation_thresholds():
    assert recommendation_from_score(4.5) == "hire"
    assert recommendation_from_score(3.2) == "maybe"
    assert recommendation_from_score(2.1) == "no-hire"


class _FakeClient:
    def __init__(self, payload=None, error=None):
        self.payload = payload
        self.error = error

    def json_object(self, **kwargs):
        if self.error:
            raise self.error
        return self.payload


def test_build_report_uses_claude_summary(state, settings):
    state.history = [
        make_entry(1, "API design", 4, "escalate"),
        make_entry(2, "Databases", 3, "escalate"),
        make_entry(3, "Debugging", 3, "advance"),
        make_entry(4, "Communication", 4, "advance"),
    ]
    fake = _FakeClient(
        {
            "summary": "Solid engineer.",
            "recommendation": "hire",
            "strengths": ["API design (turn 1): clear reasoning"],
            "gaps": ["Databases (turn 2): shallow depth"],
        }
    )
    report = build_report(state, client=fake, settings=settings)
    assert report.summary == "Solid engineer."
    assert report.recommendation == "maybe"
    assert report.overall_score > 0
    assert report.strengths == ["API design (turn 1): clear reasoning"]


def test_build_report_falls_back_when_claude_fails(state, settings):
    state.history = [make_entry(1, "API design", 2, "probe")]
    report = build_report(state, client=_FakeClient(error=RuntimeError("boom")), settings=settings)
    assert report.summary
    assert report.recommendation in {"strong-hire", "hire", "maybe", "no-hire", "inconclusive"}
    assert report.strengths
    assert report.gaps


def test_thin_weighted_coverage_is_inconclusive_and_names_missing_competencies(
    state, settings
):
    # Debugging and Communication together carry less than 60% of the total weight.
    state.history = [
        make_entry(1, "Debugging", 2, "probe"),
        make_entry(2, "Communication", 1, "advance"),
    ]
    report = build_report(state, client=_FakeClient(error=RuntimeError("no llm")), settings=settings)
    assert report.recommendation == "inconclusive"
    assert report.assessed_count == 2
    assert report.competency_count == 4
    assert set(report.not_assessed) == {"API design", "Databases"}
    assert "2 of 4" in report.summary


def test_early_end_is_inconclusive_and_does_not_invent_strengths(state, settings):
    state.session.status = "ended_early"
    state.history = [
        make_entry(1, "API design", 1, "probe"),
        make_entry(2, "API design", 1, "advance"),
        make_entry(3, "API design", 1, "advance"),
    ]
    for entry in state.history:
        entry.no_answer = True
    report = build_report(state, client=_FakeClient(error=RuntimeError("no llm")), settings=settings)
    assert report.recommendation == "inconclusive"
    assert report.ended_early is True
    assert report.overall_score is None
    assert report.strengths == []


def test_weighted_coverage_controls_inconclusive_recommendation(state, settings):
    state.session.competencies[0].weight = 1
    state.session.competencies[1].weight = 1
    state.session.competencies[2].weight = 1
    state.session.competencies[3].weight = 5
    state.history = [
        make_entry(1, "API design", 5, "advance"),
        make_entry(2, "Databases", 5, "advance"),
        make_entry(3, "Debugging", 5, "advance"),
    ]

    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )

    assert report.assessed_count == 3
    assert report.competency_count == 4
    assert report.recommendation == "inconclusive"
    assert "Not assessed: Communication." in " ".join(report.gaps)


def test_llm_recommendation_cannot_override_deterministic_hire(state, settings):
    state.history = [
        make_entry(1, "API design", 5, "advance"),
        make_entry(2, "Databases", 5, "advance"),
        make_entry(3, "Debugging", 5, "advance"),
        make_entry(4, "Communication", 5, "advance"),
    ]
    fake = _FakeClient(
        {
            "summary": "Strong evidence.",
            "recommendation": "not-a-recommendation",
            "strengths": ["Strong evidence (turn 1): clear reasoning"],
            "gaps": ["No gaps (turn 2)."],
        }
    )

    report = build_report(state, client=fake, settings=settings)

    assert report.recommendation == "hire"
    assert "3 of 4" in " ".join(report.gaps) or report.assessed_count == 4


def test_uncited_model_claims_are_replaced_with_cited_bullets(state, settings):
    state.history = [
        make_entry(1, "API design", 4, "escalate"),
        make_entry(2, "Databases", 3, "escalate"),
        make_entry(3, "Debugging", 3, "advance"),
        make_entry(4, "Communication", 4, "advance"),
    ]
    fake = _FakeClient(
        {
            "summary": "A candidate.",
            "recommendation": "hire",
            "strengths": ["responded promptly", "maintained engagement"],
            "gaps": ["needs more depth"],
        }
    )
    report = build_report(state, client=fake, settings=settings)
    # The model invented engagement/timing, which the transcript cannot show.
    assert all("turn" in item for item in report.strengths)
    assert "needs more depth" not in report.gaps
    assert report.gaps


def test_evidence_quotes_skip_non_answers_and_pick_the_best_turn(state, settings):
    state.history = [
        make_entry(1, "API design", 2, "probe"),
        make_entry(2, "API design", 4, "advance"),
        make_entry(3, "Databases", 3, "advance"),
        make_entry(4, "Debugging", 5, "advance"),
        make_entry(5, "Communication", 4, "advance"),
    ]
    state.history[0].answer = "d"
    state.history[0].no_answer = True
    state.history[1].answer = "I would use a token bucket in Redis with per-tenant limits."

    report = build_report(state, client=_FakeClient(error=RuntimeError("no llm")), settings=settings)
    evidence = {item.competency: item for item in report.evidence}
    assert evidence["API design"].turn_number == 2
    assert "token bucket" in evidence["API design"].quote
    assert state.history[0].answer not in [item.quote for item in report.evidence]


def test_weak_interview_keeps_turn_level_strength_as_limited_evidence(state, settings):
    state.history = [
        make_entry(1, "API design", 2, "advance"),
        make_entry(4, "Databases", 1, "advance"),
    ]
    state.history[1].strengths = "Named the trade-off between latency and cost."

    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )

    assert any(
        item.startswith("Limited evidence — turn 4:")
        for item in report.strengths
    )
    assert "None demonstrated" not in report.strengths


def test_gap_citations_use_singular_and_plural_turns(state, settings):
    state.history = [
        make_entry(1, "API design", 2, "advance"),
        make_entry(2, "API design", 2, "advance"),
        make_entry(4, "Databases", 1, "advance"),
    ]
    for entry in state.history:
        entry.why_note = ""
        entry.gaps = ""

    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )

    api_gap = next(item for item in report.gaps if item.startswith("API design"))
    database_gap = next(
        item for item in report.gaps if item.startswith("Databases")
    )
    assert "turns 1, 2" in api_gap
    assert "turn 4" in database_gap


def test_report_scores_round_to_one_decimal_in_exported_text():
    report = InterviewReport(
        session_id="INT-ROUNDING",
        job_title="Backend Engineer",
        seniority="mid",
        total_turns=2,
        competencies=[
            CompetencyScore(
                competency="API design", average=4.26, turns=1, weight=1
            )
        ],
        overall_score=3.666,
        summary="Rounded once.",
        recommendation="maybe",
    )

    markdown = render_report_markdown(report)

    assert "3.7/5" in markdown
    assert "| API design | 4.3 |" in markdown
    assert "3.67" not in markdown


def test_report_names_the_model_that_answered(state, settings):
    state.history = [make_entry(1, "API design", 4, "advance")]
    state.model_used = "claude-sonnet-5-5"

    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )

    assert report.model == "claude-sonnet-5-5"
