# HTTP API

The FastAPI backend wraps the same adaptive engine used by the CLI and Streamlit.
It adds durable storage (SQLite or Postgres), JWT authentication and per-client
rate limiting.

```
Streamlit (INTERVIEW_BACKEND=api) ──HTTP──► FastAPI ──► LangGraph ──► LLM provider
                                              │
                                              └──► SQLite / Postgres
```

Any supported LLM provider can be used (Groq, Anthropic Claude, Gemini or
Mistral); configure the keys you have and put them in `LLM_PROVIDER_ORDER`.

## Run it

```bash
# SQLite (default), auth disabled for local development
uvicorn app.api.main:create_app --factory --port 8000

# Postgres + auth
export DATABASE_URL="postgresql+psycopg://user:pass@localhost:5432/interviews"
export AUTH_DISABLED=false
export JWT_SECRET="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
uvicorn app.api.main:create_app --factory --port 8000
```

Interactive docs: <http://localhost:8000/docs>. Health check:
<http://localhost:8000/api/health>.

Or run the Docker stack (API + Postgres):

```bash
export GROQ_API_KEY=...   # or ANTHROPIC_API_KEY / GEMINI_API_KEY / MISTRAL_API_KEY
export LLM_PROVIDER_ORDER=groq
export JWT_SECRET="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
docker compose up --build
```

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | *(empty → SQLite)* | `postgresql+psycopg://…` selects Postgres |
| `SESSION_DB_PATH` | `data/interviews.sqlite` | SQLite file when `DATABASE_URL` is empty |
| `AUTH_DISABLED` | `true` | Local/demo mode; **set `false` in production** |
| `JWT_SECRET` | dev placeholder | HS256 signing key; use a long random value |
| `JWT_ALGORITHM` | `HS256` | Token algorithm |
| `JWT_EXPIRE_MINUTES` | `720` | Token lifetime |
| `RATE_LIMIT_PER_MINUTE` | `30` | Requests per identity per window; `0` disables |
| `RATE_LIMIT_WINDOW_SECONDS` | `60` | Sliding-window size |
| `CORS_ORIGINS` | `http://localhost:8501` | Comma-separated allowed browser origins |
| `API_BASE_URL` | `http://localhost:8000` | Used by the Streamlit API client |
| `API_TOKEN` | *(empty)* | Optional bearer token for the Streamlit client |

## Authentication

Two roles:

| Role | Can create/list/delete | Can read/answer its session |
|---|---|---|
| `admin` | yes | yes, any session |
| `candidate` | no | only the session it was invited to |

When `AUTH_DISABLED=false`, send `Authorization: Bearer <token>`. Missing,
expired, tampered or role-invalid tokens return `401`; cross-session access
returns `403`.

With Supabase Auth, the role comes from the signed `app_metadata.role` claim
when present; otherwise a verified email in `ADMIN_EMAILS` is an admin and every
other user is a candidate. A candidate owns a session when the verified email
matches `candidate_email`, or when the token carries the matching `session_id`
claim. Invite creation uses a separate `X-Service-Token` (for n8n) instead of a
user JWT.

Mint tokens locally:

```bash
# Hiring manager
python scripts/mint_token.py --subject manager --role admin

# Candidate scoped to one interview
python scripts/mint_token.py --subject jane --role candidate --session INT-AB12CD
```

> `AUTH_DISABLED=true` makes every request an admin. Use it only for local
> development and demos.

## Endpoints

| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/api/health` | public | Capabilities, database and rule settings |
| `GET` | `/api/me` | any signed-in user | Email, role and invited session id |
| `POST` | `/api/invites` | service token | Create an `invited` session (no LLM call) |
| `POST` | `/api/sessions` | admin | Create a session from a JD |
| `GET` | `/api/sessions` | admin | List recent sessions |
| `GET` | `/api/sessions/{id}` | admin / owner | Full interview state + history |
| `POST` | `/api/sessions/{id}/start` | admin / owner | Submit the profile and start an invite |
| `POST` | `/api/sessions/{id}/answers` | admin / owner | Submit one answer |
| `GET` | `/api/sessions/{id}/report` | admin / owner | Scored competency report |
| `GET` | `/api/sessions/{id}/report.pdf` | admin / owner | PDF report download |
| `DELETE` | `/api/sessions/{id}` | admin | Delete a session and its turns |

### Create a session

```bash
curl -s http://localhost:8000/api/sessions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -d '{
    "job_title": "Backend Engineer",
    "job_description": "Design APIs, model data in PostgreSQL, debug incidents.",
    "seniority": "mid"
  }'
