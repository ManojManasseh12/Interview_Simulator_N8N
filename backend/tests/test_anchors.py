"""Tests for competency-specific scoring anchors and seniority fallbacks."""

from __future__ import annotations

from app.ai.anchors import default_anchors, resolve_anchors, with_resolved_anchors
from app.ai.schemas import Competency, ScoringAnchors


def test_default_anchors_are_complete_and_vary_by_seniority():
    junior = default_anchors("API design", "junior")
    mid = default_anchors("API design", "mid")
    senior = default_anchors("API design", "senior")

    for anchors in (junior, mid, senior):
        assert anchors.score_1.strip()
        assert anchors.score_3.strip()
        assert anchors.score_5.strip()
        assert "API design" in anchors.score_1

    assert len({junior.score_1, mid.score_1, senior.score_1}) == 3
    assert len({junior.score_3, mid.score_3, senior.score_3}) == 3
    assert len({junior.score_5, mid.score_5, senior.score_5}) == 3
    assert "scale" in senior.score_5.lower()


def test_default_anchors_are_specific_to_the_competency_name():
    databases = default_anchors("Databases", "mid")
    debugging = default_anchors("Debugging", "mid")

    assert "Databases" in databases.score_3
    assert "Debugging" in debugging.score_3
    assert databases.score_3 != debugging.score_3


def test_resolve_anchors_keeps_generated_values_and_fills_missing_ones():
    competency = Competency(
        name="Databases",
        weight=4,
        anchors={
            "score_1": "No relevant database fundamentals.",
            "score_3": "",
            "score_5": "Explains indexing, replication and failure trade-offs.",
        },
    )

    resolved = resolve_anchors(competency, "senior")

    assert resolved.score_1 == "No relevant database fundamentals."
    assert resolved.score_5 == "Explains indexing, replication and failure trade-offs."
    assert "Databases" in resolved.score_3
    assert resolved.score_3 == default_anchors("Databases", "senior").score_3


def test_complete_generated_anchors_are_not_replaced_by_fallbacks():
    anchors = ScoringAnchors(
        score_1="Role one",
        score_3="Role three",
        score_5="Role five",
    )
    competency = Competency(name="API design", weight=3, anchors=anchors)

    resolved = resolve_anchors(competency, "junior")

    assert resolved == anchors


def test_with_resolved_anchors_returns_a_copy_without_mutating_input():
    competency = Competency(
        name="API design",
        weight=3,
        anchors={"score_1": "No API basics.", "score_3": "", "score_5": ""},
    )

    resolved = with_resolved_anchors(competency, "mid")

    assert resolved.anchors.score_1 == "No API basics."
    assert resolved.anchors.score_3
    assert resolved.anchors.score_5
    assert competency.anchors.score_3 == ""
    assert resolved is not competency


def test_anchor_fields_clean_malformed_input():
    competency = Competency.model_validate(
        {"name": "API design", "weight": 3, "anchors": "not-an-object"}
    )
    assert competency.anchors == ScoringAnchors()

    cleaned = ScoringAnchors(
        score_1=None,
        score_3="  contract   design\nand trade-offs  ",
        score_5=1234,
    )
    assert cleaned.score_1 == ""
    assert cleaned.score_3 == "contract design and trade-offs"
    assert cleaned.score_5 == "1234"
