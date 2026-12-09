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
    assert report.recommendation in {"hire", "maybe", "no-hire"}
    assert report.strengths
    assert report.gaps
