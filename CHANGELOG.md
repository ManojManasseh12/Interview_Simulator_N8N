# Changelog

All notable changes to this project are documented here.
Format loosely follows [Keep a Changelog](https://keepachangelog.com/) and
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Invite flow: `POST /api/invites` (service-token protected) creates an
  unstarted `invited` session without calling the LLM; the candidate signs in,
  submits a pre-interview profile, and `POST /api/sessions/{id}/start` generates
  the competencies and opening question from that profile.
- `GET /api/me` and role-aware frontend navigation. Magic-link sign-in support
  plus the `/auth/confirm` callback handles PKCE, OTP and implicit links.
- Completion notification to the n8n `interview-complete` webhook (best effort,
  payload links to the authenticated report rather than leaking scores).
- `ADMIN_EMAILS`, `SERVICE_API_TOKEN`, `INVITE_EXPIRY_DAYS` and
  `FRONTEND_BASE_URL` settings, documented in `.env.example`.

### Changed

- Docs are now provider-neutral and cover the mandatory project sections:
  problem statement, what it does, how to run it, environment variables, tech
  stack, architecture and folder structure. Claude is documented as an optional
  provider rather than a requirement; any configured provider in
  `LLM_PROVIDER_ORDER` is sufficient.
- `backend/.env.example` adds `NO_ANSWER_LIMIT` and the legacy `CLAUDE_API_KEY`
  alias, and clarifies that `FRONTEND_BASE_URL` is a single URL while
  `CORS_ORIGINS` is a comma-separated list.
- Supabase users are **candidates by default**. Hiring-manager access comes from
  a signed `app_metadata.role` claim or an email in `ADMIN_EMAILS`; the previous
  implicit "every verified user is an admin" behaviour is gone.
- Candidates are scoped to their session by a signed `session_id` claim or by
  the verified email matching `candidate_email`.

### Fixed

- A session's stored status is no longer overwritten to `in_progress` when it is
  still `invited`.

### Supabase integration (continued)

- Supabase Auth (same pattern as `apifix-ai`): the backend verifies
  Supabase-issued access tokens against the project's cached JWKS, while the
  Next.js app signs users in with the anon key. Setting
  `SUPABASE_AUTH_JWKS_URL` enables verified mode; verified users are mirrored
  into `public.profiles`. Roles are explicit: candidates unless the email is in
  `ADMIN_EMAILS` or the signed `app_metadata.role` says `admin`.
- Frontend login / sign-up screen, Google sign-in, header sign-out, bearer
  token forwarding to the FastAPI client, and a client-side sessions list that
  refreshes after login.
- `profiles` table in `backend/sql/schema.sql` and `backend/app/db/profiles.py`
  for best-effort profile mirroring.
- Supabase Postgres support for sessions, turns and reports. `DATABASE_URL`
  accepts Supabase's `postgresql://` session-pooler URI; the backend rewrites
  it to the psycopg v3 driver and appends `sslmode=require` when omitted.
- `backend/sql/schema.sql` for the Supabase SQL Editor, with JSONB documents and
  RLS enabled.
- `backend/scripts/check_supabase.py` to verify connectivity and row counts
  without printing secrets.
- `LANGGRAPH_CHECKPOINT_BACKEND=postgres` stores LangGraph checkpoints in
  Supabase via `langgraph-checkpoint-postgres`.
- `docs/supabase-setup.md`.

## [2.0.0] — 2026-12-08

Phase 2: a production-shaped service around the same adaptive engine, plus the
compliance fix that makes Claude the actual primary provider.

### Fixed

- Claude is now the first entry in the default `LLM_PROVIDER_ORDER`; other
  providers are explicit fallbacks.
- `CLAUDE_API_KEY` is accepted as a legacy alias for `ANTHROPIC_API_KEY`, so
  existing `.env` files configure Claude instead of silently skipping it.
- Removed the unused n8n report-webhook setting.

### Added

- LangGraph per-turn state machine (`evaluate → apply_rules → branch → commit`)
  with SQLite/Memory checkpointers keyed by `session_id`.
- SQLAlchemy repository for sessions, turns and reports on SQLite or Postgres;
  CLI `--resume` / `--list` and Streamlit `?session=` resume.
- Optional LangSmith tracing with secret/PII sanitizing and truncation.
- Offline behavioral evals: strong, weak, off-topic and prompt-injection.
- GitHub Actions CI: ruff, pytest and evals with no secrets or network.
- FastAPI backend: app factory, health endpoint, session/answer/report/PDF routes.
- JWT auth with `admin` and per-session `candidate` roles.
- Sliding-window rate limiting on LLM-backed routes with `Retry-After`.
- Typed API client and `INTERVIEW_BACKEND=api` Streamlit mode.
- `scripts/mint_token.py`, `docs/api.md`, `Dockerfile`, `docker-compose.yml`.
- Expanded suite: LangGraph, repository, observability, auth isolation, rate
  limiting, API flow and API-client contract tests.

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

- MCP server (`create_session`, `submit_answer`, `get_report`).
- Structured outputs via tool use.
- RAG question banks per role/seniority.
- Data-retention policy tooling and audit export.
- Voice answers, résumé upload and candidate comparison.
- Alembic migrations for the Postgres schema.
