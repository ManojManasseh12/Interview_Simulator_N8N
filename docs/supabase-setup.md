# Supabase Postgres setup

The backend stores sessions, turns and reports in Supabase Postgres when
`DATABASE_URL` is set. SQLite remains the zero-config local default.

This mirrors the connection pattern used in `apifix-ai`: a Supabase **Session
pooler** URI with `sslmode=require`, and a one-time SQL schema run in the
Supabase SQL Editor.

---

## 1. Create the project

1. Create a project at <https://supabase.com>.
2. Wait for the database to finish provisioning.
3. Note the project reference and region.

---

## 2. Copy the connection string

In Supabase: **Project Settings → Database → Connection string**.

Choose **Session pooler** (port `5432`) for this backend. It works on networks
without IPv6 and keeps one session per pooled connection.

```text
postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require
```

Important:

- URL-encode special characters in the password:
  - `@` → `%40`
  - `#` → `%23`
  - `$` → `%24`
  - `/` → `%2F`
- Keep `sslmode=require`. Supabase rejects non-TLS connections.
- The direct connection (`db.<ref>.supabase.co:5432`) also works, but it is
  IPv6-only on many networks. Prefer the session pooler.

The backend rewrites `postgresql://` to `postgresql+psycopg://` automatically
because the project uses psycopg v3, not psycopg2.

---

## 3. Create the schema

Open **SQL Editor** in Supabase and run
[`backend/sql/schema.sql`](../backend/sql/schema.sql).

You can also skip this: the API calls SQLAlchemy `metadata.create_all` at
startup and creates any missing tables. Running the SQL file makes the schema
explicit and shows the tables in the Table Editor.

Tables:

| Table | Contents |
|---|---|
| `sessions` | One row per interview, canonical state as JSONB |
| `turns` | One row per answered question (normalized history) |
| `reports` | Final scored report as JSONB |

The script also enables Row Level Security with no policies, so the public
`anon`/`authenticated` keys cannot read interview data. The backend connects
directly as the `postgres` role, which bypasses RLS.

---

## 4. Configure the backend

Edit `backend/.env`:

```dotenv
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require

# Store LangGraph checkpoints in Supabase too.
# Leave as sqlite for a local-only demo.
LANGGRAPH_CHECKPOINT_BACKEND=postgres
```

`LANGGRAPH_CHECKPOINT_BACKEND=postgres` requires the
`langgraph-checkpoint-postgres` package, which is already in
`backend/requirements.txt`.

Never commit `backend/.env`; it is git-ignored.

---

## 5. Verify the connection

From the repository root:

```bash
cd backend
../.venv/bin/python scripts/check_supabase.py
```

Expected:

```text
database_url_configured = True
database                = aws-0-<region>.pooler.supabase.com:5432/postgres
checkpoint backend      = postgres
backend                 = postgres
sessions                = 0
turns                   = 0
reports                 = 0

Supabase connection OK.
```

The script masks the password and never prints it.

---

## 6. Start the API

```bash
cd backend
../.venv/bin/python -m uvicorn app.api.main:create_app --factory --port 8000
```

Check the health endpoint:

```bash
curl -s http://127.0.0.1:8000/api/health
```

It should now report:

```json
{"ok": true, "database": "supabase", "checkpoint": "postgres", ...}
```

Create a session from the Next.js app or the API docs and the row appears in
the Supabase **Table Editor** under `public.sessions`.

---

## 7. Moving existing SQLite data

The two stores share the same logical schema, but there is no automatic
migration. For a demo, the simplest path is to start fresh in Supabase and
create new interviews. Existing SQLite sessions stay in
`backend/data/interviews.sqlite`.

If you need to move rows, export from SQLite and insert into Supabase with the
same column names. JSON columns (`state`, `report`) must be valid JSONB.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `ModuleNotFoundError: psycopg2` | You set the URL directly in code; use `Settings.database_url_effective` or the `DATABASE_URL` env var, which rewrites the driver. |
| `password authentication failed` | URL-encode `@`, `#`, `$` in the password and reset it in Supabase if needed. |
| `server closed the connection unexpectedly` | Use the Session pooler (5432), not the transaction pooler, or keep `pool_pre_ping`/`pool_recycle` enabled (default). |
| Connection times out | The project may be paused; open the Supabase dashboard to resume it. |
| `relation "sessions" does not exist` | Run `backend/sql/schema.sql`, or let the API start once so `create_all` runs. |
| Health still says `sqlite` | `DATABASE_URL` is empty or still contains a placeholder such as `<ref>`. |

---

## Notes

- Transactions and JSON work the same as local Postgres. `JSON` columns become
  `JSONB` on Postgres automatically.
- The rate limiter and JWT auth are unchanged.
- Supabase Auth is **not** required; the backend keeps its own JWT roles. You
  can adopt Supabase Auth later without changing the database tables.
