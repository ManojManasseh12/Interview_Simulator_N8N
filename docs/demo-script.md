# Demo recording script

The submission needs two recorded runs, not just the worst case:

1. **Strong run** — strong answers on all five competencies; shows `advance`,
   `escalate`, full coverage and a `Hire` / `Strong hire` report.
2. **Mixed run** — good and weak answers; shows the adaptive branch and a
   `Maybe` / `Hire` report.

Record both in reviewer mode, then switch to candidate preview once to show that
assessment mode hides scores.

## Before recording

- Anthropic credit is topped up (`ANTHROPIC_API_KEY` in `backend/.env`).
  Fallback providers are not a substitute for the demo.
- Backend: `cd backend && ../.venv/bin/python -m uvicorn app.api.main:create_app --factory --reload --port 8000`
- Frontend: `cd frontend && npm run dev`
- Open http://127.0.0.1:3000, sign in as a manager, and create an interview.
- Check `curl -s http://127.0.0.1:8000/api/health` reports `ok: true`.

Use a job description that names the five areas so the setup model picks them:

> Design REST APIs, model data in PostgreSQL, debug production incidents, deploy
> services on Kubernetes, and communicate technical decisions to stakeholders.

Suggested title: **Senior Backend Engineer**, seniority **senior**.

## Run A — strong candidate (target: Hire / Strong hire)

Answer in full sentences with a concrete example, a trade-off and a result. Keep
each answer to 60–120 words. If the interviewer probes, use the spare answer.

| Turn | Competency | Answer outline |
|---|---|---|
| 1 | API design | Token bucket in Redis, per-tenant keys, atomic Lua script; mention the race between read and decrement, and why a fixed window is cheaper but bursty. |
| 2 | Databases | Composite index on `(tenant_id, created_at)`, read the query plan, avoid `SELECT *`; mention partition pruning and replication lag for reporting queries. |
| 3 | Debugging | Start from metrics and traces, compare the deploy marker, bisect with a feature flag, add a regression test; mention one incident where a connection-pool leak looked like slow queries. |
| 4 | Deployment | Canary at 5%, health checks, automatic rollback, backward-compatible migrations; explain why expand/contract beats a big-bang migration. |
| 5 | Communication | Blameless post-mortem, a one-page incident summary for stakeholders, and a written decision record with options and trade-offs. |
| 6+ | Follow-ups | Idempotency keys for retries; shard by tenant and cache hot reads; how you would load-test the limiter; a time you disagreed with a product decision. |

Expected on screen:

- `Turn X of about 10` progress bar and the sticky competency checklist filling in.
- At least one **Advance** after a strong answer, then **Escalate** once coverage
  is complete.
- Feedback appears **above** the next question.
- All five chips show a score and the report says `5 of 5 competencies assessed`.
- Recommendation badge **Hire** or **Strong hire** with cited strengths/gaps.
- PDF: header band, coloured recommendation chip, `Page 1 of N`, model name,
  Debian/DejaVu text (no `Decision.probe`, no `trade?offs`).

## Run B — mixed candidate (target: Maybe / Hire)

Same setup. Keep the weak answers on-topic but shallow so they score 2 instead of
ending early as non-answers.

| Turn | Competency | Answer outline |
|---|---|---|
| 1 | API design | Strong: token bucket, per-tenant limits, one trade-off. |
| 2 | Databases | Strong: index + query plan + partition pruning. |
| 3 | Debugging | Weak: “I would add more logs and look at the dashboard.” |
| 4 | Deployment | Weak: “We deploy with CI and roll back if it breaks.” |
| 5 | Communication | Strong: stakeholder update, written summary, blameless review. |
| 6+ | Follow-ups | One strong follow-up and one “I haven’t handled that at scale” answer. |

Expected: a mix of **Advance**, **Probe** and **Escalate**; scores vary by
competency; recommendation **Maybe** (or **Hire** if the follow-ups are strong).
Point out that the weak areas still appear as evidence quotes rather than being
quietly dropped.

## Optional third clip — candidate assessment mode

On the completed or in-progress screen, click **Preview candidate view**:

- score and decision badges disappear;
- the why-note, strengths and gaps stay as coaching feedback;
- the report/PDF action is replaced by “the hiring team will review it”.

Switch back to **Reviewer** for the report walkthrough.

## What to say on the recording

1. “The scheduler reserves turns for coverage, so all five competencies are
   asked even if the candidate is weak.”
2. “The model only suggests the next competency; code validates it and rewrites
   the question if the label drifts or the question repeats.”
3. “A non-answer is scored 1 and moves on; three in a row end early as
   inconclusive instead of asking ten times.”
4. “The report only cites evidence from the transcript, and marks unassessed
   competencies instead of calling the result final.”

## Files

Name the recordings `demo-strong.mp4` and `demo-mixed.mp4`, and keep them out of
git if they are large. Link them from the submission notes.
