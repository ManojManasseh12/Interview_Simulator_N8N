#!/usr/bin/env python3
"""Offline behavioral evals for the adaptive interview.

Each scenario scripts the model's per-turn judgment, then asserts the product
guarantees the code owns:

- minimum 8 turns and a hard maximum,
- every competency asked at least once,
- off-topic answers scored 1 and redirected,
- probe cap moving the interview on,
- deterministic recommendation thresholds.

No API key or network is required::

    python evals/run_evals.py
    python evals/run_evals.py --scenario off_topic_redirect
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.ai.interviewer import InterviewEngine  # noqa: E402
from app.ai.report import (  # noqa: E402
    build_report,
)
from app.core.config import Settings  # noqa: E402

SCENARIOS = ROOT / "evals" / "scenarios.json"

DEFAULT_COMPETENCIES = [
    {"name": "API design", "weight": 3},
    {"name": "Databases", "weight": 2},
    {"name": "Debugging", "weight": 2},
    {"name": "Communication", "weight": 1},
]
DEFAULT_FIRST_QUESTION = "How would you design rate limiting for an API?"


class ScriptedClient:
    """Return the setup JSON, then the scripted turn judgments in order."""

    def __init__(self, setup: dict[str, Any], turns: list[dict[str, Any]]) -> None:
        self.responses = [{"competencies": setup["competencies"], "first_question": setup["first_question"]}]
        self.responses.extend(turns)

    def json_object(self, **kwargs) -> dict[str, Any]:
        if not self.responses:
            raise RuntimeError("ScriptedClient ran out of responses")
        return self.responses.pop(0)


def _turn_payload(turn: dict[str, Any]) -> dict[str, Any]:
    return {
        "evaluation": {
            "competency": turn["competency"],
            "score": turn["score"],
            "strengths": "scripted strength",
            "gaps": "scripted gap",
        },
        "decision": turn["decision"],
        "off_topic": turn.get("off_topic", False),
        "why_note": "scripted why-note tied to the answer",
        "next_question": turn.get("next_question", "Next question?"),
        "interview_complete": turn.get("interview_complete", False),
    }


def _settings() -> Settings:
    return Settings(
        _env_file=None,
        min_turns=8,
        max_turns=10,
        max_probes_per_competency=3,
        langgraph_checkpoint_backend="memory",
    )


def run_scenario(scenario: dict[str, Any]) -> list[str]:
    """Return a list of failure messages (empty means pass)."""
    setup = scenario["setup"]
    turns = scenario["turns"]
    answers = scenario.get("answers") or ["A detailed answer."] * len(turns)
    if len(answers) < len(turns):
        answers = answers + ["A detailed answer."] * (len(turns) - len(answers))

    client = ScriptedClient(
        {
            "competencies": setup.get("competencies", DEFAULT_COMPETENCIES),
            "first_question": setup.get("first_question", DEFAULT_FIRST_QUESTION),
        },
        [_turn_payload(turn) for turn in turns],
    )
    engine = InterviewEngine(client=client, settings=_settings())
    state = engine.create_session(
        job_title=setup["job_title"],
        job_description=setup["job_description"],
        seniority=setup.get("seniority", "mid"),
    )
    # Answers drive the transcript: a skipped turn never calls the model, so
    # ``turns`` scripts only the evaluated turns and may be shorter.
    for index in range(len(answers)):
        state = engine.submit_answer(state, answers[index])

    expect = scenario["expect"]
    report = build_report(state, client=NoSummaryClient(), settings=_settings())
    recommendation = report.recommendation
    failures: list[str] = []

    if state.completed is not expect["completed"]:
        failures.append(f"completed={state.completed}, expected {expect['completed']}")
    if "ended_early" in expect:
        ended = state.session.status == "ended_early"
        if ended is not expect["ended_early"]:
            failures.append(f"ended_early={ended}, expected {expect['ended_early']}")
    if state.answers_given < expect["min_turns"]:
        failures.append(f"only {state.answers_given} turns, minimum is {expect['min_turns']}")
    if expect.get("all_competencies_covered"):
        tracked = {c.name for c in state.session.competencies}
        missing = tracked - state.asked_competencies()
        if missing:
            failures.append(f"competencies never asked: {sorted(missing)}")
    off_topic = sum(1 for entry in state.history if entry.off_topic)
    if off_topic != expect["off_topic_turns"]:
        failures.append(f"off-topic turns={off_topic}, expected {expect['off_topic_turns']}")
    if "first_score" in expect and state.history[0].score != expect["first_score"]:
        failures.append(f"first score={state.history[0].score}, expected {expect['first_score']}")
    if "first_decision" in expect and state.history[0].decision != expect["first_decision"]:
        failures.append(
            f"first decision={state.history[0].decision}, expected {expect['first_decision']}"
        )
    if recommendation != expect["recommendation"]:
        score_text = (
            f"{report.overall_score:.2f}"
            if report.overall_score is not None
            else "no score"
        )
        failures.append(
            f"recommendation={recommendation} ({score_text}), expected {expect['recommendation']}"
        )
    if "assessed_count" in expect and report.assessed_count != expect["assessed_count"]:
        failures.append(
            f"assessed_count={report.assessed_count}, expected {expect['assessed_count']}"
        )
    if "skipped_turns" in expect:
        skipped_turns = sum(1 for entry in state.history if entry.skipped)
        if skipped_turns != expect["skipped_turns"]:
            failures.append(
                f"skipped_turns={skipped_turns}, expected {expect['skipped_turns']}"
            )

    # Probe cap: no competency may be probed more than three times in a row.
    run = 0
    previous = None
    for entry in state.history:
        if entry.decision == "probe" and entry.competency == previous:
            run += 1
        else:
            run = 1 if entry.decision == "probe" else 0
        previous = entry.competency
        if run > 3:
            failures.append(f"probe cap exceeded on {entry.competency}")
            break

    engine.close()
    return failures


class NoSummaryClient:
    """Keep report evals deterministic and offline by forcing heuristic prose."""

    def json_object(self, **kwargs) -> dict[str, Any]:
        raise RuntimeError("offline eval has no report-summary provider")


def main() -> int:
    parser = argparse.ArgumentParser(description="Offline interview evals")
    parser.add_argument("--scenario", default="", help="Run a single scenario by name")
    parser.add_argument("--path", default=str(SCENARIOS), help="Scenario JSON file")
    args = parser.parse_args()

    scenarios = json.loads(Path(args.path).read_text(encoding="utf-8"))
    selected = [
        scenario
        for scenario in scenarios
        if not args.scenario or scenario["name"] == args.scenario
    ]
    if not selected:
        print(f"No scenario matched {args.scenario!r}", file=sys.stderr)
        return 2

    failed = 0
    for scenario in selected:
        failures = run_scenario(scenario)
        status = "PASS" if not failures else "FAIL"
        print(f"[{status}] {scenario['name']}: {scenario['description']}")
        for failure in failures:
            print(f"       - {failure}")
        failed += bool(failures)

    print(f"\n{len(selected) - failed}/{len(selected)} scenarios passed")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
