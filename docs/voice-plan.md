# Voice integration plan (Plan B)

Status: Stage 1 streaming voice is implemented behind
`VOICE_STREAM_ENABLED=false`. Backend transcription, configured-provider
fallback, the browser voice hook, question text-to-speech, microphone controls,
consent, and editable transcript review are implemented. Real Groq batch, real
Deepgram live streaming, and the Chromium microphone path have been exercised
(results below). Real Firefox/Chrome devices, permission denial, and audio
routing still need manual QA before the feature is called done. The interview
engine, scoring, scheduling, report, and PDF remain unchanged.

The checklist below records the original plan; inspect the current sources
before treating an item as outstanding. Provider keys are optional and the
backend attempts each configured provider once in `VOICE_PROVIDER_ORDER`.

## Stage 1 — live streaming speech-to-text (implemented)

Goal: replace (or precede) push-to-talk upload with live partial transcripts,
while keeping submission manual and keeping the existing answer/scoring path
untouched.

### Provider findings (checked against current docs, not memory)

| Item | Deepgram live streaming — chosen | ElevenLabs Scribe Realtime — alternative |
|---|---|---|
| WebSocket URL | `wss://api.deepgram.com/v1/listen` | `wss://api.elevenlabs.io/v1/speech-to-text/realtime` |
| Auth | `Authorization: Token <DEEPGRAM_API_KEY>` request header | `xi-api-key` header, or a short-lived `token` query parameter |
| Raw audio | `encoding=linear16&sample_rate=16000&channels=1` (PCM16, mono) | `audio_format=pcm_16000` (PCM16, mono) |
| Client → provider | Binary audio frames plus JSON control frames | JSON `input_audio_chunk` messages with base64 audio |
| Interim results | `Results` events with `is_final=false`; `channel.alternatives[0].transcript` | `partial_transcript` |
| Final results | `Results` with `is_final=true` / `speech_final=true` | `committed_transcript` |
| Pause detection | `endpointing=<ms>` and `utterance_end_ms=<ms>`; `vad_events=true` | VAD-based or manual commit |
| Keepalive | Send `{"type":"KeepAlive"}` text frame every 3–5 s during silence | Keep the socket active; reconnect on close |
| Finish | `{"type":"Finalize"}` to flush, then `{"type":"CloseStream"}` | Commit the final chunk, then close |

Deepgram was chosen because the backend already has a `DEEPGRAM_API_KEY`
setting, it accepts raw PCM16 frames with no base64 expansion, and its control
messages make graceful finalize/close straightforward. ElevenLabs remains a
viable provider for a later adapter; the relay's provider-neutral
`VoiceEvent`/`StreamingSession` interfaces keep that change small.

### Backend

- `POST /api/sessions/{session_id}/voice-ticket` uses the same normal auth and
  `require_session_access` ownership check as other session routes. It returns a
  single-use ticket plus `sample_rate`, `max_seconds`, and `max_frame_bytes`.
  Tickets expire after `VOICE_TICKET_TTL_SECONDS` (default 30 s), and the
  endpoint is covered by the existing per-caller rate limiter.
- `WS /ws/voice` is at the root, not under `/api`. The handshake carries no
  secret: the ticket arrives as the first message,
  `{"type":"auth","ticket":"…"}`, within
  `VOICE_STREAM_AUTH_TIMEOUT_SECONDS` (default 5 s), so it never appears in a
  URL, proxy log, or browser history. The ticket is consumed atomically; used,
  unknown, expired, or missing tickets close with `4401`.
- `Origin` is validated before the ticket is consumed. A browser cannot forge
  it, so a mismatched value closes with `4403` and does not burn the ticket.
  A missing `Origin` is allowed for CLI and test clients, which still need a
  valid ticket.
- Once admitted the server sends `{"type":"ready"}` before any provider audio,
  so the client knows it may start streaming.
- The relay sends `{type: "partial" | "final" | "error" | "done", text}` JSON.
  Partial and final text are the full transcript so far, so the browser can
  replace the answer box as speech evolves.
- Guards: one active socket per session (`4409`); a per-worker cap on
  simultaneous sockets (`4429`, `VOICE_STREAM_MAX_CONCURRENT`, default 50,
  0 = unlimited); max frame size; max recording duration (PCM16 mono bytes vs
  `VOICE_STREAM_MAX_SECONDS`); idle timeout; and graceful upstream shutdown
  when either side closes. A client text frame `{"type":"stop"}` finalizes the
  provider, waits up to `VOICE_STREAM_FINALIZE_TIMEOUT_SECONDS`, then sends
  `done`.
