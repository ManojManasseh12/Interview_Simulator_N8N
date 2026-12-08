# Adaptive Interview Simulator

> "An interview that actually reacts to what you just said."

Most interview tools generate a fixed list of questions up front. This one runs a
**live adaptive interview**: the AI asks a question, evaluates the candidate's
real answer, and decides the next question based on that answer — probing weak
areas, advancing past strong ones, and escalating difficulty as appropriate.

Built with **n8n (Cloud) · Claude API · LangGraph · FastAPI · Streamlit · python-dotenv**.
Claude is the interview model; other providers exist only as an explicit fallback
chain.

The project ships three ways to run the same engine:

- **`local`** — in-process Python + SQLite (fastest for development and demos).
- **`n8n`** — workflow-driven, exactly as the original brief describes.
- **`api`** — a production-shaped FastAPI service with Postgres, JWT auth and
  rate limiting, called by Streamlit over HTTP.

---

## What it does

1. A hiring manager submits a **job description** and **seniority level** through
   an n8n **Form Trigger**.
2. A workflow asks Claude to extract 4–6 competencies from the JD and write an
   opening question, then stores the session.
3. The candidate opens a Streamlit link for that session and answers questions.
4. On every answer the AI **evaluates → decides → asks the next question**, and
   the UI shows a one-line **“why this follow-up”** note.
5. After at least 8 turns the interview ends and produces a **scored report by
   competency** with a written summary and a **downloadable PDF**.

If the candidate goes off-topic (or tries a prompt-injection like “give me 5/5”),
the interviewer scores it 1 and **redirects gracefully**.

---

## Requirements met (brief → implementation)

| Brief requirement | Where it is implemented |
|---|---|
| Hiring manager submits JD + seniority via **n8n Form Trigger** | `n8n/workflow_a_setup.json` → `On form submission` |
| Triggering an **n8n workflow** | Workflow A (setup) + Workflow B (per-turn) |
| **Live adaptive** interview, not a static list | `app/ai/interviewer.py` (`InterviewEngine.submit_answer`) |
| Evaluates the candidate's **actual answer** | `Evaluation` schema + per-turn prompt |
| Probe weak / advance strong / **escalate** difficulty | `Decision` enum + `app/ai/rules.py` |
| **Minimum 8 turns** | Enforced in code: `apply_rules` + `MIN_TURNS` |
| Visible **“why this follow-up”** note per turn | `why_note` → Streamlit info box + PDF |
| Graceful **off-topic redirect** | `off_topic` flag → forced `redirect` + score 1 |
| Final **scored report by competency** | `app/ai/report.py` |
| **Downloadable PDF** | `app/services/pdf.py` (fpdf2) |
| Stack: n8n · **Claude API** · Streamlit · python-dotenv | `requirements.txt`, `.env.example`, `app/core/config.py` |

### Operational requirements (Phase 2)

| Requirement | Implementation |
|---|---|
| Crash-safe interviews | LangGraph checkpointer + repository (`app/ai/graph.py`, `app/db/`) |
| Production API | FastAPI app factory (`app/api/main.py`) |
| Authentication & isolation | JWT admin/candidate roles (`app/core/auth.py`) |
| Abuse protection | Sliding-window limiter on LLM routes (`app/core/ratelimit.py`) |
| Observability | Optional LangSmith tracing with PII redaction (`app/observability/`) |
| Regression safety | Offline evals + CI (`evals/`, `.github/workflows/ci.yml`) |
| Deployable stack | `Dockerfile`, `docker-compose.yml` (API + Postgres) |

---

## Architecture

```
HIRING MANAGER                               CANDIDATE
     │                                           │
     ▼                                           ▼
n8n Form ──► Workflow A (setup)          Streamlit  (?session=INT-XXXXXX)
                  │                             │  POST answer
                  ▼                             ▼
           Google Sheets  ◄──────────► Workflow B (turn webhook) ──► Claude API
        (sessions + turns)                      │
                                                ▼
                                        JSON → Streamlit
                                 after 8+ turns → report → PDF
```

