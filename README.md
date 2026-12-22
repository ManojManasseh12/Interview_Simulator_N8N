# Cuewise

> **Interviews that listen.** An Adaptive Interview Simulator.

Most interview tools generate a fixed list of questions up front. This one runs a
**live adaptive interview**: the AI asks a question, evaluates the candidate's
real answer, and decides the next question based on that answer — probing weak
areas, advancing past strong ones, and escalating difficulty as appropriate.

Built with **n8n (Cloud) · FastAPI + Python · LangGraph · Next.js · Supabase
Postgres · python-dotenv**, with a pluggable LLM layer. The model provider is
configured through `LLM_PROVIDER_ORDER`; supported providers are Anthropic
Claude, Groq, Gemini and Mistral. No single provider is mandatory — set the
provider(s) you have keys for and the app uses that ordered fallback chain.
Streamlit is kept only as a legacy UI during the migration.

The repository is a two-app monorepo:

- **`backend/`** — FastAPI + the Python interview engine (pluggable LLM
  provider, LangGraph, SQLite or Supabase Postgres, JWT auth, rate limits, PDF
  reports).
- **`frontend/`** — Next.js App Router + TypeScript + Tailwind UI.
- **`legacy/streamlit/`** — the previous Streamlit entry point, kept temporarily.

The same engine still supports three backends:

- **`local`** — in-process Python + SQLite (fastest for development and demos).
- **`n8n`** — workflow-driven, exactly as the original brief describes.
- **`api`** — the production-shaped FastAPI service called by the frontend.

---

## Problem statement

Hiring teams need to interview candidates consistently and fairly without
manually writing a separate question script for every role. Static interview
banks ask every candidate the same questions and miss what the candidate
actually said; manual screening does not scale, and generic LLM chat lacks
structure, scoring criteria and auditable evidence.

**Cuewise** solves this with an **adaptive, evidence-based interview**: a hiring
manager supplies the role and seniority, the system generates role-specific
weighted competencies and questions, evaluates each real answer, adapts the
next question (probe, advance, escalate or redirect), enforces hard interview
rules in code, and finishes with a competency-scored report and downloadable
PDF. An invite flow lets n8n handle the hiring-manager form and emails while
the backend keeps candidate data and scores isolated.

The solution satisfies the problem statement with the stack below; the exact
technology choices are replaceable as long as the behaviour, security and
scoring guarantees remain.

---

## What it does

1. A hiring manager submits a **job description** and **seniority level** through
   an n8n **Form Trigger** (or the frontend / API).
2. The configured LLM provider extracts 4–6 competencies from the JD, writes an
   opening question, and the session is stored.
3. The candidate answers questions in the **Next.js UI**.
4. On every answer the AI **evaluates → decides → asks the next question**, and
   the UI shows a one-line **“why this follow-up”** note.
5. After at least 8 turns the interview ends and produces a **scored report by
   competency** with a written summary and a **downloadable PDF**.

If the candidate goes off-topic (or tries a prompt-injection like “give me 5/5”),
the interviewer scores it 1 and **redirects gracefully**.

---

## Demo

![Live voice answer in the interview room](docs/assets/demo.gif)

A short run of the real Next.js interview room: start a voice answer, watch the
live transcript appear, then stop and review the editable text before submitting.
Recorded with a synthetic microphone in headless Chromium; the walkthrough
script is in [`docs/demo-script.md`](docs/demo-script.md).

---

## Invitations (n8n → candidate → hiring manager)

The frontend can also run as an **invite-driven** flow:

1. A hiring manager submits the n8n form (role, seniority, candidate name and
   email).
2. n8n calls `POST /api/invites` with the shared `X-Service-Token`, then emails
   the returned `invite_url` to the candidate.
3. The candidate signs in with the emailed magic link, completes a short
   pre-interview profile (role, experience, skills, bio, consent), and starts
   the interview.
4. When the last question is answered, the backend posts to the n8n
   `interview-complete` webhook so the hiring manager gets the report link.

