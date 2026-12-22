# n8n Cloud setup

> **Provider note:** The legacy Workflow A/B JSON in `backend/n8n/` uses an
> Anthropic HTTP credential as one working example. Claude is **not** mandatory:
> replace that node with any supported LLM provider (Groq, Gemini, Mistral) or
> point the workflows at your own backend. The live invite/completion workflows
> call the FastAPI backend, which selects providers via `LLM_PROVIDER_ORDER`.

This guide connects the Streamlit app to the two imported workflows. The Python
engine works without n8n; this path is what satisfies the brief’s n8n Form
Trigger requirement.

---

## 1. Create the Anthropic credential

In n8n: **Credentials → New → HTTP Header Auth**

| Field | Value |
|---|---|
| Name | `Anthropic API` |
| Header Name | `x-api-key` |
| Header Value | your `sk-ant-...` key |

The workflows add `anthropic-version: 2023-06-01` as a normal header.

---

## 2. Create the Google Sheet

Create one spreadsheet with two tabs.

**`sessions`**

| session_id | job_title | job_description | seniority | candidate_name | competencies | first_question | status | created_at |
|---|---|---|---|---|---|---|---|---|

**`turns`**

| session_id | turn_number | competency | question | answer | score | decision | off_topic | why_note |
|---|---|---|---|---|---|---|---|---|

Keep the headers exactly as shown (lowercase, underscores). Copy the spreadsheet
ID from its URL: `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`.

---

## 3. Import Workflow A (setup)

1. In n8n: **Workflows → Import from File** → `backend/n8n/workflow_a_setup.json`.
2. Open **Claude: extract competencies** → select the `Anthropic API` credential.
3. Open **Append session** → select your spreadsheet and the `sessions` tab.
4. Open **Read session by id** → select the same spreadsheet/tab.
5. **Save** and **Activate** the workflow.

The form is now reachable at:

```
https://YOUR-INSTANCE.app.n8n.cloud/form/interview-setup
```

Workflow A also exposes a production webhook used by Streamlit:

```
GET https://YOUR-INSTANCE.app.n8n.cloud/webhook/interview-session?session_id=INT-XXXXXX
```

---

## 4. Import Workflow B (turn)

1. **Import from File** → `backend/n8n/workflow_b_turn.json`.
2. Select the Anthropic credential on **Claude: evaluate answer**.
3. Open **Read session by id** → your spreadsheet, `sessions` tab.
4. Open **Append turn** → your spreadsheet, `turns` tab.
5. **Save** and **Activate**.

Production webhook:

```
POST https://YOUR-INSTANCE.app.n8n.cloud/webhook/interview-turn
```

> Use the **Production** URL, not the Test URL. Activate the workflow before
> demoing, or the webhook returns 404.

---

## 5. Configure the app

In `backend/.env`:

```dotenv
INTERVIEW_BACKEND=n8n
N8N_BASE_URL=https://YOUR-INSTANCE.app.n8n.cloud
ANTHROPIC_API_KEY=sk-ant-...
```

The Next.js frontend talks to the FastAPI backend, so `INTERVIEW_BACKEND` only
affects the legacy Streamlit UI. To use the n8n path end-to-end, restart the
legacy UI:

```bash
streamlit run legacy/streamlit/app.py
```

It now shows a **Load an interview** screen. Opening a link like
`http://localhost:8501/?session=INT-AB12CD` fetches the session from n8n and
starts the interview. Each answer is sent to Workflow B.

---

## 6. Smoke-test the webhooks

Fetch a session (replace the id with one created by the form):

```bash
curl "https://YOUR-INSTANCE.app.n8n.cloud/webhook/interview-session?session_id=INT-AB12CD"
```

Send one turn:

```bash
curl -X POST "https://YOUR-INSTANCE.app.n8n.cloud/webhook/interview-turn" \
  -H "Content-Type: application/json" \
  -d '{
    "session_id": "INT-AB12CD",
    "turn_number": 1,
    "current_question": "How would you design rate limiting?",
    "current_competency": "API design",
    "history": [],
    "candidate_answer": "I would use a counter in memory."
  }'
```

Expected response shape:

```json
{
  "session_id": "INT-AB12CD",
  "turn_number": 1,
  "competency": "API design",
  "score": 2,
  "decision": "probe",
  "off_topic": false,
  "why_note": "You mentioned a counter but not how it behaves across servers.",
  "next_question": "How would that counter work across multiple servers?",
  "interview_complete": false
}
```

---

## 8. Invite workflow (FastAPI + Supabase)

This is the production-shaped path: **Supabase owns the data**, n8n owns the
form and the email. It replaces the Google Sheets session store for inviting
candidates.

### 8.1 n8n → FastAPI

Add these nodes to a new workflow:

1. **On form submission** — fields: `job_title`, `job_description`,
   `seniority`, `candidate_name`, `candidate_email`.
2. **HTTP Request**
   - Method: `POST`
   - URL: `http://YOUR_API_HOST/api/invites` (or the deployed backend)
   - Authentication: **Header Auth** credential with name `X-Service-Token`
     and the value of `SERVICE_API_TOKEN` from `backend/.env`
   - Body (JSON): the form fields.
   - Response: `session_id`, `status`, `candidate_email`, `invite_url`,
     `expires_at`.
3. **Gmail** (or Send Email) — to the candidate:
   - Subject: `Cuewise: your interview for {{ $json.job_title }}`
   - Body: a short note branded **Cuewise — Interviews that listen**, including
     `{{ $json.invite_url }}` and the expiry date.
4. **Respond to Webhook / Form ending** — show the hiring manager the
   `session_id` and invite URL.

Quick check without n8n:

```bash
curl -X POST http://127.0.0.1:8000/api/invites \
  -H "Content-Type: application/json" \
  -H "X-Service-Token: $SERVICE_API_TOKEN" \
  -d '{
    "job_title": "Backend Engineer",
    "job_description": "Design APIs and model data in PostgreSQL.",
    "seniority": "mid",
    "candidate_name": "Ada Lovelace",
    "candidate_email": "ada@example.com"
  }'
```

The response contains the `invite_url`. The candidate signs in with the
Supabase magic link, fills the profile, and the interview starts. Invite
creation does not call the LLM, so it works even when the LLM is unavailable.

### 8.2 Completion → hiring manager

The backend posts to the n8n webhook when an invited interview finishes:

```
POST https://YOUR-INSTANCE.app.n8n.cloud/webhook/interview-complete
```

Payload:

```json
{
  "session_id": "INT-AB12CD",
  "job_title": "Backend Engineer",
  "candidate_name": "Ada Lovelace",
  "candidate_email": "ada@example.com",
  "report_url": "http://localhost:3000/interviews/INT-AB12CD"
}
```

Configure the workflow with a **Webhook** trigger and a **Gmail** node to the
hiring manager. Send it from Cuewise with a subject like
`Cuewise report ready: {{ $json.job_title }}`. The payload deliberately excludes
scores and answers; the manager opens the authenticated report instead. If n8n
is unreachable the failure is logged and the candidate's answer still succeeds.

> Set `N8N_BASE_URL` and `N8N_NOTIFY_WEBHOOK_PATH` in `backend/.env` to enable
> the completion call. With `N8N_BASE_URL` empty, it is a no-op.

---

## 9. Import checklist (invite path)

- [ ] `SERVICE_API_TOKEN` set in `backend/.env` and in the n8n Header Auth credential
- [ ] `ADMIN_EMAILS` contains the hiring manager's Supabase email
- [ ] Supabase **URL Configuration** allow-lists `http://localhost:3000/auth/confirm`
- [ ] Supabase email provider enabled (magic link); custom SMTP for real traffic
- [ ] `FRONTEND_BASE_URL` matches the deployed frontend origin
- [ ] Form submission returns an `invite_url` and the candidate receives it
- [ ] Candidate signs in, fills the profile, and sees the first question
- [ ] Completing the interview triggers the `interview-complete` webhook once

---


## Troubleshooting

| Symptom | Fix |
|---|---|
| 404 on webhook | Workflow not activated, or Test vs Production URL |
| `Could not load session` | No row with that `session_id`; check the `sessions` tab |
| `Claude did not return JSON` | Check the Anthropic credential and credit; inspect the execution |
| Google Sheets auth error | Re-select the spreadsheet in the node and re-authorize |
| Form link points at localhost | Edit the `Interview ready` node message for your deployment URL |