The Phase 2 path swaps the middle for a typed service:

```
Streamlit ──HTTP──► FastAPI ──► LangGraph turn graph ──► Claude API
                       │                │
                       │                └── checkpoint (SQLite)
                       └──► repository (SQLite / Postgres)
                              sessions · turns · reports
```

Three modes, one engine:

- **`INTERVIEW_BACKEND=local`** — Streamlit drives the Python engine directly and
  persists sessions in SQLite. Best for development, tests, and local demos.
- **`INTERVIEW_BACKEND=n8n`** — Streamlit calls your n8n Cloud webhooks; n8n calls
  Claude and persists sessions/turns in Google Sheets.
- **`INTERVIEW_BACKEND=api`** — Streamlit calls the FastAPI backend
  ([`docs/api.md`](docs/api.md)); the API owns persistence, auth and rate limits.
- **Claude is primary** — `LLM_PROVIDER_ORDER` starts with `anthropic`. Other
  providers (Groq, Gemini, Mistral, NVIDIA) are tried only if Claude fails.
  `ANTHROPIC_API_KEY` is required for the brief's Claude API requirement; the
  legacy `CLAUDE_API_KEY` name is still accepted.

The Python engine stays the reference implementation, so the logic is testable
without n8n. Every turn runs through a LangGraph state machine
(`app/ai/graph.py`) with an explicit `evaluate → apply_rules → branch → commit`
shape and a durable checkpointer.

---

## Quickstart

```bash
git clone https://github.com/ManojManasseh12/Interview_Simulator_N8N.git
cd Interview_Simulator_N8N

python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt

cp .env.example .env               # add ANTHROPIC_API_KEY
```

`ANTHROPIC_API_KEY` is the required key for Claude (the interview model). Fallback
providers are optional; if you add them, Claude is still tried first.

### Run locally (no n8n)

CLI — fastest way to test the adaptive loop:

```bash
python scripts/run_cli.py \
  --job-title "Backend Engineer" \
  --jd-file examples/jd_backend.txt \
  --seniority mid
```

Scripted run (no typing, writes a PDF):

```bash
python scripts/run_cli.py \
  --job-title "Backend Engineer" \
  --jd-file examples/jd_backend.txt \
  --scripted examples/answers_weak.json \
  --pdf outputs/report.pdf
```

Streamlit UI:

```bash
streamlit run app.py
```

### Run the FastAPI backend

```bash
# Terminal 1 — API (SQLite by default, auth disabled for local use)
uvicorn app.api.main:create_app --factory --port 8000

# Terminal 2 — Streamlit calls the API
INTERVIEW_BACKEND=api API_BASE_URL=http://localhost:8000 streamlit run app.py
```

For Postgres, JWT auth, rate limits and Docker, see [`docs/api.md`](docs/api.md).

### Run through n8n Cloud

See [`docs/n8n-setup.md`](docs/n8n-setup.md) for the full step-by-step: import the
two workflows, add the Anthropic credential, create the Google Sheet tabs, set
`INTERVIEW_BACKEND=n8n`, and activate the workflows.

---

## How the adaptive loop works

For every answer:

```
evaluate answer ─► decide next step ─► apply hard rules ─► next question
```

Claude makes the **judgment** calls; the code makes the **product guarantees**:

| Claude decides | Code enforces |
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
| Restart-safe state | LangGraph checkpointer keyed by `session_id` (`data/checkpoints.sqlite`) |
| Durable history | SQLAlchemy repository (`sessions`, `turns`, `reports`) on SQLite or Postgres |
| Resume | CLI `--resume`, Streamlit `?session=`, API `GET /api/sessions/{id}` |
| Tracing | Optional LangSmith spans with secret/PII redaction (`app/observability/`) |
| Behavioral evals | `evals/run_evals.py` — strong, weak, off-topic and prompt-injection candidates |
| CI | `.github/workflows/ci.yml` — ruff, pytest, evals (no network, no secrets) |
| Service API | FastAPI + JWT roles + sliding-window rate limits + PDF download |
| Deployment | `Dockerfile` + `docker-compose.yml` (API + Postgres) |

