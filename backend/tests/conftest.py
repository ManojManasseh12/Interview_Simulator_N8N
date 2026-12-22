"""Shared pytest fixtures and path setup."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.ai.schemas import (  # noqa: E402
    Competency,
    InterviewState,
    SessionSetup,
    TurnLogEntry,
)
from app.core.config import Settings  # noqa: E402


@pytest.fixture
def api_factory():
    """Build isolated apps; every resource is released at teardown."""
    from tests.api_helpers import ApiHarness, build_harness

    created: list[ApiHarness] = []

    def _make(**overrides) -> ApiHarness:
        harness = build_harness(**overrides)
        harness.client.__enter__()
        created.append(harness)
        return harness

    yield _make

    for harness in created:
        harness.client.__exit__(None, None, None)
        harness.engine.close()
        harness.repository.close()



@pytest.fixture
def settings() -> Settings:
    return Settings(
        min_turns=8,
        max_turns=10,
        max_probes_per_competency=3,
        langgraph_checkpoint_backend="memory",
        auth_disabled=True,
    )


@pytest.fixture
def session() -> SessionSetup:
    return SessionSetup(
        session_id="INT-TEST01",
        job_title="Backend Engineer",
        job_description="A test job description.",
        seniority="mid",
        competencies=[
            Competency(name="API design", weight=3),
            Competency(name="Databases", weight=2),
            Competency(name="Debugging", weight=2),
            Competency(name="Communication", weight=1),
        ],
        first_question="How would you design a rate limiter?",
    )


@pytest.fixture
def state(session: SessionSetup) -> InterviewState:
    return InterviewState(session=session, current_question=session.first_question)


def make_entry(
    turn_number: int,
    competency: str,
    score: int,
    decision: str = "probe",
    no_answer: bool = False,
    *,
    answer: str | None = None,
    evidence: str = "",
    rationale: str = "",
    evidence_verified: bool = False,
    low_confidence: bool = False,
) -> TurnLogEntry:
    return TurnLogEntry(
        turn_number=turn_number,
        competency=competency,
        question=f"Question {turn_number}?",
        answer=answer if answer is not None else f"Answer {turn_number}.",
        score=score,
        decision=decision,
        no_answer=no_answer,
        why_note="Because of the last answer.",
        evidence=evidence,
        rationale=rationale,
        evidence_verified=evidence_verified,
        low_confidence=low_confidence,
    )
