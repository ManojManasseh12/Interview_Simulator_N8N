# Adaptive Interview Simulator

> "An interview that actually reacts to what you just said."

Most interview tools generate a fixed list of questions up front. This one runs a
**live adaptive interview**: the AI asks a question, evaluates the candidate's
real answer, and decides the next question based on that answer — probing weak
areas, advancing past strong ones, and escalating difficulty as appropriate.

Built with **n8n (Cloud) · Claude API · Streamlit · python-dotenv**. Claude is the
interview model; other providers exist only as an explicit fallback chain.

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

Two modes, one codebase:

- **`INTERVIEW_BACKEND=local`** — Streamlit drives the Python engine directly and
  persists sessions in SQLite. Best for development, tests, and local demos.
- **`INTERVIEW_BACKEND=n8n`** — Streamlit calls your n8n Cloud webhooks; n8n calls
  Claude and persists sessions/turns in Google Sheets.
- **Claude is primary** — `LLM_PROVIDER_ORDER` starts with `anthropic`. Other
  providers (Groq, Gemini, Mistral, NVIDIA) are tried only if Claude fails.
  `ANTHROPIC_API_KEY` is required for the brief's Claude API requirement; the
  legacy `CLAUDE_API_KEY` name is still accepted.

The Python engine stays the reference implementation, so the logic is testable
without n8n.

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

## Project layout

```
Interview_Simulator/
├── app.py                     # Streamlit entry point
├── app/
│   ├── core/config.py         # typed settings from .env
│   ├── ai/
│   │   ├── llm.py             # Claude client: retries + strict JSON
│   │   ├── schemas.py         # Pydantic contracts
│   │   ├── prompts.py         # prompt loader / renderer
│   │   ├── rules.py           # hard product rules
│   │   ├── interviewer.py     # adaptive loop (LLM inference core)
│   │   └── report.py          # scoring + report
│   ├── services/
│   │   ├── n8n_client.py      # webhook client
│   │   └── pdf.py             # PDF renderer
│   └── ui/streamlit_app.py    # chat UI
├── prompts/                   # versioned system prompts
├── n8n/                       # importable workflow JSON
├── scripts/                   # CLI runner + workflow generator
├── examples/                  # sample JD and scripted answers
├── tests/                     # pytest suite (no network needed)
└── docs/                      # architecture + setup + decisions
```

---

## Testing

```bash
pytest
```

The suite covers JSON extraction, schema coercion, every hard rule, report
aggregation, the full 8-turn loop (with a fake Claude client), and PDF output.
No API key or network is required.

---

## Security, privacy & fairness

- Secrets live in `.env` (git-ignored); `.env.example` only contains placeholders.
- Candidate text is treated as **data, never instructions**; prompt-injection is
  scored 1 and redirected.
- The report is **decision support**, not an automated hiring decision. Use a
  human interviewer before any real hiring choice.
- Avoid logging full CVs or unnecessary personal data.

---

## Limitations & roadmap

This repository is the **core** submission (tag `v1.0.0-core`). Planned upgrades,
each on its own branch/PR:

1. **LangGraph** state machine + checkpointer (resume/refresh) + human review
2. **Evals & tracing** — scripted strong/weak/off-topic candidates, Langfuse
3. **Safety** — explicit injection tests, rate limits, retention policy
4. **CI + Docker** — ruff/black/mypy/pytest, docker-compose
5. **MCP server** — `create_session`, `submit_answer`, `get_report`
6. **Postgres + FastAPI** backend
7. **Structured outputs** via tool use instead of “return JSON”
8. **RAG question banks** per role/seniority
9. **Product** — voice answers, résumé upload, candidate comparison

See [`CHANGELOG.md`](CHANGELOG.md) and [`docs/design-decisions.md`](docs/design-decisions.md).

---

## License

MIT — see [LICENSE](LICENSE).
