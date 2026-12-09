"""LangGraph wiring: the turn really runs through the graph and checkpoints."""

from __future__ import annotations

import pytest

from app.ai.graph import build_checkpointer
from app.ai.interviewer import InterviewEngine
from app.core.config import Settings

SETUP = {
    "competencies": [
        {"name": "API design", "weight": 3},
        {"name": "Databases", "weight": 2},
        {"name": "Debugging", "weight": 2},
        {"name": "Communication", "weight": 1},
    ],
    "first_question": "How would you design a rate limiter?",
}


def _turn(competency="API design", score=4, decision="advance", complete=False):
    return {
        "evaluation": {
            "competency": competency,
            "score": score,
            "strengths": "clear",
            "gaps": "",
        },
        "decision": decision,
        "off_topic": False,
        "why_note": "Because of the answer.",
        "next_question": f"Follow-up on {competency}?",
        "interview_complete": complete,
    }


class FakeClient:
    def __init__(self, responses):
        self.responses = list(responses)

    def json_object(self, **kwargs):
        return self.responses.pop(0)


def test_turn_is_checkpointed_under_the_session_id(settings):
    engine = InterviewEngine(
        client=FakeClient([SETUP, _turn()]),
        settings=settings,
    )
    state = engine.create_session(
        job_title="Backend Engineer",
        job_description="Design APIs.",
        seniority="mid",
    )
    state = engine.submit_answer(state, "A detailed answer.")

    snapshot = engine.graph.get_state(
        {"configurable": {"thread_id": state.session.session_id}}
    )
    assert snapshot.values["history"]
    assert snapshot.values["history"][0]["question"] == SETUP["first_question"]
    assert snapshot.values["current_question"] == "Follow-up on API design?"
    engine.close()


def test_advance_moves_to_an_untouched_competency(settings):
    engine = InterviewEngine(
        client=FakeClient([SETUP, _turn(decision="advance")]),
        settings=settings,
    )
    state = engine.create_session(
        job_title="Backend Engineer",
        job_description="Design APIs.",
        seniority="mid",
    )
    state = engine.submit_answer(state, "Strong answer.")

    assert state.history[0].competency == "API design"
    assert state.current_competency == "Databases"
    engine.close()


def test_graph_exposes_the_four_decision_branches(settings):
    engine = InterviewEngine(client=FakeClient([SETUP]), settings=settings)
    graph = engine.graph.get_graph()
    assert {"advance", "probe", "escalate", "redirect"} <= set(graph.nodes)
    engine.close()


def test_postgres_checkpointer_requires_database_url():
    settings = Settings(
        _env_file=None,
        langgraph_checkpoint_backend="postgres",
        database_url="",
    )
    with pytest.raises(RuntimeError, match="requires DATABASE_URL"):
        build_checkpointer(settings)
