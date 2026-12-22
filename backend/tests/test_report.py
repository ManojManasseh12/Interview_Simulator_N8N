"""Tests for scoring aggregation and report building."""

from __future__ import annotations

from app.ai.report import (
    aggregate_scores,
    build_report,
    overall_score,
    recommendation_from_score,
    render_report_markdown,
)
from app.ai.schemas import CompetencyScore, InterviewReport, ScoringAnchors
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


def test_weak_interview_keeps_limited_evidence_as_a_neutral_note(state, settings):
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

    assert "None demonstrated" in report.strengths
    assert not any(item.startswith("Limited evidence") for item in report.strengths)
    assert any(
        item.startswith("Limited evidence — turn 4:")
        for item in report.notes
    )
    markdown = render_report_markdown(report)
    assert "**Additional notes**" in markdown
    assert "Limited evidence — turn 4:" in markdown


def test_summary_handles_tied_strongest_and_weakest_scores(state, settings):
    state.history = [
        make_entry(1, "API design", 4, "advance"),
        make_entry(2, "Databases", 4, "advance"),
        make_entry(3, "Debugging", 4, "advance"),
        make_entry(4, "Communication", 4, "advance"),
    ]

    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )

    assert "All assessed areas tied at 4.0/5" in report.summary
    assert "strongest" not in report.summary
    assert "weakest" not in report.summary


def test_summary_pluralises_tied_top_and_bottom_scores(state, settings):
    state.session.competencies[0].weight = 1
    state.session.competencies[1].weight = 1
    state.session.competencies[2].weight = 1
    state.session.competencies[3].weight = 1
    state.history = [
        make_entry(1, "API design", 4, "advance"),
        make_entry(2, "Databases", 4, "advance"),
        make_entry(3, "Debugging", 2, "advance"),
        make_entry(4, "Communication", 2, "advance"),
    ]

    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )

    assert "strongest assessed areas were api design and databases" in report.summary
    assert "weakest assessed areas were debugging and communication" in report.summary


def test_critical_weakness_flag_is_informational_and_does_not_change_recommendation(
    state, settings
):
    state.session.competencies[0].weight = 2
    state.session.competencies[1].weight = 5  # Databases is role-critical
    state.history = [
        make_entry(
            1,
            "API design",
            4,
            "advance",
            answer="We use a token bucket in Redis.",
            evidence="token bucket",
        ),
        make_entry(
            2,
            "Databases",
            2,
            "probe",
            answer="I would use Postgres with indexes.",
            evidence="Postgres with indexes",
        ),
        make_entry(
            3,
            "Debugging",
            4,
            "advance",
            answer="I would check logs and metrics.",
            evidence="logs and metrics",
        ),
        make_entry(
            4,
            "Communication",
            4,
            "advance",
            answer="I would share a clear incident update.",
            evidence="clear incident update",
        ),
    ]

    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )

    assert report.overall_score == 3.0
    assert report.recommendation == "maybe"
    assert len(report.critical_weaknesses) == 1
    warning = report.critical_weaknesses[0]
    assert warning.startswith("Databases — average 2.0/5")
    assert "role-critical weight 5/5" in warning
    assert "recommendation unchanged" in warning
    markdown = render_report_markdown(report)
    assert "**Role-critical competency watchlist (informational)**" in markdown
    assert "Databases — average 2.0/5" in markdown

    # A low score in a non-critical competency does not create a warning.
    state.session.competencies[1].weight = 2
    non_critical = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )
    assert non_critical.critical_weaknesses == []


def test_critical_weakness_requires_an_assessed_turn_and_skips_unassessed(state, settings):
    state.session.competencies[1].weight = 5
    state.history = [
        make_entry(1, "API design", 4, "advance"),
    ]

    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )

    # Databases was never asked; that is a coverage gap, not a proven weakness.
    assert report.critical_weaknesses == []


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