```

The response is the full `InterviewState`, including `session.session_id`,
competencies and the opening question.

### Invite a candidate (n8n)

```bash
curl -s http://localhost:8000/api/invites \
  -H "Content-Type: application/json" \
  -H "X-Service-Token: $SERVICE_API_TOKEN" \
  -d '{
    "job_title": "Backend Engineer",
    "job_description": "Design APIs, model data in PostgreSQL, debug incidents.",
    "seniority": "mid",
    "candidate_name": "Ada Lovelace",
    "candidate_email": "ada@example.com"
  }'
```

Returns `session_id`, `invite_url` and `expires_at`. This does not call the LLM:
the session stays `invited` until the candidate starts it. Invalid/expired
invites return `410`; starting without consent returns `400`.

### Start an invited interview

```bash
curl -s http://localhost:8000/api/sessions/INT-AB12CD/start \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $CANDIDATE_TOKEN" \
  -d '{
    "current_role": "Backend Engineer",
    "years_experience": 5,
    "key_skills": ["Python", "Postgres"],
    "bio": "I build APIs and debug incidents.",
    "consent": true
  }'
```

The profile is stored with the session and injected into the setup prompt as
quoted, untrusted context. Competencies and the opening question are generated
here, so they can match the candidate's background.

### Submit an answer

```bash
curl -s http://localhost:8000/api/sessions/INT-AB12CD/answers \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $CANDIDATE_TOKEN" \
  -d '{"answer": "I would use a token bucket in Redis, keyed by tenant."}'
```

```json
{
  "state": { "history": ["…"], "completed": false },
  "turn": {
    "score": 4,
    "decision": "advance",
    "why_note": "The answer named a concrete algorithm and a storage choice."
  },
  "completed": false,
  "next_question": "How would you handle a burst at midnight?"
}
```

`409` means the interview is already complete. `502` means the configured LLM
provider(s) could not be reached or returned unusable JSON (details are logged
server-side; the client gets a safe message).

### Report and PDF

```bash
curl -s http://localhost:8000/api/sessions/INT-AB12CD/report \
  -H "Authorization: Bearer $CANDIDATE_TOKEN"

curl -s -o report.pdf \
  http://localhost:8000/api/sessions/INT-AB12CD/report.pdf \
  -H "Authorization: Bearer $CANDIDATE_TOKEN"
```

A report is only available after the interview completes (`409` otherwise).

## Rate limiting

LLM-backed endpoints are limited per identity (hashed bearer token, or client IP
when unauthenticated) using a rolling window. Limited routes:

- `POST /api/sessions`
- `POST /api/sessions/{id}/answers`
- `GET /api/sessions/{id}/report` and `.pdf`

Exceeding the limit returns `429` with a `Retry-After` header:

```json
{"detail": "Too many requests. Wait a minute and try again."}
```

The limiter is per process. Behind multiple workers, also enforce limits at the
edge (load balancer, Cloudflare, or your platform's gateway).

## Using it from the frontend

The Next.js app in `frontend/` calls this API directly. Set
`NEXT_PUBLIC_API_BASE_URL` (see `frontend/.env.example`) and start both apps:

```bash
# Terminal 1
cd backend
../.venv/bin/python -m uvicorn app.api.main:create_app --factory --port 8000

# Terminal 2
cd frontend
npm run dev
```

When `AUTH_DISABLED=false`, mint a token and send it as a bearer header:

```bash
cd backend
../.venv/bin/python scripts/mint_token.py --subject demo --role admin
```

The legacy Streamlit UI still works through
`backend/app/services/api_client.py`:

```bash
export INTERVIEW_BACKEND=api
export API_BASE_URL=http://localhost:8000
streamlit run legacy/streamlit/app.py
```

## Persistence model

| Table | Contents |
|---|---|
| `sessions` | One row per interview: status, JSON state, timestamps |
| `turns` | Normalized Q&A evidence, score, decision, rationale |
| `reports` | Cached scored report |

The canonical state is JSON, so a session can be resumed even if the process
restarts. `turns` exists so history and reporting can be queried without replaying
the state. On Supabase Postgres, `state` and `report` are stored as JSONB.

LangGraph checkpoints live separately: `LANGGRAPH_CHECKPOINT_DB` for SQLite, or
the same Supabase database when `LANGGRAPH_CHECKPOINT_BACKEND=postgres`. See
[`supabase-setup.md`](supabase-setup.md).
