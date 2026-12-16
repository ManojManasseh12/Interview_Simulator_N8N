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
| `profiles` | Mirrored Supabase users (email, provider, first/last seen) |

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

## 8. Enable Supabase Auth

Auth is optional and mirrors the `apifix-ai` pattern: the frontend signs users
in with Supabase, and the backend verifies the issued JWT against the project's
public JWKS. The backend never sees passwords.

### 8.1 Create a user

Keep **Confirm email** enabled under **Authentication → Providers → Email** for
any real or shared deployment. The backend trusts the verified email to decide
which invited session a candidate may open; without confirmation, someone could
sign up with another person's invited address and read that interview.

For a disposable local demo only, you can turn **Confirm email** off so
**Authentication → Users → Add user** returns a session immediately.

### 8.2 Configure the backend

In `backend/.env`:

```dotenv
SUPABASE_AUTH_URL=https://<project-ref>.supabase.co
SUPABASE_AUTH_JWKS_URL=https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json
# Public anon key; also goes in frontend/.env.local below.
SUPABASE_AUTH_ANON_KEY=<anon-key>
# Hiring managers (comma-separated). Everyone else is a candidate.
ADMIN_EMAILS=you@example.com
# Shared secret for n8n → POST /api/invites (generate a long random value).
SERVICE_API_TOKEN=<long-random-secret>
FRONTEND_BASE_URL=http://localhost:3000
INVITE_EXPIRY_DAYS=7
```

Setting `SUPABASE_AUTH_JWKS_URL` switches protected routes into verified mode,
even if `AUTH_DISABLED=true`. Remove the URL to return to local
`AUTH_DISABLED` / HS256 tokens.

Restart the API and check:

```bash
curl -s http://127.0.0.1:8000/api/health
```

```json
{"ok": true, "database": "supabase", "auth": "supabase", ...}
```

Requests without a bearer token now return `401`. Roles are resolved from the
signed `app_metadata.role` claim when present; otherwise an email in
`ADMIN_EMAILS` is a hiring manager and **every other verified user is a
candidate**. A candidate may only open the session whose `candidate_email`
matches their verified login. Their account is mirrored into `public.profiles`
on first request.

### 8.3 Configure the frontend

In `frontend/.env.local`:

```dotenv
NEXT_PUBLIC_SUPABASE_AUTH_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_AUTH_ANON_KEY=<anon-key>
```

Restart `npm run dev`. The app now shows a login screen; after sign-in it sends
`Authorization: Bearer <token>` to the API, and the header shows the email and a
**Sign out** button. Candidates can use **Email me a sign-in link** instead of a
password. With these variables unset the UI is unchanged and the local backend
stays open.

### 8.4 Email sign-in links (candidates)

Add both URLs under Supabase → **Authentication → URL Configuration → Redirect
URLs**:

```
http://localhost:3000/auth/confirm
https://your-app.example.com/auth/confirm
```

The frontend handles all three Supabase link shapes on that page (`?code=`,
`?token_hash=&type=`, and `#access_token=`). For production, configure custom
SMTP under **Authentication → SMTP**; the built-in sender is heavily rate
limited.

### 8.5 Google sign-in (optional)

Supabase → **Authentication → Providers → Google**, then add your app origin
(`http://localhost:3000`) under **Authentication → URL Configuration → Redirect
URLs**. The login screen's **Continue with Google** button uses that redirect.

> The anon key is public by design. Never put the `service_role` key in either
> `.env` file or the browser bundle.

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
| Every API call returns `401` | Set `SUPABASE_AUTH_JWKS_URL` in `backend/.env` and restart; confirm the token is being sent (`Authorization: Bearer …`). |
| Login works but API says `401 Invalid or expired token` | `SUPABASE_AUTH_URL` / JWKS must belong to the same project as the anon key. Check the issuer is `https://<ref>.supabase.co/auth/v1`. |
| Frontend never shows the login screen | `NEXT_PUBLIC_SUPABASE_AUTH_URL` and `NEXT_PUBLIC_SUPABASE_AUTH_ANON_KEY` must be in `frontend/.env.local`; restart `npm run dev`. |
| `profiles` stays empty | Profile mirroring only runs with `DATABASE_URL` set; local SQLite skips it. |

---

## Notes

- Transactions and JSON work the same as local Postgres. `JSON` columns become
  `JSONB` on Postgres automatically.
- Without Supabase Auth, the rate limiter and local HS256 JWT roles are
  unchanged. With `SUPABASE_AUTH_JWKS_URL` set, roles come from
  `app_metadata.role` or `ADMIN_EMAILS`; unlisted verified users are candidates.
- Supabase Auth is **optional**; the database tables work with either mode.
