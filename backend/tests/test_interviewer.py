"""End-to-end tests for the adaptive loop using a fake Claude client."""

from __future__ import annotations

from app.ai.interviewer import InterviewEngine

SETUP = {
    "competencies": [
        {"name": "API design", "weight": 3},
        {"name": "Databases", "weight": 2},
        {"name": "Debugging", "weight": 2},
        {"name": "Communication", "weight": 1},
    ],
    "first_question": "How would you design a rate limiter?",
}


class FakeClient:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def json_object(self, **kwargs):
        self.calls.append(kwargs)
        return self.responses.pop(0)


def _turn(
    competency,
    score,
    decision,
    complete=False,
    off_topic=False,
    evidence="",
    rationale="",
):
    return {
        "evaluation": {
            "competency": competency,
            "score": score,
            "strengths": "clear",
            "gaps": "",
            "evidence": evidence,
            "rationale": rationale,
        },
        "decision": decision,
        "off_topic": off_topic,
        "why_note": "Because of the answer.",
        "next_question": f"Follow-up on {competency}?",
        "interview_complete": complete,
    }


def test_full_interview_reaches_minimum_turns_and_completes(settings):
    responses = [
        SETUP,
        _turn("API design", 3, "advance"),
        _turn("Databases", 4, "advance"),
        _turn("Debugging", 4, "advance"),
        _turn("Communication", 3, "escalate"),
        _turn("Communication", 4, "escalate"),
        _turn("API design", 4, "escalate"),
        _turn("Databases", 4, "escalate"),
        _turn("Debugging", 4, "escalate", complete=True),
    ]
    engine = InterviewEngine(client=FakeClient(responses), settings=settings)

    state = engine.create_session(
        job_title="Backend Engineer",
        job_description="Design APIs.",
        seniority="mid",
    )
    assert state.current_question == SETUP["first_question"]
    assert len(state.session.competencies) == 4

    for _ in range(8):
        state = engine.submit_answer(state, "A detailed answer.")

    assert state.answers_given == 8
    assert state.completed is True
    assert state.history[-1].turn_number == 8


def test_off_topic_answer_is_redirected_and_scored_one(settings):
    responses = [
        SETUP,
        _turn("API design", 4, "advance", off_topic=True),
    ]
    engine = InterviewEngine(client=FakeClient(responses), settings=settings)
    state = engine.create_session(
        job_title="Backend Engineer", job_description="Design APIs.", seniority="mid"
    )
    state = engine.submit_answer(state, "I like pizza.")

    entry = state.history[0]
    assert entry.off_topic is True
    assert entry.decision == "redirect"
    assert entry.score == 1


def test_sparse_setup_is_padded_to_four_competencies(settings):
    sparse = {
        "competencies": [{"name": "API design", "weight": 3}],
        "first_question": "Tell me about your work.",
    }
    engine = InterviewEngine(client=FakeClient([sparse]), settings=settings)
    state = engine.create_session(
        job_title="Backend Engineer", job_description="Design APIs.", seniority="mid"
    )
    assert len(state.session.competencies) >= 4
    for competency in state.session.competencies:
        assert competency.anchors.score_1.strip()
        assert competency.anchors.score_3.strip()
        assert competency.anchors.score_5.strip()


def test_generated_anchors_are_kept_and_missing_ones_use_seniority_fallback(
    settings,
):
    setup = {
        "competencies": [
            {
                "name": "API design",
                "weight": 4,
                "anchors": {
                    "score_1": "No API contract.",
                    "score_3": "",
                    "score_5": "Designs contracts, failure modes and trade-offs.",
                },
            },
            {"name": "Databases", "weight": 2},
            {"name": "Debugging", "weight": 2},
            {"name": "Communication", "weight": 1},
        ],
        "first_question": "How would you design a rate limiter?",
    }
    engine = InterviewEngine(client=FakeClient([setup]), settings=settings)
    state = engine.create_session(
        job_title="Senior Backend Engineer",
        job_description="Design APIs and scale databases.",
        seniority="senior",
    )
    api = state.session.competencies[0]
    databases = state.session.competencies[1]

    assert api.anchors.score_1 == "No API contract."
    assert api.anchors.score_5 == (
        "Designs contracts, failure modes and trade-offs."
    )
    assert "API design" in api.anchors.score_3
    assert "scale" in api.anchors.score_3.lower()
    assert databases.anchors.score_1
    assert databases.anchors.score_3
    assert databases.anchors.score_5


def test_verbatim_evidence_is_recorded_as_verified(settings):
    responses = [
        SETUP,
        _turn(
            "API design",
            4,
            "advance",
            evidence="token bucket",
            rationale="Describes a concrete rate-limiting approach.",
        ),
    ]
    engine = InterviewEngine(client=FakeClient(responses), settings=settings)
    state = engine.create_session(
        job_title="Backend Engineer", job_description="Design APIs.", seniority="mid"
    )
    state = engine.submit_answer(
        state, "I would use a token bucket in Redis with per-tenant limits."
    )

    entry = state.history[0]
    assert entry.evidence == "token bucket"
    assert entry.rationale == "Describes a concrete rate-limiting approach."
    assert entry.evidence_verified is True
    assert entry.low_confidence is False


def test_missing_or_invented_evidence_marks_turn_low_confidence(settings):
    for evidence in ("", "sliding window counter"):
        responses = [
            SETUP,
            _turn(
                "API design",
                4,
                "advance",
                evidence=evidence,
                rationale="Claims a rate-limiting approach.",
            ),
        ]
        engine = InterviewEngine(client=FakeClient(responses), settings=settings)
        state = engine.create_session(
            job_title="Backend Engineer",
            job_description="Design APIs.",
            seniority="mid",
        )
        state = engine.submit_answer(state, "I would use a token bucket in Redis.")

        entry = state.history[0]
        assert entry.evidence == evidence
        assert entry.rationale == "Claims a rate-limiting approach."
        assert entry.evidence_verified is False
        assert entry.low_confidence is True
        engine.close()
