# Legacy Streamlit UI (deprecated)

The primary UI is now the Next.js app in [`../../frontend`](../../frontend).
This entry point is kept temporarily so the old interface can be compared during
the migration.

The Streamlit code lives in `backend/app/ui/` because it shares the Python
service layer with the FastAPI backend. Only the launcher is here.

## Run

From the repository root:

```bash
streamlit run legacy/streamlit/app.py
```

Then open <http://localhost:8501>.

The backend must be importable; the launcher adds `backend/` to `sys.path`
automatically. Settings are still read from `backend/.env`.

## Modes

`INTERVIEW_BACKEND` in `backend/.env` still selects the legacy UI's data source:

| Value | Behaviour |
|---|---|
| `local` | In-process Python engine + SQLite |
| `n8n` | Calls n8n Cloud webhooks |
| `api` | Calls the FastAPI backend over HTTP |

## Removal

Delete this directory and `backend/app/ui/` once the Next.js interview flow
reaches feature parity. Nothing else in the backend depends on the Streamlit
modules.