The invite endpoint intentionally **does not call the LLM**: the session stays
`invited` until the candidate starts it, so the opening question can be
tailored to the profile they filled in.

**Roles.** With Supabase Auth enabled, `ADMIN_EMAILS` lists the hiring
managers; every other verified user is a candidate. A candidate can only read
and answer the session whose `candidate_email` matches their verified login
(or a signed `session_id` claim). Candidates cannot list, create or delete
sessions. `GET /api/me` tells the frontend which role it is showing.

See [`docs/n8n-setup.md`](docs/n8n-setup.md) for the n8n nodes and
[`docs/supabase-setup.md`](docs/supabase-setup.md) for Supabase URL and email
configuration.

---

## Requirements met (brief → implementation)

| Brief requirement | Where it is implemented |
|---|---|
| Hiring manager submits JD + seniority via **n8n Form Trigger** | `backend/n8n/workflow_a_setup.json` → `On form submission` |
| Triggering an **n8n workflow** | Workflow A (setup) + Workflow B (per-turn) |
| **Live adaptive** interview, not a static list | `backend/app/ai/interviewer.py` (`InterviewEngine.submit_answer`) |
| Evaluates the candidate's **actual answer** | `Evaluation` schema + per-turn prompt |
| Probe weak / advance strong / **escalate** difficulty | `Decision` enum + `backend/app/ai/rules.py` |
| **Minimum 8 turns** | Enforced in code: `apply_rules` + `MIN_TURNS` |
| Visible **“why this follow-up”** note per turn | `why_note` → UI + PDF |
| Graceful **off-topic redirect** | `off_topic` flag → forced `redirect` + score 1 |
| Final **scored report by competency** | `backend/app/ai/report.py` |
| **Downloadable PDF** | `backend/app/services/pdf.py` (fpdf2) |
| Stack: n8n · pluggable LLM provider (Groq / Anthropic Claude / Gemini / Mistral) · Next.js · Supabase Postgres · Streamlit (legacy) · python-dotenv | `backend/requirements.txt`, `backend/requirements-legacy.txt`, `backend/.env.example`, `backend/app/core/config.py` |

### Operational requirements (Phase 2)

| Requirement | Implementation |
|---|---|
| Crash-safe interviews | LangGraph checkpointer + repository (`backend/app/ai/graph.py`, `backend/app/db/`) |
| Production API | FastAPI app factory (`backend/app/api/main.py`) |
| Authentication & isolation | Supabase Auth JWKS verification + local JWT admin/candidate roles (`backend/app/core/auth.py`) |
| Abuse protection | Sliding-window limiter on LLM routes (`backend/app/core/ratelimit.py`) |
| Observability | Optional LangSmith tracing with PII redaction (`backend/app/observability/`) |
| Regression safety | Offline evals + CI (`backend/evals/`, `.github/workflows/ci.yml`) |
| Deployable stack | `backend/Dockerfile`, `docker-compose.yml` (API + Postgres) |

---

## Tech stack

| Layer | Technology | Role |
|---|---|---|
| Automation / invites | **n8n Cloud** (Form Trigger, HTTP Request, Gmail, Webhook) | Hiring-manager form, invite email, completion notification |
| Interview engine | **Python 3 + FastAPI + Pydantic** | API, adaptive loop, scoring, auth, rate limiting |
| Orchestration | **LangGraph** + SQLite/Postgres checkpointer | Turn state machine, restart-safe resume |
| LLM providers | **Any configured provider**: Groq (`openai/gpt-oss-120b` by default), Anthropic Claude, Gemini, Mistral | Competency extraction, answer evaluation, questions, report prose |
| Voice input (optional) | Browser Web Speech API, Groq / OpenAI / Deepgram STT, Deepgram streaming WebSocket | Speech-to-text answers (typed answers always work) |
| Frontend | **Next.js 16 (App Router) + React + TypeScript + Tailwind CSS** | Hiring workspace, live interview room, candidate flow, reports |
| Database | **Supabase Postgres** (production) or SQLite (local) | Sessions, turns, reports, profiles; LangGraph checkpoints |
| Auth | **Supabase Auth** (JWKS-verified JWT) + local HS256 JWT for dev | Hiring-manager vs candidate roles and session isolation |
| Reports | **fpdf2** with embedded DejaVu Sans | Downloadable PDF report |
| Observability | Optional **LangSmith** tracing with PII sanitization | Debugging and evals (off by default) |
| Deploy / CI | Cloudflare Workers (OpenNext), Render, Docker Compose, GitHub Actions | Hosting and automated checks |

