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
| `NEXT_PUBLIC_SUPABASE_AUTH_URL` | unset | Supabase project URL; enables the sign-in screen |
| `NEXT_PUBLIC_SUPABASE_AUTH_ANON_KEY` | unset | Supabase anon key (public, ships in the bundle) |
| `NEXT_PUBLIC_VOICE_ENABLED` | `true` | Set to `false` to hide the voice controls |

`NEXT_PUBLIC_*` values are inlined at build time, so they must be set before
`npm run build` / `npm run deploy`; changing them later requires a rebuild.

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

## Deploy (Cloudflare Workers)

The app is server-rendered, so it ships as a Worker via
`@opennextjs/cloudflare`, not as a static Cloudflare Pages upload. The worker
name in `wrangler.jsonc` (`cuewise`) determines the `*.workers.dev` host.

1. Export the production values (or put them in `.env.production`):

   ```bash
   export NEXT_PUBLIC_API_BASE_URL=https://<api-host>
   export NEXT_PUBLIC_SUPABASE_AUTH_URL=https://<project-ref>.supabase.co
   export NEXT_PUBLIC_SUPABASE_AUTH_ANON_KEY=<anon-key>
   ```

2. Build and deploy:

   ```bash
   npm run deploy   # opennextjs-cloudflare build && deploy
   ```

3. Smoke-test the printed `*.workers.dev` URL before sharing it, then set the
   backend `FRONTEND_BASE_URL` and `CORS_ORIGINS` to that origin and add
   `<origin>/auth/confirm` to the Supabase redirect URLs.

A custom domain can be attached in the dashboard under
Workers & Pages → `cuewise` → Settings → Domains & Routes.

`Cache Components` is disabled in `next.config.ts` on purpose: the Workers
runtime does not support it yet and requests hang (see
opennextjs-cloudflare#1318).

## Notes

- Server components call the backend directly; no CORS involved.
- Client components call `NEXT_PUBLIC_API_BASE_URL`, so CORS must include the
  frontend origin.
- The legacy Streamlit UI lives in `../legacy/streamlit/`.