- Provider keys and provider error payloads never reach the browser. All
  upstream failures map to one friendly message; audio is never logged.
- `/api/health` exposes `voice.streaming.enabled`, numeric limits, and the
  *names* of the configured STT providers (for an accurate consent notice).
  Keys are never included, and the list is empty in `browser` mode.
- New config (see `backend/.env.example`): `VOICE_STREAM_ENABLED`,
  `VOICE_STREAM_PROVIDER=deepgram`, `VOICE_STREAM_SAMPLE_RATE`,
  `VOICE_STREAM_MAX_SECONDS`, `VOICE_STREAM_MAX_FRAME_BYTES`,
  `VOICE_STREAM_IDLE_TIMEOUT_SECONDS`,
  `VOICE_STREAM_FINALIZE_TIMEOUT_SECONDS`, `VOICE_STREAM_MAX_CONCURRENT`,
  `VOICE_STREAM_AUTH_TIMEOUT_SECONDS`, `VOICE_TICKET_TTL_SECONDS`,
  `DEEPGRAM_STREAM_MODEL`, `DEEPGRAM_STREAM_ENDPOINTING_MS`,
  `DEEPGRAM_STREAM_UTTERANCE_END_MS`, and `DEEPGRAM_STREAM_KEEPALIVE_SECONDS`.

Provider choice is feature-flagged: with `VOICE_STREAM_ENABLED=false` the
existing upload/transcribe path and typing remain exactly as before.

### Frontend

- `frontend/public/pcm16-worklet.js` captures at the AudioContext rate, mixes
  to mono, resamples with linear interpolation to the ticket's rate, and posts
  ~100 ms PCM16 chunks. The hook sends each chunk as one binary frame.
- `useVoice` composes `useTts` and `useStt`; `voice-logic` holds the pure
  helpers. `useStt` prefers `/ws/voice` when health reports streaming, then a
  server provider, then browser Web Speech (explicit `browser` mode disables
  every server path). `useTts` owns read-aloud.
- The socket authenticates with its first message and waits for `ready`; it
  never puts the ticket in the URL.
- Consent is shown before the first microphone use and remembered in
  `localStorage`. It names the destination for the active mode — the streaming
  provider, the configured server providers, or the browser's own speech
  service — and notes that this app stores no audio while the provider's
  retention policy still applies. Denying it leaves typing fully available.
- Starting the microphone cancels any read-aloud, so the question being spoken
  is never transcribed back into the answer.
- The live transcript replaces the draft while preserving text typed before
  recording started. During live streaming the textarea is read-only so partial
  updates cannot overwrite typing; it unlocks when capture stops. Browser and
  server capture append only the final text and never clobber edits.
- Dictation adds to whatever is already in the answer box; clearing the box
  first makes the next dictation a replacement. Submission is still the manual
  `POST /answers` flow.
- Question read-aloud has a persisted speed selector (0.75×–1.5×) and a
  persisted browser voice selector with preview. Changing either while the
  question is being read restarts it with the new setting.
- Browsers supply their own voices. Some Linux browser stacks expose thousands
  of voice variants, so the dropdown keeps one base voice per locale (and caps
  duplicate variants) to stay responsive.
- Stop closes the socket after the final transcript, releases the microphone
  and AudioContext, and enforces the 2-minute cap client-side (the server
  enforces it independently). Page leave, tab hide, errors, and unmount release
  all resources.
- Permission denial, connection loss, and provider failure show friendly
  messages in an `aria-live` region; the textarea is never disabled by voice
  state alone.

### Tests (mocked provider)

`backend/tests/test_voice_stream.py` covers ticket single-use and expiry,
ticket ownership/auth, the first-message auth requirement, the `ready` event,
Origin allow/deny, the per-session guard, the per-worker cap, unavailable
providers, oversize-frame rejection, duration cap, partial/final relay, provider
error sanitization, idle timeout, and clean shutdown on stop and client
disconnect. `backend/tests/test_voice.py` covers the batch path. Frontend
Vitest tests cover the pure logic and the stream → server → browser order. No
test calls a live provider.

### Real QA log