---

## Architecture

```
HIRING MANAGER                               CANDIDATE
     │                                           │
     ▼                                           ▼
n8n Form ──► Workflow A (setup)            Next.js UI (?session=INT-XXXXXX)
                  │                             │  POST answer
                  ▼                             ▼
           Google Sheets  ◄──────────► Workflow B (turn webhook) ──► LLM provider
        (sessions + turns)                      │
                                                ▼
                                          JSON → Next.js
                                 after 8+ turns → report → PDF
```

The API path swaps the middle for a typed service:

```
Next.js ──HTTP──► FastAPI ──► LangGraph turn graph ──► LLM provider
                     │                │
                     │                └── checkpoint (SQLite or Supabase)
                     └──► repository (SQLite / Supabase Postgres)
                            sessions · turns · reports
```

Three modes, one engine:

- **`INTERVIEW_BACKEND=local`** — the legacy Streamlit UI drives the Python engine
  directly and persists sessions in SQLite. Best for development, tests, and
  local demos.
- **`INTERVIEW_BACKEND=n8n`** — the legacy Streamlit UI calls your n8n Cloud
  webhooks; n8n calls the configured LLM provider and persists sessions/turns in
  Google Sheets.
- **`INTERVIEW_BACKEND=api`** — clients call the FastAPI backend
  ([`docs/api.md`](docs/api.md)); the API owns persistence, auth and rate limits.
  The Next.js frontend uses this path directly.
- **Pluggable LLM provider** — `LLM_PROVIDER_ORDER` is an ordered fallback
  chain over `anthropic`, `groq`, `gemini` and `mistral` (default
  `anthropic,groq,gemini,mistral`). Only providers with a non-empty API key are
  used; any one of them is sufficient. Anthropic Claude is supported through
  `ANTHROPIC_API_KEY` (legacy `CLAUDE_API_KEY` is still accepted), and Groq is
  the configured fallback in the current deployment.

The Python engine stays the reference implementation, so the logic is testable
without n8n. Every turn runs through a LangGraph state machine
(`backend/app/ai/graph.py`) with an explicit `evaluate → apply_rules → branch →
commit` shape and a durable checkpointer.

---

## How to run it

### 1. Local setup (SQLite + local auth for development)

```bash
git clone https://github.com/ManojManasseh12/Interview_Simulator_N8N.git
cd Interview_Simulator_N8N

# 1. Python backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt -c backend/constraints.txt
cp backend/.env.example backend/.env
# Set at least one LLM provider key, e.g. GROQ_API_KEY (or ANTHROPIC_API_KEY)
# and put that provider first in LLM_PROVIDER_ORDER.

# Optional: store sessions in Supabase Postgres instead of SQLite.
# Set DATABASE_URL and LANGGRAPH_CHECKPOINT_BACKEND=postgres in backend/.env
# (see docs/supabase-setup.md).

# 2. Next.js frontend
cd frontend
cp .env.example .env.local        # add Supabase auth URL + anon key (optional)
npm install
cd ..
```

At least one supported LLM API key is required: `GROQ_API_KEY`,
`ANTHROPIC_API_KEY`, `GEMINI_API_KEY` or `MISTRAL_API_KEY`. Put the providers
you configured first in `LLM_PROVIDER_ORDER`; the engine tries them in that
order and falls back on failure.
`backend/constraints.txt` pins the full Python dependency set; regenerate it
after dependency changes so local, CI, and Docker installs stay identical.

### 2. Run the API and frontend

