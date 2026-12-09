# n8n Cloud setup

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

## 7. Import checklist

- [ ] Anthropic HTTP Header Auth credential created
- [ ] `sessions` and `turns` tabs with exact headers
- [ ] Workflow A imported, credential + sheet selected, **active**
- [ ] Workflow B imported, credential + sheet selected, **active**
- [ ] `backend/.env` has `INTERVIEW_BACKEND=n8n` and `N8N_BASE_URL`
- [ ] Form submission creates a row and shows the candidate link
- [ ] `?session=INT-...` loads in the Next.js app or legacy Streamlit
- [ ] An answer produces a row in `turns` and a next question
- [ ] Turn 8+ returns `interview_complete: true`

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| 404 on webhook | Workflow not activated, or Test vs Production URL |
| `Could not load session` | No row with that `session_id`; check the `sessions` tab |
| `Claude did not return JSON` | Check the Anthropic credential and credit; inspect the execution |
| Google Sheets auth error | Re-select the spreadsheet in the node and re-authorize |
| Form link points at localhost | Edit the `Interview ready` node message for your deployment URL |