| Date | Path | Setup | Result |
|---|---|---|---|
| 2026-12-12 | Batch STT (Groq) | 10.5 s Piper WAV, `whisper-large-v3-turbo`, real `GROQ_API_KEY` | 520 ms; transcript correct except technical terms spoken oddly ("idempotent" → "eyed potent", "Redis" → "Reedy's"). Confirms provider, timeout, and normalization work against the live API. |
| 2026-12-12 | Live streaming (Deepgram) | 10.5 s PCM16 16 kHz clip, `nova-3`, real `DEEPGRAM_API_KEY` | Adapter: 891 ms connect, 8 partials, 3 cumulative finals, final flush ~500 ms after `Finalize`. Full `WS /ws/voice`: `ready` → 8 partials → finals → `done` in 12.8 s, no error. Same technical-term substitutions as batch. |
| 2026-12-12 | Chromium browser (automated) | Headless Chromium, synthetic mic playing the speech WAV, consent allowed | Consent gate shown; live socket frames `ready` 1, partials 9, finals 3, errors 0, `done` 1; transcript matched the clip; textarea read-only while streaming and editable after stop; no console or page errors. |
| pending | Firefox + real devices | Real microphone, allow/deny, headphones/speakers, Firefox upload fallback | Needs manual interaction with real hardware. |

### Known limits / manual QA still required

- Live Deepgram calls now work in this environment; the automated relay tests
  still use fake providers. Re-run the live check after provider configuration
  changes.
- Browser permission behaviour and AudioWorklet availability differ by browser
  and OS. The Chromium allow path is automated; still manually check Firefox and
  Chrome with a real microphone, deny the permission, and try headphones and
  speakers, plus the Firefox server-upload fallback.
- Read-aloud uses whatever voices the operating system exposes to the browser;
  the list and quality vary by machine, and the app does not ship a voice.
- Tickets and both socket guards are in-process. A multi-worker deployment
  needs a shared store (for example Redis) so any worker can validate tickets
  and see active sessions; otherwise a client can be routed to a worker that
  does not know the ticket. Documented here as the Stage 1 limitation.
- No automatic reconnect: a dropped socket shows a friendly error and keeps
  typing available. This is acceptable while errors are clear; retry is manual.
- The frontend connects directly to the API origin for `/ws/voice`; the reverse
  proxy (if any) must forward WebSocket upgrades and preserve the `Origin`
  header.


## Guiding principle

Speech becomes the same `answer` string that already goes to
`POST /api/sessions/{id}/answers`. Everything downstream (coverage, probes,
early end, scoring, report) is untouched. This keeps the existing tests and
evals valid.

## Decisions to lock first

| Decision | Recommended | Why |
|---|---|---|
| Demo browser | Firefox | Your current browser; forces server-side STT |
| STT mode | `auto` (stream → server → browser) | Lowest latency when streaming is on; server keeps scoring consistent across browsers |
| Primary STT | Groq Whisper (existing key) | Cheapest, already configured |
| Secondary STT | OpenAI `gpt-4o-mini-transcribe` or `whisper-1` | Fallback when Groq rate-limits (429) |
| Live STT | Deepgram streaming (flagged off) | Real partials over one relay; PCM16 needs no base64 |
| Audio storage | None by default | Avoids retention/consent scope; transcript is already stored |
| TTS | Browser `speechSynthesis` | Free, works in Firefox, no key |
| Scope v1 | TTS + push-to-talk dictation | No auto-submit on silence, no voice commands |

If the demo will be recorded in Chromium only, the server STT tasks (B2–B4)
can be dropped.

## How to start (first actions)

1. Decide the demo browser. If Firefox (recommended), server STT is required.
2. Confirm an STT key works with a 10-second sample (Groq first, OpenAI second).
3. Confirm mic + `MediaRecorder` work in the demo browser.
4. Confirm a Supabase bearer token already authorizes `GET /api/sessions/{id}`.
5. Agree on limits: 120 s, 5 MB, 10 transcriptions/min/session.
6. Write the consent sentence shown before the mic is enabled.
7. Only then start task B1.

Test the provider outside the app (no secrets printed):

```bash
curl -s https://api.groq.com/openai/v1/audio/transcriptions \
  -H "Authorization: Bearer $GROQ_API_KEY" \
  -F model=whisper-large-v3-turbo \
  -F file=@sample.webm
```

OpenAI equivalent:

```bash
curl -s https://api.openai.com/v1/audio/transcriptions \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -F model=gpt-4o-mini-transcribe \
  -F file=@sample.webm
```