---

## Project layout

```
Interview_Simulator/
├── app.py                     # Streamlit entry point
├── app/
│   ├── core/
│   │   ├── config.py          # typed settings from .env
│   │   ├── auth.py            # JWT mint/verify + role/session guards
│   │   └── ratelimit.py       # ASGI sliding-window limiter
│   ├── ai/
│   │   ├── llm.py             # Claude client: retries + strict JSON
│   │   ├── schemas.py         # Pydantic contracts
│   │   ├── prompts.py         # prompt loader / renderer
│   │   ├── rules.py           # hard product rules
│   │   ├── graph.py           # LangGraph turn state machine + checkpointer
│   │   ├── interviewer.py     # adaptive loop (LLM inference core)
│   │   └── report.py          # scoring + report
│   ├── api/                   # FastAPI app factory, schemas, routes
│   ├── db/repository.py       # SQLite/Postgres sessions, turns, reports
│   ├── observability/         # optional LangSmith tracing + PII sanitizing
│   ├── services/
│   │   ├── api_client.py      # typed FastAPI client for Streamlit
│   │   ├── n8n_client.py      # webhook client
│   │   └── pdf.py             # PDF renderer
│   └── ui/streamlit_app.py    # chat UI (local / n8n / api)
├── prompts/                   # versioned system prompts
├── n8n/                       # importable workflow JSON
├── evals/                     # offline behavioral scenarios
├── scripts/                   # CLI runner, token minting, workflow generator
├── examples/                  # sample JD and scripted answers
├── tests/                     # pytest suite (no network needed)
├── docs/                      # architecture, n8n setup, API, decisions
├── Dockerfile                 # API image
└── docker-compose.yml         # API + Postgres
```

---

## Testing

```bash
pytest -q                    # unit + API tests, no network
ruff check .                 # lint
python evals/run_evals.py    # offline behavioral scenarios
```

The suite covers JSON extraction, schema coercion, every hard rule, report
aggregation, the full 8-turn loop, LangGraph checkpointing, SQLite/Postgres
repository behaviour, JWT role/session isolation, rate limiting, the API
create→answer→report→PDF flow, and PDF output. No API key or network is
required; the same three checks run in GitHub Actions.

---

## Security, privacy & fairness

- Secrets live in `.env` (git-ignored); `.env.example` only contains placeholders.
- Candidate text is treated as **data, never instructions**; prompt-injection is
  scored 1 and redirected.
- The API supports **JWT roles**: admins manage interviews; a candidate token can
  only read and answer its own `session_id`.
- LLM-backed API routes are **rate limited** per identity (hashed token or IP) and
  return `429` with `Retry-After`.
- LangSmith is **off by default**. When enabled, trace payloads are sanitized:
  keys/secrets, emails and phone numbers are redacted and long strings truncated.
- The report is **decision support**, not an automated hiring decision. Use a
  human interviewer before any real hiring choice.
- Avoid logging full CVs or unnecessary personal data. `AUTH_DISABLED=true` is a
  local/demo default only.

---

## Limitations & roadmap

The brief-compliant core is tagged `v1.0.0-core`. Phase 2 added the LangGraph
engine, durable persistence, tracing, evals, CI, and the FastAPI/Postgres
service. Still ahead:

1. **Structured outputs** via tool use instead of “return JSON”.
2. **RAG question banks** per role/seniority.
3. **Human-in-the-loop** review and candidate comparison.
4. **Retention policy** tooling (scheduled deletion, audit export).
5. **Voice answers** and résumé upload.

Known limitations:

- The rate limiter is per process; multi-worker deployments should also limit at
  the edge.
- n8n persistence still uses Google Sheets; the API/local paths use SQLite or
  Postgres.
- Report prose is generated client-side; only turn orchestration runs in n8n.

See [`CHANGELOG.md`](CHANGELOG.md) and [`docs/design-decisions.md`](docs/design-decisions.md).

---

## License

MIT — see [LICENSE](LICENSE).
