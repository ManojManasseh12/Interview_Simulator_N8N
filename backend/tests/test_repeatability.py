"""Tests for the controlled repeatability harness."""

from __future__ import annotations

from app.core.config import Settings
from evals.repeatability import (
    DEFAULT_ANSWER,
    DEFAULT_SESSION,
    pin_provider,
    run_repeatability,
)


class _TurnClient:
    """Return one scripted evaluation and record the exact prompt it saw."""

    def __init__(self, score: int, prompts: list[str]) -> None:
        self.score = score
        self.prompts = prompts
        self.last_model = "pinned-test-model"

    def json_object(self, **kwargs):
        self.prompts.append(kwargs["system"])
        return {
            "evaluation": {
                "competency": "API design",
                "score": self.score,
                "strengths": "Concrete rate-limiter design.",
                "gaps": "",
                "evidence": "token bucket stored in Redis",
                "rationale": "Explains refill, burst cap and 429 responses.",
            },
            "decision": "advance",
            "why_note": "Strong answer; move to another competency.",
            "next_question": "How would you model payments?",
            "next_competency": "Databases",
        }


def test_repeatability_reports_variation_with_identical_prompt(settings):
    scores = iter([4, 4, 5])
    prompts: list[str] = []

    def client_factory():
        return _TurnClient(next(scores), prompts)

    summary = run_repeatability(
        settings=settings,
        session=DEFAULT_SESSION,
        answer=DEFAULT_ANSWER,
        runs=3,
        client_factory=client_factory,
    )

    assert summary.runs == 3
    assert summary.scores == [4, 4, 5]
    assert summary.score_counts == {4: 2, 5: 1}
    assert summary.unique_scores == [4, 5]
    assert summary.min_score == 4
    assert summary.max_score == 5
    assert summary.score_range == 1
    assert summary.mean_score == 4.33
    assert summary.prompt_constant is True
    assert len(summary.prompt_sha256) == 64
    assert summary.models == ["pinned-test-model"]
    assert len(prompts) == 3
    assert len(set(prompts)) == 1
    assert all(sample.evidence_verified for sample in summary.samples)
    assert all(sample.decision == "advance" for sample in summary.samples)
    assert "scores" in summary.as_dict()


def test_repeatability_rejects_unknown_competency(settings):
    try:
        run_repeatability(
            settings=settings,
            session=DEFAULT_SESSION,
            answer=DEFAULT_ANSWER,
            runs=1,
            competency="Not a competency",
            client_factory=lambda: _TurnClient(4, []),
        )
    except ValueError as exc:
        assert "Unknown competency" in str(exc)
    else:  # pragma: no cover - defensive
        raise AssertionError("expected ValueError")


def test_pin_provider_selects_one_configured_provider_and_model():
    unpinned = Settings(
        _env_file=None,
        groq_api_key="test-key",
        groq_model="original-model",
        llm_provider_order="groq,anthropic",
    )

    pinned = pin_provider(unpinned, "groq", "pinned-model")

    assert pinned.llm_provider_order == "groq"
    assert pinned.groq_model == "pinned-model"
    assert pinned.configured_llm_providers == ("groq",)

    try:
        pin_provider(unpinned, "anthropic")
    except ValueError as exc:
        assert "not configured" in str(exc)
    else:  # pragma: no cover - defensive
        raise AssertionError("expected ValueError")