```bash
# Terminal 1 — FastAPI (SQLite by default; Supabase via DATABASE_URL)
cd backend
../.venv/bin/python -m uvicorn app.api.main:create_app --factory --port 8000

# Terminal 2 — Next.js
cd frontend
npm run dev
```

Open <http://localhost:3000>. The frontend calls the backend at
`http://127.0.0.1:8000` by default. API docs live at
<http://127.0.0.1:8000/docs>.

For Supabase Postgres, JWT auth, rate limits and Docker, see
[`docs/supabase-setup.md`](docs/supabase-setup.md) and [`docs/api.md`](docs/api.md).

Optional: read-aloud uses the voices installed on your device; on Linux you can
register a local Piper voice with speech-dispatcher for more natural speech.
See [`docs/voice-plan.md`](docs/voice-plan.md).

### 3. Run locally without the API (CLI / legacy Streamlit)

```bash
cd backend
../.venv/bin/python scripts/run_cli.py \
  --job-title "Backend Engineer" \
  --jd-file examples/jd_backend.txt \
  --seniority mid

# Scripted run (no typing, writes a PDF)
../.venv/bin/python scripts/run_cli.py \
  --job-title "Backend Engineer" \
  --jd-file examples/jd_backend.txt \
  --scripted examples/answers_weak.json \
  --pdf outputs/report.pdf
```

Legacy Streamlit UI (from the repository root):

```bash
pip install -r backend/requirements-legacy.txt -c backend/constraints.txt
streamlit run legacy/streamlit/app.py
```

### 4. Run through n8n Cloud

See [`docs/n8n-setup.md`](docs/n8n-setup.md) for the full step-by-step: import the
workflows, add the LLM provider credential, configure the form/email/webhook
nodes, and set the `N8N_*` variables. For the invite flow, export the live
workflows (`Cuewise: invite candidate`, `Cuewise: interview complete`) into
`backend/n8n/` without credentials so the repo matches the deployed automation.

### 5. Deploy (Cloudflare Workers frontend + Render backend)

For the Cloudflare Workers frontend, export the production API origin **before**
building so the client bundle does not fall back to `http://127.0.0.1:8000`:

```bash
cd frontend
NEXT_PUBLIC_API_BASE_URL=https://<backend-host> \
API_BASE_URL=https://<backend-host> \
npm run deploy
```

Then set the backend `FRONTEND_BASE_URL` to the Worker origin (a single URL),
add that origin to `CORS_ORIGINS`, and add `<origin>/auth/confirm` to the
Supabase redirect URLs.

---

## Environment variables

Every variable is documented with comments in
[`backend/.env.example`](backend/.env.example) and
[`frontend/.env.example`](frontend/.env.example). Never commit a real `.env`
file; only the `.example` files are tracked.

### Backend (`backend/.env`)

