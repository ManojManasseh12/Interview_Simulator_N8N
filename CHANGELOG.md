# Changelog

All notable changes to this project are documented here.
Format loosely follows [Keep a Changelog](https://keepachangelog.com/) and
[Semantic Versioning](https://semver.org/).

## [1.0.0-core] — 2026-12-07

The brief-compliant release: a live adaptive interview driven by n8n and Claude,
with a Streamlit UI and a downloadable scored PDF report.

### Added

- Typed configuration loaded from `.env` (`app/core/config.py`).
- Claude client with retries, timeout, strict JSON extraction and one repair retry.
- Pydantic contracts for session setup, per-turn evaluation, running state and report.
- Versioned interviewer, setup and report prompts.
- Hard rules enforced in code: 8-turn minimum, hard maximum, competency coverage,
  probe cap, off-topic enforcement, safe fallbacks.
- Adaptive interview loop (`InterviewEngine`) with probe / advance / escalate / redirect.
- CLI runner with interactive and scripted modes.
- Competency scoring, weighted overall score, and a Claude-written summary.
- Streamlit chat UI with a visible “why this follow-up” note per turn.
- Downloadable PDF report (fpdf2), including the turn-by-turn evidence.
- n8n Workflow A: Form Trigger → competency extraction → session storage.
- n8n Workflow B: turn webhook → Claude evaluation → rules → next question.
- Typed n8n webhook client and a `local` / `n8n` backend switch.
- 34 pytest tests covering JSON parsing, schemas, rules, reporting, the full loop
  and PDF output (no network required).
- Documentation: README with a requirements table, architecture, n8n setup guide,
  and design decisions.

### Known limitations

- Session persistence on the n8n path uses Google Sheets, not a database.
- Report prose is generated client-side; only turn orchestration runs in n8n.
- Voice, résumé upload, evals/tracing and MCP are deferred to later releases.

## [Unreleased] — roadmap

- LangGraph state machine with checkpointing and human-in-the-loop review.
- Evaluation suite and tracing (Langfuse/LangSmith).
- Prompt-injection test suite, rate limiting and data-retention policy.
- CI (ruff/black/mypy/pytest) and Docker Compose.
- MCP server (`create_session`, `submit_answer`, `get_report`).
- Postgres + FastAPI backend, Alembic migrations.
- Structured outputs via tool use.
- RAG question banks per role/seniority.
