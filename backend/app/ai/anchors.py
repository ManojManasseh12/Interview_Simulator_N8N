"""Competency-specific scoring anchors and safe seniority-aware fallbacks.

The setup model generates anchors for each competency from the job description
and seniority. Summaries/rubrics loaded from older sessions may predate those
fields, so this module supplies deterministic fallback anchors rather than
leaving a competency with a blank rubric.
"""

from __future__ import annotations

from app.ai.schemas import Competency, ScoringAnchors, Seniority


def _seniority_value(seniority: Seniority | str) -> str:
    raw = getattr(seniority, "value", str(seniority))
    return raw.strip().lower()


def default_anchors(
    competency: str, seniority: Seniority | str = Seniority.mid
) -> ScoringAnchors:
    """Deterministic 1/3/5 anchors tied to the competency and seniority."""
    name = competency.strip() or "this competency"
    level = _seniority_value(seniority)
    if level == "junior":
        return ScoringAnchors(
            score_1=f"No relevant example or a fundamentally incorrect explanation of {name}.",
            score_3=(
                f"A correct basic explanation of {name} with one relevant example, "
                "but limited depth or reasoning."
            ),
            score_5=(
                f"A clear, correct {name} explanation with a concrete example, "
                "sound reasoning, and awareness of basic trade-offs."
            ),
        )
    if level == "senior":
        return ScoringAnchors(
            score_1=f"No relevant evidence of {name}, or a materially incorrect approach.",
            score_3=(
                f"A correct {name} answer with practical reasoning, but limited depth "
                "on scale, failure modes, trade-offs, or leadership judgement."
            ),
            score_5=(
                f"A comprehensive {name} answer covering scale, failure modes, "
                "trade-offs, concrete examples, and sound judgement."
            ),
        )
    return ScoringAnchors(
        score_1=f"An incorrect or irrelevant response that does not demonstrate {name}.",
        score_3=(
            f"A correct {name} approach with some reasoning, but missing key "
            "trade-offs, edge cases, or depth."
        ),
        score_5=(
            f"A strong, precise {name} answer with concrete examples, clear reasoning, "
            "and well-explained trade-offs."
        ),
    )


def resolve_anchors(
    competency: Competency, seniority: Seniority | str = Seniority.mid
) -> ScoringAnchors:
    """Return complete anchors, filling only missing entries with fallbacks."""
    fallback = default_anchors(competency.name, seniority)
    anchors = competency.anchors
    return ScoringAnchors(
        score_1=anchors.score_1.strip() or fallback.score_1,
        score_3=anchors.score_3.strip() or fallback.score_3,
        score_5=anchors.score_5.strip() or fallback.score_5,
    )


def with_resolved_anchors(
    competency: Competency, seniority: Seniority | str = Seniority.mid
) -> Competency:
    """Copy a competency with a complete anchor set."""
    return competency.model_copy(
        update={"anchors": resolve_anchors(competency, seniority)}
    )
