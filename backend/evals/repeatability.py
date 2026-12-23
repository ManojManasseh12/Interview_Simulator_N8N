#!/usr/bin/env python3
"""Repeatability harness for a single answer evaluation.

Runs the same answer through the production per-turn scoring path multiple
times with provider/model and prompt inputs held constant, then reports the
score distribution. This measures variation; it does not establish scoring
accuracy or fairness. Recommendation rules are deliberately left untouched.

Example (uses the configured provider from ``.env``)::

    python evals/repeatability.py --runs 3

Pin one provider/model explicitly::

    python evals/repeatability.py --runs 5 --provider groq --model openai/gpt-oss-120b
"""

from __future__ import annotations

import argparse
import hashlib
import json
import statistics
import sys
from collections import Counter
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.ai.interviewer import InterviewEngine  # noqa: E402
from app.ai.llm import LLMClient  # noqa: E402
from app.ai.prompts import render_turn_prompt  # noqa: E402
from app.ai.schemas import (  # noqa: E402
    Competency,
    InterviewState,
    SessionSetup,
)
from app.core.config import Settings, get_settings  # noqa: E402

SUPPORTED_PROVIDERS = ("anthropic", "groq", "gemini", "mistral")

DEFAULT_SESSION = SessionSetup(
    session_id="INT-REPEAT",
    job_title="Backend Engineer",
    job_description="Design APIs, model data, and debug production systems.",
    seniority="mid",
    competencies=[
        Competency(name="API design", weight=4),
        Competency(name="Databases", weight=3),
        Competency(name="Debugging", weight=3),
        Competency(name="Communication", weight=2),
    ],
    first_question="How would you design rate limiting for an API?",
)

DEFAULT_ANSWER = (
    "I would use a token bucket stored in Redis with per-tenant limits. "
    "The bucket refills at a fixed rate, bursts are allowed up to a cap, and "
    "rejected requests return 429 with a Retry-After header. Redis atomic "
    "operations keep the counter consistent across API instances."
)


@dataclass(frozen=True)
class RepeatRun:
    run: int
    score: int
    decision: str
    competency: str
    evidence_verified: bool
    model: str


@dataclass(frozen=True)
class RepeatabilitySummary:
    runs: int
    scores: list[int]
    score_counts: dict[int, int]
    unique_scores: list[int]
    min_score: int
    max_score: int
    score_range: int
    mean_score: float
    prompt_sha256: str
    prompt_constant: bool
    provider_order: list[str]
    models: list[str]
    samples: list[RepeatRun]

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def _base_state(session: SessionSetup, competency: str) -> InterviewState:
    return InterviewState(
        session=session.model_copy(deep=True),
        current_question=session.first_question,
        current_competency=competency,
    )


def _prompt_hash(
    state: InterviewState, answer: str, settings: Settings
) -> str:
    """Hash the exact rendered turn prompt that the evaluator will call."""
    current = state.current_competency
    prompt = render_turn_prompt(
        session=state.session,
        current_question=state.current_question,
        current_competency=current,
        turn_number=state.turn_number,
        scores_so_far=state.scores_by_competency(),
        untouched=state.untouched_competencies(),
        probes_on_current=state.probes_on(current),
        history=state.history,
        candidate_answer=answer,
        min_turns=settings.min_turns,
        max_turns=settings.max_turns_for(len(state.session.competencies)),
    )
    return hashlib.sha256(prompt.encode("utf-8")).hexdigest()


def run_repeatability(
    *,
    settings: Settings,
    session: SessionSetup,
    answer: str,
    runs: int = 3,
    competency: str | None = None,
    client_factory: Callable[[], Any] | None = None,
) -> RepeatabilitySummary:
    """Evaluate one answer ``runs`` times with identical prompt inputs."""
    if runs < 1:
        raise ValueError("runs must be at least 1")
    target = competency or session.competencies[0].name
    if not any(c.name == target for c in session.competencies):
        raise ValueError(f"Unknown competency {target!r} for this session")

    base = _base_state(session, target)
    hashes: set[str] = set()
    samples: list[RepeatRun] = []
    for index in range(1, runs + 1):
        state = base.model_copy(deep=True)
        hashes.add(_prompt_hash(state, answer, settings))
        client = client_factory() if client_factory else LLMClient(settings)
        engine = InterviewEngine(client=client, settings=settings)
        try:
            updated = engine.submit_answer(state, answer)
        finally:
            engine.close()
        entry = updated.history[-1]
        samples.append(
            RepeatRun(
                run=index,
                score=entry.score,
                decision=getattr(entry.decision, "value", str(entry.decision)),
                competency=entry.competency,
                evidence_verified=entry.evidence_verified,
                model=updated.model_used or getattr(client, "last_model", ""),
            )
        )

    scores = [sample.score for sample in samples]
    counts = Counter(scores)
    unique = sorted(counts)
    return RepeatabilitySummary(
        runs=runs,
        scores=scores,
        score_counts=dict(sorted(counts.items())),
        unique_scores=unique,
        min_score=min(scores),
        max_score=max(scores),
        score_range=max(scores) - min(scores),
        mean_score=round(statistics.mean(scores), 2),
        prompt_sha256=next(iter(hashes)),
        prompt_constant=len(hashes) == 1,
        provider_order=list(settings.configured_llm_providers),
        models=sorted({sample.model for sample in samples if sample.model}),
        samples=samples,
    )


def pin_provider(
    settings: Settings, provider: str, model: str = ""
) -> Settings:
    """Return a copy of settings pinned to one configured provider/model."""
    name = provider.strip().lower()
    if name not in SUPPORTED_PROVIDERS:
        raise ValueError(
            f"Unsupported provider {provider!r}; choose one of "
            f"{', '.join(SUPPORTED_PROVIDERS)}"
        )
    updates: dict[str, Any] = {"llm_provider_order": name}
    if model.strip():
        field = "anthropic_model" if name == "anthropic" else f"{name}_model"
        updates[field] = model.strip()
    pinned = settings.model_copy(update=updates)
    if name not in pinned.configured_llm_providers:
        raise ValueError(
            f"Provider {name!r} is not configured; set its API key or choose "
            "a configured provider."
        )
    return pinned


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Repeat the same answer evaluation and report score variation"
    )
    parser.add_argument("--runs", type=int, default=3, help="Number of repetitions")
    parser.add_argument("--answer", default=DEFAULT_ANSWER, help="Candidate answer")
    parser.add_argument(
        "--competency",
        default=DEFAULT_SESSION.competencies[0].name,
        help="Competency being assessed",
    )
    parser.add_argument(
        "--provider",
        default="",
        help="Pin one provider (anthropic, groq, gemini, mistral)",
    )
    parser.add_argument("--model", default="", help="Pin a model for the provider")
    args = parser.parse_args(argv)

    settings = get_settings()
    if args.provider:
        try:
            settings = pin_provider(settings, args.provider, args.model)
        except ValueError as exc:
            print(str(exc), file=sys.stderr)
            return 2
    elif not settings.configured_llm_providers:
        print(
            "No LLM provider configured. Set a provider API key or --provider.",
            file=sys.stderr,
        )
        return 2

    try:
        summary = run_repeatability(
            settings=settings,
            session=DEFAULT_SESSION,
            answer=args.answer,
            runs=args.runs,
            competency=args.competency,
        )
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(json.dumps(summary.as_dict(), indent=2))
    return 0


if __name__ == "__main__":  # pragma: no cover - CLI entry point
    raise SystemExit(main())
