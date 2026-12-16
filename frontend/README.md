# Frontend (Next.js)

The primary UI for Cuewise, an adaptive interview simulator. It talks to the
FastAPI backend in `../backend`.

## Stack

- Next.js 16 (App Router)
- React 19 + TypeScript
- Tailwind CSS 4

## Run locally

1. Start the backend (from the repository root):

   ```bash
   cd backend
   ../.venv/bin/python -m uvicorn app.api.main:create_app --factory --port 8000
   ```

2. Start the frontend:

   ```bash
   cd frontend
   cp .env.example .env.local
   npm install
   npm run dev
   ```

3. Open <http://localhost:3000>.

The backend must allow the frontend origin. The default
`CORS_ORIGINS` includes `http://localhost:3000`.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | `http://127.0.0.1:8000` | Backend origin used by browser code |
| `API_BASE_URL` | `http://127.0.0.1:8000` | Backend origin used by server components |

## Structure

```text
src/
├── app/
│   ├── layout.tsx        # shell, fonts, metadata
│   ├── page.tsx          # overview + backend health
│   ├── sessions/page.tsx # session list
│   └── globals.css
├── components/
│   └── site-header.tsx
└── lib/
    └── api.ts            # typed FastAPI client
```

## Scripts

```bash
npm run dev     # development server
npm run build   # production build
npm run start   # serve the production build
npm run lint    # ESLint
```

## Notes

- Server components call the backend directly; no CORS involved.
- Client components call `NEXT_PUBLIC_API_BASE_URL`, so CORS must include the
  frontend origin.
- The legacy Streamlit UI lives in `../legacy/streamlit/`.
