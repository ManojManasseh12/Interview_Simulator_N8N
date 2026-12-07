#!/usr/bin/env python3
"""Run an adaptive interview in the terminal — the fastest way to test prompts.

Examples
--------
Interactive:
    python scripts/run_cli.py --job-title "Backend Engineer" \
        --jd-file examples/jd_backend.txt --seniority mid

Scripted (no typing, good for demos and smoke tests):
    python scripts/run_cli.py --job-title "Backend Engineer" \
        --jd-file examples/jd_backend.txt --scripted examples/answers_weak.json
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

# Allow `python scripts/run_cli.py` from the repo root.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.ai.interviewer import InterviewEngine, InterviewError  # noqa: E402
from app.ai.schemas import InterviewState  # noqa: E402
from app.core.config import get_settings  # noqa: E402


def _load_answers(path: str | None) -> list[str]:
    if not path:
        return []
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(payload, dict):
        payload = payload.get("answers", [])
    if not isinstance(payload, list):
        raise SystemExit("--scripted file must contain a list or {'answers': [...]}")
    return [str(a) for a in payload]


def _print_report(state: InterviewState) -> None:
    print("\n" + "=" * 64)
    print("INTERVIEW COMPLETE — competency summary")
    print("=" * 64)
    scores = state.scores_by_competency()
    for competency in state.session.competencies:
        values = scores.get(competency.name, [])
        if values:
            avg = sum(values) / len(values)
            print(f"  {competency.name:<28} avg {avg:.1f}  ({len(values)} turn(s))")
        else:
            print(f"  {competency.name:<28} not covered")
    print(f"\n  Total turns: {state.answers_given}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Adaptive Interview Simulator (CLI)")
    parser.add_argument("--job-title", required=True)
    parser.add_argument("--jd", default="", help="Job description text")
    parser.add_argument("--jd-file", default="", help="Path to a job description file")
    parser.add_argument("--seniority", default="mid", choices=["junior", "mid", "senior"])
    parser.add_argument("--scripted", default="", help="JSON file with pre-written answers")
    parser.add_argument("--max-turns", type=int, default=0, help="Override MAX_TURNS")
    args = parser.parse_args()

    job_description = args.jd
    if args.jd_file:
        job_description = Path(args.jd_file).read_text(encoding="utf-8")
    if not job_description.strip():
        raise SystemExit("Provide --jd or --jd-file")

    settings = get_settings()
    if args.max_turns:
        settings.max_turns = args.max_turns
        settings.min_turns = min(settings.min_turns, settings.max_turns)

    engine = InterviewEngine(settings=settings)
    try:
        state = engine.create_session(
            job_title=args.job_title,
            job_description=job_description,
            seniority=args.seniority,
        )
    except InterviewError as exc:
        print(f"Setup failed: {exc}", file=sys.stderr)
        return 1

    scripted = _load_answers(args.scripted)
    print(f"\nSession {state.session.session_id} — {state.session.job_title} "
          f"({state.session.seniority.value})")
    print(f"Competencies: {', '.join(c.name for c in state.session.competencies)}")
    print(f"\nInterviewer: {state.current_question}\n")

    scripted_index = 0
    try:
        while not state.completed:
            if scripted_index < len(scripted):
                answer = scripted[scripted_index]
                scripted_index += 1
                print(f"You (scripted): {answer}")
            else:
                try:
                    answer = input("You: ")
                except EOFError:
                    print("\n(input closed — ending interview)")
                    break
                if answer.strip().lower() in {"quit", "exit"}:
                    break

            state = engine.submit_answer(state, answer)
            entry = state.history[-1]
            print(
                f"  ↳ score {entry.score}/5 · {entry.competency} · "
                f"decision={entry.decision}"
            )
            print(f"  ↳ why this follow-up: {entry.why_note}")
            if not state.completed:
                print(f"\nInterviewer: {state.current_question}\n")
    except InterviewError as exc:
        print(f"\nInterview error: {exc}", file=sys.stderr)
        return 1

    if state.answers_given:
        _print_report(state)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
