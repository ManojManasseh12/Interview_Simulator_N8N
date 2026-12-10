"""Tests for scoring aggregation and report building."""

from __future__ import annotations

from app.ai.report import (
    aggregate_scores,
    build_report,
    overall_score,
    recommendation_from_score,
)
from app.ai.schemas import CompetencyScore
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
            "strengths": ["API design"],
            "gaps": ["Depth on databases"],
        }
    )
    report = build_report(state, client=fake, settings=settings)
    assert report.summary == "Solid engineer."
    assert report.recommendation == "hire"
    assert report.overall_score > 0
    assert report.strengths == ["API design"]


def test_build_report_falls_back_when_claude_fails(state, settings):
    state.history = [make_entry(1, "API design", 2, "probe")]
    report = build_report(state, client=_FakeClient(error=RuntimeError("boom")), settings=settings)
    assert report.summary
    assert report.recommendation in {"strong-hire", "hire", "maybe", "no-hire", "inconclusive"}
    assert report.strengths
    assert report.gaps


def test_thin_coverage_is_inconclusive_and_names_missing_competencies(state, settings):
    # Two of four competencies is below the 60% coverage threshold.
    state.history = [
        make_entry(1, "API design", 2, "probe"),
        make_entry(2, "Databases", 1, "advance"),
    ]
    report = build_report(state, client=_FakeClient(error=RuntimeError("no llm")), settings=settings)
    assert report.recommendation == "inconclusive"
    assert report.assessed_count == 2
    assert report.competency_count == 4
    assert set(report.not_assessed) == {"Debugging", "Communication"}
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
    assert report.strengths == ["None demonstrated — no answer scored above 2."]