def test_aggregate_scores_attach_anchors_and_confidence(state):
    state.session.competencies[0].anchors = ScoringAnchors(
        score_1="No API contract.",
        score_3="Basic API design.",
        score_5="Strong contracts and trade-offs.",
    )
    state.history = [
        make_entry(
            1,
            "API design",
            4,
            "advance",
            answer="We use a token bucket in Redis.",
            evidence="token bucket",
            rationale="Concrete rate limiter design.",
        ),
        make_entry(
            2,
            "API design",
            2,
            "probe",
            answer="We use a token bucket in Redis.",
            evidence="invented quote",
        ),
        make_entry(3, "Databases", 3, "advance"),
    ]

    scores = {score.competency: score for score in aggregate_scores(state)}
    api = scores["API design"]
    databases = scores["Databases"]

    assert api.average == 3.0
    assert api.anchors.score_1 == "No API contract."
    assert api.anchors.score_5 == "Strong contracts and trade-offs."
    assert api.verified_turns == 1
    # One unmatched turn is enough to limit quote support; the score stays.
    assert api.low_confidence is True
    assert databases.verified_turns == 0
    assert databases.low_confidence is True
    assert "Databases" in databases.anchors.score_1
    assert databases.anchors.score_3
    assert databases.anchors.score_5


def test_report_keeps_low_confidence_scores_and_exposes_evidence_conflict(
    state, settings
):
    state.history = [
        make_entry(
            1,
            "API design",
            4,
            "advance",
            answer="We use a token bucket in Redis.",
            evidence="token bucket",
            rationale="Matches the strong API anchor.",
        ),
        make_entry(
            2,
            "Databases",
            2,
            "probe",
            answer="I would use Postgres with indexes.",
            evidence="invented quote",
            rationale="Weak database evidence.",
        ),
        make_entry(3, "Debugging", 1, "advance", no_answer=True),
    ]
    state.history[2].skipped = True

    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )

    # Low-confidence scores stay in the deterministic average and recommendation.
    assert report.overall_score == 3.2
    assert report.recommendation == "maybe"
    assert report.low_confidence_competencies == ["Databases"]
    assert report.verified_evidence_turns == 1
    assert report.scored_turns == 2
    assert any("Limited quote support" in gap for gap in report.gaps)
    assert "Limited quote support" in report.summary

    evidence = {item.competency: item for item in report.evidence}
    api = evidence["API design"]
    assert api.turn_number == 1
    assert api.quote == "token bucket"
    assert api.rationale == "Matches the strong API anchor."
    assert api.evidence_verified is True
    assert api.low_confidence is False
    databases = evidence["Databases"]
    assert databases.quote == "I would use Postgres with indexes."
    assert databases.evidence_verified is False
    assert databases.low_confidence is True

    markdown = render_report_markdown(report)
    assert "**Quote matching:** 1 of 2 scored turns have a verbatim quote match" in markdown
    assert "limited quote support: Databases" in markdown
    assert "does not prove the score is correct" in markdown
    assert "| API design | 4.0 | 3 | 1 | Quote matched (1/1) |" in markdown
    assert "| Databases | 2.0 | 2 | 1 | No quote match (0/1) |" in markdown
    assert "**Scoring anchors**" in markdown
    assert "API design — 1:" in markdown
    assert "Matches the strong API anchor." in markdown
    assert "no verbatim quote match in answer" in markdown


def test_build_evidence_prefers_a_verified_quote_over_an_unverified_higher_score(
    state, settings
):
    state.history = [
        make_entry(
            1,
            "API design",
            4,
            "advance",
            answer="We use a token bucket in Redis.",
            evidence="token bucket",
            rationale="Verified reasoning.",
        ),
        make_entry(
            2,
            "API design",
            5,
            "advance",
            answer="Something unrelated entirely.",
            evidence="invented quote",
            rationale="Unverified reasoning.",
        ),
    ]

    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )

    item = next(e for e in report.evidence if e.competency == "API design")
    assert item.turn_number == 1
    assert item.score == 4
    assert item.quote == "token bucket"
    assert item.evidence_verified is True
    assert item.low_confidence is False
    # The unmatched second turn still limits quote support for the competency.
    assert report.low_confidence_competencies == ["API design"]
    assert "Partial quote match (1/2)" in render_report_markdown(report)


def test_report_markdown_names_fallback_anchors_for_legacy_sessions(state, settings):
    state.history = [
        make_entry(
            1,
            "API design",
            4,
            "advance",
            answer="We use a token bucket in Redis.",
            evidence="token bucket",
        )
    ]
    report = build_report(
        state,
        client=_FakeClient(error=RuntimeError("no llm")),
        settings=settings,
    )

    markdown = render_report_markdown(report)
    assert "**Scoring anchors**" in markdown
    assert "An incorrect or irrelevant response that does not demonstrate API design." in markdown
