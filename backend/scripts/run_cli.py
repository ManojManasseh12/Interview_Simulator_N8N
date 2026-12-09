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
from app.ai.report import ReportError, build_report, render_report_markdown  # noqa: E402
from app.ai.schemas import InterviewReport, InterviewState  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.db.repository import InterviewRepository  # noqa: E402
from app.services.pdf import render_report_pdf  # noqa: E402


def _load_answers(path: str | None) -> list[str]:
    if not path:
        return []
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(payload, dict):
        payload = payload.get("answers", [])
    if not isinstance(payload, list):
        raise SystemExit("--scripted file must contain a list or {'answers': [...]}")
    return [str(a) for a in payload]


def _print_report(state: InterviewState, engine: InterviewEngine) -> InterviewReport | None:
    print("\n" + "=" * 64)
    print("INTERVIEW COMPLETE")
    print("=" * 64)
    try:
        report = build_report(state, client=engine.client, settings=engine.settings)
    except ReportError as exc:
        print(f"Could not build report: {exc}", file=sys.stderr)
        return None
    print(render_report_markdown(report))
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description="Adaptive Interview Simulator (CLI)")
    parser.add_argument("--job-title", default="", help="Job title (new interview)")
    parser.add_argument("--jd", default="", help="Job description text")
    parser.add_argument("--jd-file", default="", help="Path to a job description file")
    parser.add_argument("--seniority", default="mid", choices=["junior", "mid", "senior"])
    parser.add_argument("--scripted", default="", help="JSON file with pre-written answers")
    parser.add_argument("--max-turns", type=int, default=0, help="Override MAX_TURNS")
    parser.add_argument("--pdf", default="", help="Write the PDF report to this path")
    parser.add_argument("--resume", default="", help="Resume a stored session id")
    parser.add_argument("--list", action="store_true", help="List stored sessions and exit")
    args = parser.parse_args()

    settings = get_settings()
    repository = InterviewRepository(settings=settings)
    engine = InterviewEngine(settings=settings)

    try:
        if args.list:
            rows = repository.list_sessions()
            if not rows:
                print("No stored interviews yet.")
            for row in rows:
                print(
                    f"{row['session_id']:<14} {row['status']:<11} "
                    f"{row['turns']:>2} turns  {row['job_title']}"
                )
            return 0

        if args.resume:
            state = repository.load_state(args.resume.strip())
            if state is None:
                print(f"No stored interview {args.resume!r}.", file=sys.stderr)
                return 1
        else:
            job_description = args.jd
            if args.jd_file:
                job_description = Path(args.jd_file).read_text(encoding="utf-8")
            if not job_description.strip():
                raise SystemExit("Provide --jd or --jd-file")
            if not args.job_title.strip():
                raise SystemExit("Provide --job-title (or --resume SESSION_ID)")

            if args.max_turns:
                settings.max_turns = args.max_turns
                settings.min_turns = min(settings.min_turns, settings.max_turns)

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
        repository.save_state(state)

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
                repository.save_state(state)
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
            report = _print_report(state, engine)
            if report is not None:
                repository.save_report(report)
                if args.pdf:
                    output = Path(args.pdf)
                    output.parent.mkdir(parents=True, exist_ok=True)
                    output.write_bytes(render_report_pdf(report, state.history))
                    print(f"\nPDF written to {output}")
        return 0
    finally:
        engine.close()
        repository.close()


if __name__ == "__main__":
    raise SystemExit(main())