## Architecture

```
Candidate browser
  ├─ TTS  : speechSynthesis  ──► speaks session.current_question
  └─ STT  :
       ├─ Tier 0 (auto first): AudioWorklet PCM16 → WS /ws/voice → Deepgram
       ├─ Tier 1: MediaRecorder clip ──► POST /api/sessions/{id}/transcribe
       │                                   └─ backend voice service → Groq/OpenAI
       └─ Tier 2: SpeechRecognition (Chrome/Edge/Safari) → live transcript
  transcript → existing textarea → existing POST /answers { answer }
```

Voice never bypasses the answer endpoint. In v1 it never auto-submits: the
candidate can edit the transcript and press Submit or `Ctrl+Enter`.

## Work breakdown

### B1 — Feature flags and config

- Where: `backend/app/core/config.py`, `backend/.env.example`, `frontend/.env.example`.
- Add names only (no values committed):
  - `VOICE_TTS_ENABLED` (default true)
  - `VOICE_STT_MODE` = `auto | browser | server` (default `auto`)
  - `VOICE_MAX_SECONDS=120`, `VOICE_MAX_BYTES=5242880`
  - `GROQ_API_KEY` (exists), `OPENAI_API_KEY` (optional), `DEEPGRAM_API_KEY` (optional)
  - `NEXT_PUBLIC_VOICE_ENABLED` (default false until ready)
- Done when defaults keep voice off/typing-only and tests are unaffected.
- Estimate: 0.5 day.

### B2 — Backend STT service

- Where: new `backend/app/services/voice.py`.
- Responsibilities: provider chain, timeout, content-type allowlist, size and
  duration checks, normalized result.
- Interface:
  - `transcribe(audio: bytes, content_type: str, *, settings) -> str`
  - provider order: Groq → OpenAI → Deepgram (configured only).
- Done when unit-testable with a fake provider and no interview logic imported.
- Estimate: 1 day.

### B3 — Backend endpoint

- Where: `backend/app/api/routes/sessions.py` or a new `voice.py` router.
- Route: `POST /api/sessions/{session_id}/transcribe`.
- Auth: same `require_session_access` as the session GET.
- Body: `multipart/form-data` — `audio`, optional `duration_ms`.
- Errors: 413 too large, 415 unsupported type, 422 empty/too long, 409 completed,
  502 all providers failed (friendly message, details only in logs).
- Done when curl with a real sample returns text and no provider detail leaks.
- Estimate: 1 day.

### B4 — Backend tests

- Where: `backend/tests/test_voice.py`.
- Cases: fake provider success; size/type/duration rejection; auth required;
  completed session; all providers fail → friendly 502; no secret in response.
- Done when `pytest` is green with no network in CI.
- Estimate: 0.5–1 day.

### B5 — Frontend API client

- Where: `frontend/src/lib/api.ts`.
- Add `transcribe(sessionId, blob, token)` using the existing auth header path.
- Done when typed and existing methods are unchanged.
- Estimate: 0.25 day.

### B6 — `useVoice` hook

- Where: new `frontend/src/lib/use-voice.ts`.
- State machine: `idle → listening → transcribing → review → idle`, plus
  `unsupported`, `denied`, `error`.
- Responsibilities: TTS speak/cancel/mute (persisted), STT start/stop/abort,
  Tier 1 live transcript, Tier 2 recorder upload, cleanup on unmount/blur.
- Done when UI-independent and unit-tested.
- Estimate: 1.5–2 days.

### B7 — TTS in the interview UI

- Where: `frontend/src/app/interviews/[sessionId]/page.tsx`.
- Speaker button on the question card; read after load and after each turn;
  mute toggle; never autoplay before the first gesture; no audio on completion.
- Estimate: 0.5–1 day.

### B8 — Push-to-talk dictation UI

- Where: same page.
- Mic button, recording indicator, transcript into `answer`, transcribing state,
  Stop and Submit; reuse `submitting`/`answerError`; disable while evaluating.
- Done when transcript lands in the textarea and submit stays unchanged.
- Estimate: 1.5–2 days.

### B9 — Auto-mode fallback

- Rules: Web Speech available → Tier 1; else server configured → Tier 2; else
  disable mic and keep typing.
- Done when Firefox uses server STT and Chrome uses browser STT.
- Estimate: 0.5 day.