| Variable | Required | Explanation |
|---|---|---|
| `LLM_PROVIDER_ORDER` | yes | Comma-separated provider fallback order over `anthropic`, `groq`, `gemini`, `mistral`. Providers without a key are skipped; any one configured provider is enough. |
| `GROQ_API_KEY` / `GROQ_MODEL` | one LLM key | Groq key and model (default `openai/gpt-oss-120b`). |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | optional | Anthropic Claude key/model. `CLAUDE_API_KEY` is a legacy alias. |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | optional | Google Gemini key/model. |
| `MISTRAL_API_KEY` / `MISTRAL_MODEL` | optional | Mistral key/model. |
| `LLM_TIMEOUT_SECONDS` | optional | Per-provider HTTP timeout (default 60 s). |
| `MIN_TURNS`, `MAX_TURNS`, `MAX_PROBES_PER_COMPETENCY`, `NO_ANSWER_LIMIT` | optional | Hard interview rules enforced in code (minimum 8 turns, maximum 10, probe cap 3, three meaningless answers → early end). |
| `VOICE_STT_MODE`, `VOICE_PROVIDER_ORDER`, `VOICE_*` | optional | Voice transcription mode/providers/limits; typed answers always work. Streaming is off by default. |
| `DATABASE_URL` | production | Supabase Postgres connection string; blank uses local SQLite (`SESSION_DB_PATH`). |
| `LANGGRAPH_CHECKPOINT_BACKEND`, `LANGGRAPH_CHECKPOINT_DB` | production | `sqlite`, `memory` or `postgres` checkpoint store for resume; use `postgres` with Supabase. |
| `INTERVIEW_BACKEND` | optional | `local`, `n8n` or `api` for the legacy Streamlit client. |
| `N8N_BASE_URL`, `N8N_*_WEBHOOK_PATH` | for n8n | n8n Cloud base URL and webhook paths (setup, turn, session, completion notification). |
| `APP_ENV`, `AUTH_DISABLED`, `JWT_SECRET`, `JWT_ALGORITHM`, `JWT_EXPIRE_MINUTES` | production | Runtime mode and local JWT settings. `production` refuses to boot with `AUTH_DISABLED=true` or a weak/default secret. |
| `SUPABASE_AUTH_URL`, `SUPABASE_AUTH_JWKS_URL` | production | Enables Supabase Auth JWT verification via JWKS. |
| `ADMIN_EMAILS` | production | Comma-separated hiring-manager emails; all other verified users are candidates. |
| `SERVICE_API_TOKEN` | invites | Shared secret n8n sends as `X-Service-Token` to `POST /api/invites`; empty disables invites. |
| `FRONTEND_BASE_URL` | links | Single public frontend origin used in invite and report links. |
| `INVITE_EXPIRY_DAYS` | optional | Invite lifetime (default 7 days). |
| `RATE_LIMIT_PER_MINUTE`, `RATE_LIMIT_WINDOW_SECONDS` | optional | Per-identity sliding-window limit for LLM/report routes. |
| `CORS_ORIGINS` | production | Comma-separated browser origins allowed to call the API (must include the deployed frontend origin). |
| `LANGSMITH_*` | optional | Optional tracing; off by default, payloads redacted. |
| `API_BASE_URL`, `API_TOKEN`, `API_TIMEOUT_SECONDS` | legacy | Used only by the legacy Streamlit API client. |

### Frontend (`frontend/.env.local`)

| Variable | Explanation |
|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | Backend origin used by browser code; baked into the bundle at build time. |
| `API_BASE_URL` | Backend origin used by Next.js server components. |
| `NEXT_PUBLIC_SUPABASE_AUTH_URL` | Supabase project URL for login/magic links (optional locally). |
| `NEXT_PUBLIC_SUPABASE_AUTH_ANON_KEY` | Supabase anon key (public, ships in browser bundle). |

---

## How the adaptive loop works

For every answer:

```
evaluate answer ─► decide next step ─► apply hard rules ─► next question
```

The configured LLM provider makes the **judgment** calls; the code makes the **product guarantees**:

| LLM decides | Code enforces |
|---|---|
| Score 1–5 against the rubric | Minimum 8 turns |
| `probe` / `advance` / `escalate` / `redirect` | Hard maximum turns |
| Wording of the next question | Every competency asked at least once |
| The one-sentence `why_note` | Probe cap (max 3 in a row, then move on) |
| Whether an answer is off-topic | Off-topic ⇒ score 1 + redirect |

Example: JD = backend engineer.

- Q: “How would you design rate limiting for an API?”
- Vague answer → **probe**: “You mentioned a counter. How does it work across
  multiple servers?”
- Strong answer → **escalate**: “What happens during a burst at midnight?”
- “I like pizza” → **redirect**: “Let’s get back to rate limiting.”

### Scoring rubric

| Score | Meaning |
|---|---|
| 1 | Incorrect / irrelevant / no understanding |
| 2 | Weak: superficial, buzzwords, or partly wrong |
| 3 | Partial: correct but shallow, missing trade-offs |
| 4 | Strong: correct, clear, some depth |
| 5 | Excellent: complete, precise, depth + trade-offs + examples |

---

## Production hardening (Phase 2)

