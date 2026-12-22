"""Shared helpers for the API test-suite."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from fastapi.testclient import TestClient

from app.ai.interviewer import InterviewEngine
from app.api.main import create_app
from app.core.config import Settings
from app.db.repository import InterviewRepository

COMPETENCIES = ["API design", "Databases", "Debugging", "Communication"]


class ScriptedInterviewClient:
    """Return realistic setup/turn/report payloads without calling a provider.

    Competencies are cycled so every tracked competency is covered, which lets
    the interview reach its minimum turn count and complete.
    """

    def __init__(self) -> None:
        self.turn = 0

    def json_object(
        self,
        *,
        system: str,
        messages: list[dict[str, str]],
        max_tokens: int = 0,
        temperature: float = 0.0,
    ) -> dict[str, Any]:
        if "expert technical recruiter" in system:
            return {
                "competencies": [
                    {
                        "name": name,
                        "weight": 3 if index == 0 else 2,
                        "anchors": {
                            "score_1": f"No relevant {name} evidence or approach.",
                            "score_3": f"Correct basic {name} with limited depth.",
                            "score_5": f"Strong {name} with concrete trade-offs.",
                        },
                    }
                    for index, name in enumerate(COMPETENCIES)
                ],
                "first_question": "How would you design a rate limiter?",
            }
        if "writing a concise, evidence-based interview report" in system:
            return {
                "summary": "The candidate communicated clearly and covered the role.",
                "recommendation": "hire",
                "strengths": ["API design", "Communication"],
                "gaps": ["Deeper database tuning"],
            }

        competency = COMPETENCIES[self.turn % len(COMPETENCIES)]
        self.turn += 1
        return {
            "evaluation": {
                "competency": competency,
                "score": 4,
                "strengths": "Clear, concrete example.",
                "gaps": "Could go deeper on trade-offs.",
                "evidence": _latest_answer(system),
                "rationale": f"Matches the strong {competency} anchor.",
            },
            "decision": "advance",
            "off_topic": False,
            "why_note": f"The last answer showed solid {competency.lower()}.",
            "next_question": f"Can you go deeper on {competency.lower()}?",
            "interview_complete": True,
        }


def _latest_answer(system: str) -> str:
    marker = "CANDIDATE'S LATEST ANSWER:\n\"\"\"\n"
    if marker not in system:
        return ""
    tail = system.split(marker, 1)[1]
    return tail.split("\n\"\"\"", 1)[0].strip()


@dataclass
class ApiHarness:
    client: TestClient
    engine: InterviewEngine
    repository: InterviewRepository
    settings: Settings


def build_harness(**overrides: Any) -> ApiHarness:
    """Create an app with an in-memory repository and a scripted model."""
    defaults: dict[str, Any] = {
        "min_turns": 8,
        "max_turns": 10,
        "max_probes_per_competency": 3,
        "langgraph_checkpoint_backend": "memory",
        "auth_disabled": True,
        "rate_limit_per_minute": 0,
    }
    defaults.update(overrides)
    settings = Settings(_env_file=None, **defaults)
    repository = InterviewRepository(database_url="sqlite://", settings=settings)
    engine = InterviewEngine(client=ScriptedInterviewClient(), settings=settings)
    app = create_app(settings=settings, engine=engine, repository=repository)
    return ApiHarness(
        client=TestClient(app),
        engine=engine,
        repository=repository,
        settings=settings,
    )


def auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}