### B10 — Consent, privacy, lifecycle

- Consent copy covers optional audio sent to a speech-to-text provider; mic is
  disabled until consent; stop on blur/navigate/unmount; no audio stored.
- Estimate: 0.5 day.

### B11 — Accessibility and polish

- `aria-label`s, keyboard-only operation, visible transcript, reduced motion,
  clear errors, no auto-submit.
- Estimate: 0.5 day.

### B12 — Tests and QA

- Unit: hook transitions, denied/unsupported, abort, empty transcript.
- Component: transcript fills textarea; submit disabled while transcribing.
- Regression: full `pytest`, 6 evals, `tsc`, `lint`, `build`.
- Manual matrix: Firefox/Chrome/Edge/Safari × allow/deny × speakers/headphones.
- Estimate: 1 day.

### B13 — Demo and rollout

- Add a voice clip to `docs/demo-script.md`.
- Ship behind `NEXT_PUBLIC_VOICE_ENABLED=false`; enable after QA.
- Rollback: flag off restores typing-only behavior.
- Estimate: 0.5 day.

## API contract (freeze before coding)

```
POST /api/sessions/{session_id}/transcribe
Authorization: Bearer <supabase jwt>
Content-Type: multipart/form-data
fields: audio=<blob>, duration_ms=<int, optional>

200 { "text": "...", "provider": "groq" }
401 unauthenticated
404 unknown session
409 session already complete
413 audio too large
415 unsupported audio type
422 empty or too long
429 all configured providers rate-limited, or request limiter reached
502 "We couldn't transcribe that. Please type it or retry."
```

Limits: 120 s, 5 MB. Transcription shares `RATE_LIMIT_PER_MINUTE` and
`RATE_LIMIT_WINDOW_SECONDS`, keyed per caller identity and session path.
Each provider is attempted at most once per transcription; rate-limited
providers are not retried.

## Hook state machine (freeze before coding)

| State | Trigger | Next |
|---|---|---|
| `idle` | `start()` | `listening` |
| `listening` | `stop()` | `transcribing` (server) or `review` (browser) |
| `transcribing` | success | `review` |
| `transcribing` | failure | `error` |
| `review` | `reset()` | `idle` |
| any | `abort()` / unmount | `idle` |
| unsupported | `start()` | `unsupported` |
| permission denied | `start()` | `denied` |

## Do not touch

- `backend/app/ai/graph.py`, `rules.py`, `report.py`, `schemas.py`
- `POST /api/sessions/{id}/answers` contract
- PDF service and report layout
- Existing tests and evals
- Candidate/reviewer visibility rules

## Build order

| Order | Tasks | Days |
|---|---|---|
| 1 | B1, B5 | 0.75 |
| 2 | B6, B7 | 2–3 |
| 3 | B2, B3, B4 (if server STT needed) | 2.5–3 |
| 4 | B8, B9 | 2–2.5 |
| 5 | B10–B13 | 2.5 |

Total: roughly 6–9 working days. Chromium-only demo drops B2–B4 → 3–4 days.

Cut lines, in order:

1. Drop server STT and demo in Chromium.
2. Drop auto-read; keep a manual speaker button.
3. Drop live interim transcript; show the final transcript after stop.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Firefox lacks Web Speech | Server STT or Chromium demo |
| Groq 429 | OpenAI/Deepgram fallback |
| Echo/feedback | Push-to-talk plus headphones; no auto-submit |
| Accents/numbers | Normalize numbers; allow editing before submit |
| Privacy concerns | Consent gate, no audio storage, visible indicator |
| Scope creep | Flag off by default; interview logic untouched |
| Demo delay | Record the two text demos first; add voice after submission |

## Definition of done

- Voice flag off ⇒ identical behavior to today.
- Firefox: record → transcribe → edit → submit works.
- Chrome/Edge: live browser transcript works.
- Mic denied/unsupported ⇒ typing path with a clear notice.
- No audio stored; consent shown before the mic.
- `/answers`, scheduler, scoring, report, PDF unchanged.
- Full test suite, 6 evals, and frontend build green.
- A short voice demo clip recorded.

## First five things to do

1. Decide Firefox (server STT) vs Chromium-only.
2. Confirm a Groq STT key with the curl test above.
3. Confirm mic + `MediaRecorder` in the demo browser.
4. Write the consent sentence.
5. Start B1 (config flags), then B5 (API client), then B6 (hook).