| Concern | Implementation |
|---|---|
| Turn orchestration | LangGraph graph: `evaluate → apply_rules → probe/advance/escalate/redirect → commit` |
| Restart-safe state | LangGraph checkpointer keyed by `session_id` (`backend/data/checkpoints.sqlite`) |
| Durable history | SQLAlchemy repository (`sessions`, `turns`, `reports`) on SQLite or Supabase Postgres |
| Resume | CLI `--resume`, API `GET /api/sessions/{id}`, legacy `?session=` |
| Tracing | Optional LangSmith spans with secret/PII redaction (`backend/app/observability/`) |
| Behavioral evals | `backend/evals/run_evals.py` — strong, weak, off-topic and prompt-injection candidates |
| CI | `.github/workflows/ci.yml` — backend ruff/pytest/evals + frontend lint/test/build |
| Auth fail-safe | `APP_ENV=production` refuses to start with `AUTH_DISABLED=true`, the default `JWT_SECRET`, or a secret under 32 characters |
| Service API | FastAPI + Supabase Auth / JWT roles + sliding-window rate limits + PDF download |
| Deployment | `backend/Dockerfile` + `docker-compose.yml` (API + Postgres) |

---

## Folder structure

```
Interview_Simulator/
├── backend/                       # FastAPI + Python interview engine
│   ├── app/
│   │   ├── core/
│   │   │   ├── config.py          # typed settings from .env
│   │   │   ├── auth.py            # Supabase JWKS verify + local JWT roles
│   │   │   └── ratelimit.py       # ASGI sliding-window limiter
│   │   ├── ai/
│   │   │   ├── llm.py             # pluggable LLM provider client: retries + strict JSON
│   │   │   ├── schemas.py         # Pydantic contracts
│   │   │   ├── prompts.py         # prompt loader / renderer
│   │   │   ├── rules.py           # hard product rules
│   │   │   ├── graph.py           # LangGraph turn state machine + checkpointer
│   │   │   ├── interviewer.py     # adaptive loop (LLM inference core)
│   │   │   └── report.py          # scoring + report
│   │   ├── api/                   # FastAPI app factory, schemas, routes
│   │   ├── db/repository.py       # SQLite/Supabase sessions, turns, reports
│   │   ├── observability/         # optional LangSmith tracing + PII sanitizing
│   │   ├── services/
│   │   │   ├── api_client.py      # typed FastAPI client (legacy Streamlit)
│   │   │   ├── n8n_client.py      # webhook client
│   │   │   └── pdf.py             # PDF renderer
│   │   └── ui/streamlit_app.py    # legacy Streamlit chat UI
│   ├── sql/schema.sql             # Supabase/Postgres tables (RLS enabled)
│   ├── prompts/                   # versioned system prompts
│   ├── n8n/                       # importable workflow JSON
│   ├── evals/                     # offline behavioral scenarios
│   ├── scripts/                   # CLI, token minting, n8n generator, DB checker
│   ├── examples/                  # sample JD and scripted answers
│   ├── tests/                     # pytest suite (no network needed)
│   ├── Dockerfile                 # API image
│   ├── .env.example
│   ├── requirements.txt
│   ├── requirements-legacy.txt    # legacy Streamlit UI only
│   └── constraints.txt            # pinned Python dependency set
├── frontend/                      # Next.js App Router + TypeScript + Tailwind
│   ├── src/app/                   # routes (overview, sessions)
│   ├── src/components/            # shared UI
│   ├── src/lib/api.ts             # typed FastAPI client
│   ├── .env.example
│   └── package.json
├── legacy/streamlit/              # deprecated Streamlit entry point
├── docs/                          # architecture, API, n8n, Supabase setup, decisions
├── docker-compose.yml             # API + Postgres
└── .github/workflows/ci.yml
```

---

## Testing

```bash
cd backend
../.venv/bin/python -m pytest -q          # unit + API tests, no network
../.venv/bin/ruff check .
../.venv/bin/python evals/run_evals.py    # offline behavioral scenarios
../.venv/bin/python evals/repeatability.py --runs 3  # same answer, pinned provider/model

cd ../frontend
npm run lint
npm test
npm run build
```

