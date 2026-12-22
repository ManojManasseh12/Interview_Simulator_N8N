# Architecture

## Components

| Component | Responsibility |
|---|---|
| `backend/app/core/config.py` | Typed settings from environment / `.env` |
| `backend/app/ai/llm.py` | Pluggable LLM transport: retries, timeout, strict JSON extraction, one repair retry |
| `backend/app/ai/schemas.py` | Pydantic contracts for setup, turns, state, report |
| `backend/app/ai/prompts.py` | Loads and renders the versioned prompt templates |
| `backend/app/ai/rules.py` | Hard product rules applied after the LLM’s judgment |
| `backend/app/ai/interviewer.py` | The adaptive loop (LLM-inference core) |
| `backend/app/ai/report.py` | Deterministic scoring + LLM-written summary (heuristic fallback) |
| `backend/app/services/pdf.py` | PDF rendering with fpdf2 |
| `backend/app/services/n8n_client.py` | Typed webhook client for n8n Cloud |
| `backend/app/ui/streamlit_app.py` | Legacy Streamlit chat UI (deprecated) |
| `frontend/src/app/` | Next.js App Router pages (overview, sessions) |
| `frontend/src/lib/api.ts` | Typed FastAPI client used by the Next.js app |
| `backend/n8n/workflow_a_setup.json` | Form Trigger → competencies → session store |
| `backend/n8n/workflow_b_turn.json` | Turn webhook → evaluate → rules → next question |

## Setup flow (Workflow A)

```
Form Trigger
   │  job title, JD, seniority, candidate name
   ▼
Build setup request (Code) ── session id + LLM payload 
   ▼
LLM provider: extract competencies (HTTP)
   ▼
Parse setup response (Code)
   ▼
Append session (Google Sheets)
   ▼
Form completion (candidate link ?session=ID)
```

A second entry point, `GET /webhook/interview-session?session_id=…`, reads the
row back and returns the session JSON so a UI can start the interview.

## Turn flow (Workflow B)

```
POST /webhook/interview-turn
   │  {session_id, turn_number, current_question, current_competency,
   │   history, candidate_answer}
   ▼
Read session by id (Google Sheets)
   ▼
Build turn request (Code)  ── scores, coverage, probe count, prompt
   ▼
LLM provider: evaluate answer (HTTP)
   ▼
Parse and apply rules (Code) ── min turns, coverage, probe cap, off-topic
   ▼
Append turn (Google Sheets)
   ▼
Respond to Webhook
   │  {score, decision, off_topic, why_note, next_question, interview_complete}
```

## Local turn flow (Python engine)

`InterviewEngine.submit_answer` performs the same sequence in-process:

1. Render the per-turn prompt with the real history and latest answer.
2. Call the configured LLM provider and validate the result against `TurnResult`.
3. Apply `apply_rules` (code overrides).
4. Append a `TurnLogEntry` to `InterviewState.history`.
5. Set the next question, or mark the interview complete.

This is why the logic is testable with a fake client and no n8n instance.

## State model

```python
InterviewState
├── session: SessionSetup          # id, title, seniority, competencies, first_question
├── current_question: str          # the question awaiting an answer
├── current_competency: str        # best-known competency under test
├── history: list[TurnLogEntry]    # every completed turn
└── completed: bool
```

Derived helpers on the state: `scores_by_competency`, `asked_competencies`,
`untouched_competencies`, `probes_on`, `turn_number`.

## Division of responsibility

- **LLM provider (judgment):** score against the rubric, choose the decision, write the
  question and the why-note, detect off-topic answers. `LLM_PROVIDER_ORDER`
  selects which configured provider serves the request; no single vendor is
  mandatory.
- **Code (guarantees):** turn bounds, coverage, probe cap, off-topic enforcement,
  safe defaults for malformed output, deterministic report maths.

## Failure handling

| Failure | Handling |
|---|---|
| Transient LLM provider error | Exponential-backoff retry in `llm.py`, then next configured provider |
| Invalid JSON | One repair retry, then a typed `LLMError` |
| Missing `next_question` | Safe fallback question in `rules.py` |
| Unknown competency name | Mapped to a tracked competency |
| LLM summary fails | Deterministic heuristic report |
| n8n unavailable | `N8NError` surfaced as a friendly UI message |
