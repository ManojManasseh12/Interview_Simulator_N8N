# Voice implementation report

## Scope

Voice is an input and output layer only. Audio becomes the same `answer` string
the candidate already edits, and submission remains the manual
`POST /api/sessions/{id}/answers` call. Scoring, scheduling, probes, early end,
reports, and PDFs are untouched.

TTS is optional and local to the browser. STT can use a live WebSocket, a
server-side upload, or the browser Web Speech API. If voice is unavailable or
fails, typing still works.

## Design

### Backend

- `POST /api/sessions/{id}/transcribe` accepts a short clip and returns
  `{text, provider}`. It enforces authentication, session ownership, a content
  type allowlist, and size/duration limits.
- `POST /api/sessions/{id}/voice-ticket` mints a single-use ticket (30 s TTL)
  for the live socket.
- `WS /ws/voice` authenticates with the ticket as its first message, validates
  `Origin`, and replies `ready` before opening the provider. The relay forwards
  PCM16 frames to Deepgram and emits only `partial`, `final`, `error`, and
  `done` events.
- Provider keys never leave the server, provider payloads are not forwarded,
  and audio is never logged or stored.
- Limits: frame size, recording duration, idle timeout, one socket per session,
  and a per-worker concurrent-socket cap. Close codes distinguish bad/expired
  ticket (`4401`), bad Origin (`4403`), session busy (`4409`), worker capacity
  (`4429`), and provider unavailable (`1011`).

### Frontend

- `useTts` handles read-aloud, voice and speed persistence, preview, and mute.
- `useStt` selects a transport from `/api/health`: stream, then server, then
  browser. Explicit `browser` mode disables every server path; explicit
  `server` mode still allows streaming.
- `useVoice` composes both hooks; `voice-logic` holds the pure helpers.
- `QuestionToolbar` and `VoiceAnswerInput` keep the interview page small.
- Consent names the provider that actually receives audio for the active mode
  and states that the app stores no audio while the provider's own retention
  policy still applies.
- Starting the microphone cancels read-aloud. Editing is locked only during
  live streaming; final browser/server transcripts append without overwriting
  typed text.

## Hardening

- WebSocket `Origin` allowlist (missing Origin allowed only for non-browser
  clients that still present a valid ticket).
- Ticket sent in the first frame, never a query string.
- `ready` handshake before provider audio.
- Global per-worker socket cap plus the existing per-session guard.
- Batch upload limits and one-attempt-per-provider fallback.
- Rate limiting reuses the existing per-caller middleware.
- Honest health output: capability flags, limits, and provider *names* only.

## Tests

- Backend: voice batch and streaming suites use fake providers; no network in
  CI. They cover auth, ownership, Origin, first-message auth, `ready`, ticket
  reuse/expiry, frame and duration caps, idle timeout, session/worker limits,
  sanitized errors, and clean shutdown.
- Frontend: Vitest + jsdom. Pure-logic tests cover provider naming, voice-list
  pruning, error mapping, and recorder MIME; hook tests cover preference
  persistence and the stream → server → browser order.

## Cost and operations

- Browser TTS is free but uses the voices installed on the device. It is not a
  server-side, zero-cost guarantee: quality and availability vary by OS and
  browser, and there is no project-hosted TTS.
- Batch STT uses the configured provider and is billed by that provider. The
  existing Groq key is reused; OpenAI and Deepgram are optional.
- Streaming is off by default (`VOICE_STREAM_ENABLED=false`) and requires a
  Deepgram key.
- Tickets and socket guards are in-process. A multi-worker deployment needs a
  shared store (Redis or equivalent) so any worker can validate tickets and see
  active sessions. Single-worker deployments do not require Redis.
- There is no automatic reconnect. A dropped socket shows a clear, friendly
  error and typing remains available; the candidate retries manually.

## QA status

- Real Groq batch transcription was exercised with a generated speech clip:
  520 ms latency, transcript accurate apart from technical terms spoken oddly
  by the synthesizer.
- Real Deepgram live streaming was exercised end-to-end through `WS /ws/voice`:
  `ready` → partials → cumulative finals → `done`, with no errors and a
  ~500 ms final flush after stop.
- The Chromium microphone path was exercised with a synthetic device: consent
  gate, live socket frames, transcript insertion, and the streaming edit lock
  all passed with no console or page errors.
- Real Firefox/Chrome devices, permission denial, and headphones/speakers are
  still pending and are tracked in `docs/voice-plan.md`.
- The feature should not be described as finished until those device checks are
  recorded.