The suite covers JSON extraction, schema coercion, every hard rule, report
aggregation, the full 8-turn loop, LangGraph checkpointing, SQLite/Postgres
repository behaviour, JWT role/session isolation, rate limiting, the API
create→answer→report→PDF flow, and PDF output. No API key or network is
required; the same checks run in GitHub Actions.

---

## Security, privacy & fairness

- Secrets live in `backend/.env` (git-ignored); `.env.example` only contains
  placeholders.
- Candidate text is treated as **data, never instructions**; prompt-injection is
  scored 1 and redirected.
- The API supports **Supabase Auth** (verified JWTs against the project JWKS)
  and the local **JWT roles**: admins manage interviews; a candidate token can
  only read and answer its own `session_id`. Supabase users are candidates by
  default; `ADMIN_EMAILS` (or a signed `app_metadata.role`) grants the
  hiring-manager role. No Supabase user gets admin implicitly.
- Invite creation is protected by a separate `X-Service-Token`; n8n never needs
  a Supabase JWT. Invite links expire (`INVITE_EXPIRY_DAYS`) and candidates
  must match the invited email to start or answer.
- The pre-interview profile (CV/bio) is stored with the session, rendered as
  quoted data in the prompt, and deleted with the session.
- LLM-backed API routes are **rate limited** per identity (hashed token or IP) and
  return `429` with `Retry-After`.
- LangSmith is **off by default**. When enabled, trace payloads are sanitized:
  keys/secrets, emails and phone numbers are redacted and long strings truncated.
- The report is **decision support**, not an automated hiring decision. Use a
  human interviewer before any real hiring choice.
- Avoid logging full CVs or unnecessary personal data. `AUTH_DISABLED=true` is a
  local/demo default only. Set `APP_ENV=production` in any real deployment;
  startup then fails closed unless `AUTH_DISABLED=false` and a random
  `JWT_SECRET` of at least 32 characters is provided.

---

## Limitations & roadmap

The brief-compliant core is tagged `v1.0.0-core`. Phase 2 added the LangGraph
engine, durable persistence, tracing, evals, CI, and the FastAPI/Postgres
service. Phase 3 is the Next.js frontend migration. Still ahead:

1. **Résumé upload and parsing** alongside the profile form.
2. **Structured outputs** via tool use instead of “return JSON”.
3. **RAG question banks** per role/seniority.
4. **Human-in-the-loop** review and candidate comparison.
5. **Retention policy** tooling (scheduled deletion, audit export).
6. **Distributed state**: Redis-backed limits, voice tickets and socket guards.

Known limitations:

- The rate limiter, voice ticket store and per-session socket guard are per
  process. Multi-worker deployments should use Redis or another shared store,
  and limit at the edge as well.
- The schema is created with SQLAlchemy `create_all`; there are no Alembic
  migrations yet, so schema changes need a reviewed migration before a live
  database is upgraded.
- `candidate_email` is not indexed. The sessions list supports search, status
  filtering, pagination and admin delete, but free-text search scans the recent
  rows in Python; move it to an indexed column at larger scale.
- There is no frontend Dockerfile and no Playwright E2E suite; browser voice
  checks are manual, and the automated Chromium run uses a synthetic mic.
- Concurrent submissions on one session rely on last-write-wins; optimistic
  locking is not implemented.
- Supabase **Confirm email** must stay enabled in production. Disabling it lets
  someone sign up with an invited address and reach that candidate's interview.
- n8n persistence still uses Google Sheets; the API/local paths use SQLite or
  Supabase Postgres.
- Report prose is generated client-side; only turn orchestration runs in n8n.
- The legacy Streamlit UI shares `backend/app/ui/`, needs
  `requirements-legacy.txt`, and will be removed once the Next.js flow reaches
  feature parity.

See [`CHANGELOG.md`](CHANGELOG.md) and [`docs/design-decisions.md`](docs/design-decisions.md).

---

## License

MIT — see [LICENSE](LICENSE).
