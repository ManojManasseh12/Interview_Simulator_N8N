"use client";

/**
 * Voice input/output for the interview page.
 *
 * Two independent pieces:
 *
 * - **TTS** uses the browser's `speechSynthesis` API. It never touches the
 *   backend and never auto-submits anything.
 * - **STT** prefers the backend live WebSocket (`/ws/voice`) when the API
 *   reports streaming as enabled. Otherwise it uses the browser Web Speech API
 *   and falls back to the backend `POST /api/sessions/{id}/transcribe` route
 *   (needed for Firefox). Live partials and final text fill the answer box;
 *   the candidate edits and submits through the existing answer endpoint.
 *
 * Voice is strictly additive: if anything is unsupported or fails, the typing
 * path keeps working.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { ApiError, api, voiceSocketUrl } from "@/lib/api";
import { getAccessToken } from "@/lib/supabase";

export const VOICE_ENABLED =
  process.env.NEXT_PUBLIC_VOICE_ENABLED !== "false";

export type VoiceStatus =
  | "idle"
  | "listening"
  | "transcribing"
  | "review"
  | "unsupported"
  | "denied"
  | "error";

export type VoiceInputMode = "stream" | "browser" | "server" | "none";

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: { readonly transcript: string };
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface SpeechWindow extends Window {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
}

interface UseVoiceOptions {
  sessionId: string;
  enabled: boolean;
  /** Receives the final transcript exactly once; the page appends it. */
  onTranscript: (text: string) => void;
  /** Receives the evolving live transcript; the page replaces the draft. */
  onStreamTranscript?: (text: string) => void;
  /** Text already in the answer box when live capture starts. */
  getBaseText?: () => string;
}

const MUTE_KEY = "interview-voice-muted";
const CONSENT_KEY = "interview-voice-consent";
const RATE_KEY = "interview-voice-rate";
const VOICE_KEY = "interview-voice-voice";
const MIN_RATE = 0.5;
const MAX_RATE = 2;
const STREAM_STOP_GRACE_MS = 3000;
const MAX_VOICES = 300;
const MAX_VARIANTS_PER_LANGUAGE = 8;

interface PreparedVoices {
  voices: SpeechSynthesisVoice[];
}

/**
 * Firefox on Linux exposes every speech-dispatcher voice variant, which can
 * be thousands of entries (e.g. `English (America)+Adam`). Rendering all of
 * them makes the native select freeze. Keep one base voice per locale and
 * only a few variants when a locale has no base voice.
 */
function prepareVoices(all: SpeechSynthesisVoice[]): PreparedVoices {
  const seen = new Set<string>();
  const unique: SpeechSynthesisVoice[] = [];
  for (const voice of all) {
    const key = voice.voiceURI || `${voice.name}\u0000${voice.lang}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(voice);
  }

  const localesWithBase = new Set(
    unique
      .filter((voice) => !voice.name.includes("+"))
      .map((voice) => voice.lang),
  );

  const perLanguage = new Map<string, number>();
  const voices: SpeechSynthesisVoice[] = [];
  for (const voice of unique) {
    // speech-dispatcher variants are named `Language+Variant`.
    if (voice.name.includes("+") && localesWithBase.has(voice.lang)) {
      continue;
    }
    const count = perLanguage.get(voice.lang) ?? 0;
    if (count >= MAX_VARIANTS_PER_LANGUAGE) continue;
    perLanguage.set(voice.lang, count + 1);
    voices.push(voice);
    if (voices.length >= MAX_VOICES) break;
  }

  return { voices: sortVoices(voices) };
}

function sortVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  return [...voices].sort((left, right) => {
    const leftEnglish = left.lang.toLowerCase().startsWith("en") ? 0 : 1;
    const rightEnglish = right.lang.toLowerCase().startsWith("en") ? 0 : 1;
    if (leftEnglish !== rightEnglish) return leftEnglish - rightEnglish;
    const byLanguage = left.lang.localeCompare(right.lang);
    if (byLanguage !== 0) return byLanguage;
    return left.name.localeCompare(right.name);
  });
}

interface AudioWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

function subscribeToBrowserCapabilities() {
  return () => {};
}

function getSpeechSynthesisSupport(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function getServerSpeechSynthesisSupport(): boolean {
  return false;
}

function voiceErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 413) {
      return "That recording is too long or too large. Keep it short and try again.";
    }
    if (error.status === 415) {
      return "This browser recorded an audio format we can't read. Please type your answer.";
    }
    if (error.status === 422) {
      return "We didn't catch any words. Please try again or type your answer.";
    }
    if (error.status === 429) {
      return "Transcription is rate-limited right now. Please wait and try again, or type your answer.";
    }
    if (error.status === 502) {
      return "Transcription is unavailable right now. Please type your answer.";
    }
    if (error.status === 503) {
      return "Live voice input isn't available right now. Please type your answer.";
    }
    if (error.status === 409) {
      return "This interview is already complete.";
    }
    return error.message.replace(/^\d+\s*/, "");
  }
  if (error instanceof Error && error.message) return error.message;
  return "We couldn't transcribe that. Please type your answer.";
}

/** Human-readable provider names for the consent notice. */
const PROVIDER_LABELS: Record<string, string> = {
  deepgram: "Deepgram",
  groq: "Groq",
  openai: "OpenAI",
};

export function describeAudioDestination(
  mode: VoiceInputMode,
  providers: string[],
  streamProvider: string | null,
): string | null {
  if (mode === "stream") {
    return PROVIDER_LABELS[streamProvider ?? ""] ?? "Deepgram";
  }
  if (mode === "server") {
    if (providers.length === 0) return "a third-party transcription service";
    const names = providers.map(
      (provider) => PROVIDER_LABELS[provider] ?? provider,
    );
    return names.length === 1 ? names[0] : names.join(" or ");
  }
  if (mode === "browser") {
    return "your browser's speech recognition service (for example Google in Chrome)";
  }
  return null;
}

function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  if (typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

/** Keep internal transport details out of the UI; show server messages as-is. */
function connectionErrorMessage(error: unknown): string {
  const detail = error instanceof Error ? error.message : "";
  if (detail && !/socket|websocket|timed out|closed|failed/i.test(detail)) {
    return detail;
  }
  return "Live voice couldn't connect. You can type your answer or try again.";
}

function openVoiceSocket(url: string, ticket: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    let socket: WebSocket;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // Already closed.
      }
      reject(error);
    };

    try {
      socket = new WebSocket(url);
    } catch {
      reject(new Error("WebSocket unavailable"));
      return;
    }
    socket.binaryType = "arraybuffer";
    timer = setTimeout(() => {
      fail(new Error("Voice socket timed out"));
    }, 10_000);

    socket.onopen = () => {
      // Authenticate with the first message so the ticket never appears in a
      // URL, proxy log, or browser history.
      try {
        socket.send(JSON.stringify({ type: "auth", ticket }));
      } catch {
        fail(new Error("Voice socket failed"));
      }
    };
    socket.onmessage = (event) => {
      let payload: { type?: string; text?: string } | null = null;
      try {
        payload = JSON.parse(String(event.data)) as {
          type?: string;
          text?: string;
        };
      } catch {
        return;
      }
      if (payload?.type === "ready") {
        settled = true;
        if (timer) clearTimeout(timer);
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        resolve(socket);
      } else if (payload?.type === "error") {
        fail(
          new Error(
            payload.text || "Live voice couldn't connect. Please type your answer.",
          ),
        );
      }
    };
    socket.onerror = () => fail(new Error("Voice socket failed"));
    socket.onclose = () => fail(new Error("Voice socket closed"));
  });
}

export function useVoice({
  sessionId,
  enabled,
  onTranscript,
  onStreamTranscript,
  getBaseText,
}: UseVoiceOptions) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [inputMode, setInputMode] = useState<VoiceInputMode>("none");
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [rate, setRate] = useState(1);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState("");
  const [streamingAvailable, setStreamingAvailable] = useState(false);
  const [streamMaxSeconds, setStreamMaxSeconds] = useState(120);
  const [serverProviders, setServerProviders] = useState<string[]>([]);
  const [streamProvider, setStreamProvider] = useState<string | null>(null);
  const [consentGranted, setConsentGranted] = useState(false);
  const [consentRequired, setConsentRequired] = useState(false);
  const ttsSupported = useSyncExternalStore(
    subscribeToBrowserCapabilities,
    getSpeechSynthesisSupport,
    getServerSpeechSynthesisSupport,
  );

  const onTranscriptRef = useRef(onTranscript);
  const onStreamTranscriptRef = useRef(onStreamTranscript);
  const getBaseTextRef = useRef(getBaseText);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number | null>(null);
  const resultTextRef = useRef("");
  const discardRef = useRef(false);
  const consentRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const capTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const graceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stoppingRef = useRef(false);
  const streamIdRef = useRef(0);
  const streamBaseRef = useRef("");
  const streamTextRef = useRef("");
  const lastSpokenRef = useRef("");
  const speechIdRef = useRef(0);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const selectedVoiceRef = useRef("");

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    onStreamTranscriptRef.current = onStreamTranscript;
  }, [onStreamTranscript]);

  useEffect(() => {
    getBaseTextRef.current = getBaseText;
  }, [getBaseText]);

  // ── TTS (browser only) ────────────────────────────────────────
  useEffect(() => {
    try {
      // Read the persisted preference after hydration to avoid SSR mismatch.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMuted(window.localStorage.getItem(MUTE_KEY) === "1");
    } catch {
      // Private browsing; keep the default (unmuted).
    }
  }, []);

  useEffect(() => {
    try {
      const granted = window.localStorage.getItem(CONSENT_KEY) === "1";
      consentRef.current = granted;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setConsentGranted(granted);
    } catch {
      // Private browsing; ask again this session.
    }
  }, []);

  useEffect(() => {
    try {
      const stored = Number(window.localStorage.getItem(RATE_KEY));
      if (Number.isFinite(stored) && stored >= MIN_RATE && stored <= MAX_RATE) {
        // Read the persisted preference after hydration to avoid SSR mismatch.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setRate(stored);
      }
    } catch {
      // Private browsing; keep the default speed.
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VOICE_KEY) ?? "";
      selectedVoiceRef.current = saved;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedVoiceURI(saved);
    } catch {
      // Private browsing; use the system default voice.
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    const synth = window.speechSynthesis;
    const load = () => {
      const available = prepareVoices(synth.getVoices());
      voicesRef.current = available.voices;
      setVoices(available.voices);
    };
    // Some browsers populate voices asynchronously and fire voiceschanged.
    load();
    synth.addEventListener("voiceschanged", load);
    return () => synth.removeEventListener("voiceschanged", load);
  }, []);

  useEffect(() => {
    if (voices.length === 0) return;
    const saved = selectedVoiceRef.current;
    if (saved && !voices.some((voice) => voice.voiceURI === saved)) {
      // The saved voice is not available on this device; fall back safely.
      selectedVoiceRef.current = "";
      setSelectedVoiceURI("");
    }
  }, [voices]);

  const stopSpeaking = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    window.speechSynthesis.cancel();
    speechIdRef.current += 1;
    lastSpokenRef.current = "";
    setSpeaking(false);
  }, []);

  const speakWithRate = useCallback(
    (text: string, speechRate: number, force = false) => {
      if (
        !text.trim() ||
        (!force && muted) ||
        typeof window === "undefined" ||
        !("speechSynthesis" in window)
      ) {
        return;
      }
      const synth = window.speechSynthesis;
      synth.cancel();
      const speechId = speechIdRef.current + 1;
      speechIdRef.current = speechId;
      const utterance = new SpeechSynthesisUtterance(text);
      const chosen = voicesRef.current.find(
        (voice) => voice.voiceURI === selectedVoiceRef.current,
      );
      // Match the utterance language to the chosen voice; some browsers
      // ignore a voice whose language differs from `utterance.lang`.
      utterance.lang = chosen?.lang ?? navigator.language ?? "en-US";
      utterance.rate = speechRate;
      utterance.pitch = 1;
      if (chosen) utterance.voice = chosen;
      utterance.onend = () => {
        if (speechIdRef.current === speechId) setSpeaking(false);
      };
      utterance.onerror = () => {
        if (speechIdRef.current === speechId) setSpeaking(false);
      };
      lastSpokenRef.current = text;
      setSpeaking(true);
      synth.speak(utterance);
    },
    [muted],
  );

  const speak = useCallback(
    (text: string) => speakWithRate(text, rate),
    [rate, speakWithRate],
  );

  const setReadingRate = useCallback(
    (next: number) => {
      const clamped = Math.min(MAX_RATE, Math.max(MIN_RATE, next));
      setRate(clamped);
      try {
        window.localStorage.setItem(RATE_KEY, String(clamped));
      } catch {
        // Best effort only.
      }
      if (speaking && lastSpokenRef.current) {
        // Apply the new speed immediately to the question being read.
        speakWithRate(lastSpokenRef.current, clamped);
      }
    },
    [speaking, speakWithRate],
  );

  const setSelectedVoice = useCallback(
    (voiceURI: string) => {
      selectedVoiceRef.current = voiceURI;
      setSelectedVoiceURI(voiceURI);
      try {
        window.localStorage.setItem(VOICE_KEY, voiceURI);
      } catch {
        // Best effort only.
      }
      if (speaking && lastSpokenRef.current) {
        // Apply the new voice immediately to the question being read.
        speakWithRate(lastSpokenRef.current, rate);
      }
    },
    [rate, speaking, speakWithRate],
  );

  const previewVoice = useCallback(() => {
    speakWithRate(
      "Hello. This is how I will read the interview question.",
      rate,
      true,
    );
  }, [rate, speakWithRate]);

  const toggleMuted = useCallback(() => {
    setMuted((previous) => {
      const next = !previous;
      try {
        window.localStorage.setItem(MUTE_KEY, next ? "1" : "0");
      } catch {
        // Ignored.
      }
      if (next && typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        speechIdRef.current += 1;
        lastSpokenRef.current = "";
      }
      return next;
    });
    setSpeaking(false);
  }, []);

  // ── Capability detection (live stream, browser, or server STT) ──
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    const speechWindow = window as SpeechWindow;
    const browserSupported = Boolean(
      speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition,
    );
    const workletSupported =
      typeof window !== "undefined" &&
      "AudioWorkletNode" in window &&
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia);

    void api
      .health()
      .then((health) => {
        if (cancelled) return;
        const voice = health.voice;
        const backendMode = voice?.stt_mode ?? "auto";
        const serverAvailable = voice?.server_available ?? false;
        const streamEnabled = Boolean(voice?.streaming?.enabled);
        // `browser` mode is an explicit opt-out of every server path.
        const canStream =
          streamEnabled && workletSupported && backendMode !== "browser";

        setStreamingAvailable(canStream);
        setServerProviders(
          serverAvailable ? (voice?.providers ?? []) : [],
        );
        setStreamProvider(
          canStream ? (voice?.streaming?.provider ?? "deepgram") : null,
        );
        if (voice?.streaming) {
          if (voice.streaming.max_seconds > 0) {
            setStreamMaxSeconds(voice.streaming.max_seconds);
          }
        }

        // Order: live stream, then server transcription, then browser STT.
        // The same provider is used across browsers, so scoring decisions do
        // not depend on which browser a candidate happens to use.
        if (canStream) {
          setInputMode("stream");
        } else if (backendMode === "browser") {
          setInputMode(browserSupported ? "browser" : "none");
        } else if (backendMode === "server") {
          setInputMode(serverAvailable ? "server" : "none");
        } else if (serverAvailable) {
          setInputMode("server");
        } else if (browserSupported) {
          setInputMode("browser");
        } else {
          setInputMode("none");
        }
      })
      .catch(() => {
        if (cancelled) return;
        // Health failed but the session loaded: prefer browser STT, otherwise
        // let the user type rather than showing a broken mic.
        setStreamingAvailable(false);
        setServerProviders([]);
        setStreamProvider(null);
        setInputMode(browserSupported ? "browser" : "none");
      });

    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const releaseMicrophone = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  // ── Live streaming STT: AudioWorklet → WebSocket → backend ─────
  const releaseAudioCapture = useCallback(() => {
    if (capTimerRef.current) {
      clearTimeout(capTimerRef.current);
      capTimerRef.current = null;
    }
    const worklet = workletRef.current;
    workletRef.current = null;
    if (worklet) {
      try {
        worklet.port.onmessage = null;
        worklet.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    try {
      sourceRef.current?.disconnect();
    } catch {
      // Ignored.
    }
    sourceRef.current = null;
    try {
      gainRef.current?.disconnect();
    } catch {
      // Ignored.
    }
    gainRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context) {
      void context.close().catch(() => {
        // Already closed.
      });
    }
    releaseMicrophone();
  }, [releaseMicrophone]);

  const closeVoiceSocket = useCallback(() => {
    const socket = wsRef.current;
    wsRef.current = null;
    if (!socket) return;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    try {
      socket.close();
    } catch {
      // Already closed.
    }
  }, []);

  const finishStreaming = useCallback(
    (outcome: "review" | "error" | "idle") => {
      streamIdRef.current += 1;
      stoppingRef.current = false;
      if (graceTimerRef.current) {
        clearTimeout(graceTimerRef.current);
        graceTimerRef.current = null;
      }
      releaseAudioCapture();
      closeVoiceSocket();
      setLiveTranscript("");
      if (outcome === "review") {
        setStatus(streamTextRef.current ? "review" : "idle");
      } else if (outcome === "idle") {
        setStatus("idle");
      } else {
        setStatus("error");
      }
    },
    [closeVoiceSocket, releaseAudioCapture],
  );

  const stopStreaming = useCallback(() => {
    if (capTimerRef.current) {
      clearTimeout(capTimerRef.current);
      capTimerRef.current = null;
    }
    const socket = wsRef.current;
    if (!socket) {
      finishStreaming("review");
      return;
    }
    setStatus("transcribing");
    stoppingRef.current = true;
    // Release the microphone immediately; the socket stays open just long
    // enough for the provider's final transcript.
    releaseAudioCapture();
    try {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "stop" }));
      }
    } catch {
      // The close handler will finish cleanup.
    }
    if (graceTimerRef.current) clearTimeout(graceTimerRef.current);
    graceTimerRef.current = setTimeout(
      () => finishStreaming("review"),
      STREAM_STOP_GRACE_MS,
    );
  }, [finishStreaming, releaseAudioCapture]);

  const applyStreamTranscript = useCallback((text: string) => {
    const spoken = text.trim();
    streamTextRef.current = spoken;
    const base = streamBaseRef.current;
    const combined = base
      ? spoken
        ? `${base} ${spoken}`
        : base
      : spoken;
    setLiveTranscript(spoken);
    onStreamTranscriptRef.current?.(combined);
  }, []);

  const startStream = useCallback(async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setStatus("unsupported");
      setError("This browser can't record audio. Please type your answer.");
      return;
    }
    if (typeof AudioWorkletNode === "undefined") {
      setStatus("unsupported");
      setError(
        "This browser can't stream microphone audio. Please type your answer.",
      );
      return;
    }

    setError(null);
    setLiveTranscript("");
    streamTextRef.current = "";
    streamBaseRef.current = (getBaseTextRef.current?.() ?? "").trim();
    const streamId = streamIdRef.current + 1;
    streamIdRef.current = streamId;
    const isCurrent = () => streamIdRef.current === streamId;

    let ticket;
    try {
      const token = await getAccessToken();
      ticket = await api.createVoiceTicket(sessionId, token);
    } catch (err) {
      if (!isCurrent()) return;
      setStatus("error");
      setError(voiceErrorMessage(err));
      return;
    }
    if (!isCurrent()) return;

    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      if (!isCurrent()) return;
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setStatus("denied");
        setError("Microphone access was denied. You can type your answer instead.");
      } else if (name === "NotFoundError") {
        setStatus("unsupported");
        setError("No microphone was found. You can type your answer instead.");
      } else {
        setStatus("error");
        setError(
          "We couldn't start the microphone. You can type your answer instead.",
        );
      }
      return;
    }
    if (!isCurrent()) {
      media.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = media;

    let socket: WebSocket;
    try {
      socket = await openVoiceSocket(voiceSocketUrl(), ticket.ticket);
    } catch (err) {
      if (!isCurrent()) return;
      releaseMicrophone();
      setStatus("error");
      setError(connectionErrorMessage(err));
      return;
    }
    if (!isCurrent()) {
      socket.close();
      releaseMicrophone();
      return;
    }
    wsRef.current = socket;
    stoppingRef.current = false;

    // Attach handlers before the AudioWorklet starts so an immediate provider
    // error or close is never missed.
    socket.onmessage = (event) => {
      let payload: { type?: string; text?: string } | null = null;
      try {
        payload = JSON.parse(String(event.data)) as {
          type?: string;
          text?: string;
        };
      } catch {
        return;
      }
      const type = payload?.type;
      const text = typeof payload?.text === "string" ? payload.text : "";
      if (type === "partial" || type === "final") {
        applyStreamTranscript(text);
      } else if (type === "error") {
        setError(text || "Live transcription stopped. You can type your answer.");
        finishStreaming("error");
      } else if (type === "done") {
        finishStreaming("review");
      }
    };
    socket.onerror = () => {
      if (stoppingRef.current) return;
      setError(
        "Live voice connection failed. You can type your answer or try again.",
      );
      finishStreaming("error");
    };
    socket.onclose = () => {
      if (stoppingRef.current) return;
      setError(
        "Live voice connection was lost. You can type your answer or try again.",
      );
      finishStreaming("error");
    };

    try {
      const AudioContextCtor =
        window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
      if (!AudioContextCtor) throw new Error("AudioContext unavailable");
      const context = new AudioContextCtor();
      await context.resume();
      await context.audioWorklet.addModule("/pcm16-worklet.js");
      if (!isCurrent()) {
        void context.close().catch(() => {
          // Ignored.
        });
        return;
      }
      const source = context.createMediaStreamSource(media);
      const worklet = new AudioWorkletNode(context, "pcm16-processor", {
        processorOptions: {
          targetRate: ticket.sample_rate,
          chunkSamples: Math.max(
            160,
            Math.round(ticket.sample_rate * 0.1),
          ),
        },
      });
      const gain = context.createGain();
      gain.gain.value = 0;
      source.connect(worklet);
      worklet.connect(gain);
      gain.connect(context.destination);

      audioContextRef.current = context;
      sourceRef.current = source;
      workletRef.current = worklet;
      gainRef.current = gain;

      worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        const active = wsRef.current;
        if (!active || active.readyState !== WebSocket.OPEN) return;
        if (active.bufferedAmount > 1_000_000) return;
        active.send(event.data);
      };
    } catch {
      if (!isCurrent()) return;
      finishStreaming("error");
      setError(
        "We couldn't start live voice capture. Please type your answer instead.",
      );
      return;
    }

    if (!isCurrent()) return;
    capTimerRef.current = setTimeout(
      () => stopStreaming(),
      Math.max(1, streamMaxSeconds) * 1000,
    );
    setStatus("listening");
  }, [
    applyStreamTranscript,
    finishStreaming,
    releaseMicrophone,
    sessionId,
    stopStreaming,
    streamMaxSeconds,
  ]);

  // ── Server STT: MediaRecorder → backend ───────────────────────
  const uploadClip = useCallback(
    async (blob: Blob, durationMs: number) => {
      if (blob.size === 0) {
        setStatus("error");
        setError("We didn't hear anything. Try again or type your answer.");
        return;
      }
      setStatus("transcribing");
      setError(null);
      try {
        const token = await getAccessToken();
        const result = await api.transcribe(
          sessionId,
          blob,
          token,
          durationMs,
        );
        const text = result.text.trim();
        if (!text) {
          setStatus("error");
          setError(
            "We didn't catch any words. Please try again or type your answer.",
          );
          return;
        }
        onTranscriptRef.current(text);
        setStatus("review");
      } catch (err) {
        setStatus("error");
        setError(voiceErrorMessage(err));
      }
    },
    [sessionId],
  );

  const startServer = useCallback(async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setStatus("unsupported");
      setError("This browser can't record audio. Please type your answer.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickRecorderMime();
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      discardRef.current = false;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const chunkType =
          recorder.mimeType || chunksRef.current[0]?.type || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: chunkType });
        const duration = startedAtRef.current
          ? Date.now() - startedAtRef.current
          : 0;
        startedAtRef.current = null;
        recorderRef.current = null;
        releaseMicrophone();
        setLiveTranscript("");
        if (discardRef.current) {
          discardRef.current = false;
          return;
        }
        void uploadClip(blob, duration);
      };

      recorder.start(250);
      startedAtRef.current = Date.now();
      setError(null);
      setStatus("listening");
    } catch (err) {
      releaseMicrophone();
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setStatus("denied");
        setError("Microphone access was denied. You can type your answer instead.");
      } else if (name === "NotFoundError") {
        setStatus("unsupported");
        setError("No microphone was found. You can type your answer instead.");
      } else {
        setStatus("error");
        setError("We couldn't start the microphone. You can type your answer instead.");
      }
    }
  }, [releaseMicrophone, uploadClip]);

  // ── Browser STT: Web Speech API ───────────────────────────────
  const startBrowser = useCallback(() => {
    const speechWindow = window as SpeechWindow;
    const Ctor =
      speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Ctor) {
      setInputMode("none");
      setStatus("unsupported");
      setError("Voice input isn't available in this browser. Please type your answer.");
      return;
    }

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || "en-US";
    resultTextRef.current = "";
    discardRef.current = false;

    recognition.onresult = (event) => {
      let interim = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) {
          resultTextRef.current += `${transcript} `;
        } else {
          interim += transcript;
        }
      }
      setLiveTranscript(interim);
    };

    recognition.onerror = (event) => {
      if (event.error === "aborted") return;
      recognitionRef.current = null;
      if (
        event.error === "not-allowed" ||
        event.error === "service-not-allowed"
      ) {
        setStatus("denied");
        setError("Microphone access was denied. You can type your answer instead.");
      } else if (event.error === "no-speech") {
        setStatus("error");
        setError("We didn't hear anything. Try again or type your answer.");
      } else {
        setStatus("error");
        setError("Voice input stopped. You can type your answer.");
      }
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      setLiveTranscript("");
      const text = resultTextRef.current.trim();
      resultTextRef.current = "";
      if (discardRef.current) {
        discardRef.current = false;
        return;
      }
      if (text) {
        onTranscriptRef.current(text);
        setStatus("review");
      } else {
        setStatus("idle");
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setError(null);
      setStatus("listening");
    } catch {
      recognitionRef.current = null;
      setStatus("error");
      setError("We couldn't start voice input. You can type your answer.");
    }
  }, []);

  // ── Controls ──────────────────────────────────────────────────
  const grantConsent = useCallback(() => {
    consentRef.current = true;
    setConsentGranted(true);
    setConsentRequired(false);
    try {
      window.localStorage.setItem(CONSENT_KEY, "1");
    } catch {
      // Private browsing; consent lasts for this page only.
    }
  }, []);

  const dismissConsent = useCallback(() => {
    setConsentRequired(false);
  }, []);

  const start = useCallback(async () => {
    if (!enabled || inputMode === "none") {
      setStatus("unsupported");
      setError("Voice input isn't available here. Please type your answer.");
      return;
    }
    if (status === "listening" || status === "transcribing") return;
    if (!consentRef.current) {
      setError(null);
      setConsentRequired(true);
      return;
    }
    setError(null);
    setLiveTranscript("");
    // Never let the microphone transcribe the question we are reading aloud.
    stopSpeaking();
    if (inputMode === "stream") {
      await startStream();
    } else if (inputMode === "browser") {
      startBrowser();
    } else {
      await startServer();
    }
  }, [
    enabled,
    inputMode,
    startBrowser,
    startServer,
    startStream,
    status,
    stopSpeaking,
  ]);

  const grantConsentAndStart = useCallback(async () => {
    grantConsent();
    await start();
  }, [grantConsent, start]);

  const stop = useCallback(() => {
    if (status !== "listening") return;
    discardRef.current = false;
    if (inputMode === "stream") {
      stopStreaming();
      return;
    }
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    if (recorderRef.current) {
      setStatus("transcribing");
      recorderRef.current.stop();
    }
  }, [inputMode, status, stopStreaming]);

  const cancel = useCallback(() => {
    streamIdRef.current += 1;
    discardRef.current = true;
    if (wsRef.current || audioContextRef.current) {
      finishStreaming("idle");
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignored.
      }
      recognitionRef.current = null;
    }
    if (recorderRef.current) {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignored.
      }
      recorderRef.current = null;
    }
    releaseMicrophone();
    setLiveTranscript("");
    setStatus("idle");
    setError(null);
  }, [finishStreaming, releaseMicrophone]);

  const clearError = useCallback(() => {
    setError(null);
    setStatus((current) => (current === "error" ? "idle" : current));
  }, []);

  // Stop capturing when the interview is no longer active.
  useEffect(() => {
    if (!enabled) {
      // Disabling voice must release capture and reset transient voice state.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      cancel();
    }
  }, [enabled, cancel]);

  // Stop capturing when the tab is hidden; drop a half-finished recording.
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState !== "hidden") return;
      discardRef.current = true;
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignored.
      }
      if (recorderRef.current) {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignored.
        }
      }
      if (wsRef.current || audioContextRef.current) {
        finishStreaming("idle");
      }
      releaseMicrophone();
      setStatus((current) => (current === "listening" ? "idle" : current));
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, [finishStreaming, releaseMicrophone]);

  // Release the mic, socket, and speech queue on unmount.
  useEffect(() => {
    return () => {
      discardRef.current = true;
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignored.
      }
      try {
        recorderRef.current?.stop();
      } catch {
        // Ignored.
      }
      if (capTimerRef.current) clearTimeout(capTimerRef.current);
      if (graceTimerRef.current) clearTimeout(graceTimerRef.current);
      const socket = wsRef.current;
      wsRef.current = null;
      if (socket) {
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        try {
          socket.close();
        } catch {
          // Ignored.
        }
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      const context = audioContextRef.current;
      audioContextRef.current = null;
      if (context) {
        void context.close().catch(() => {
          // Ignored.
        });
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const audioDestination = describeAudioDestination(
    inputMode,
    serverProviders,
    streamProvider,
  );

  return {
    status,
    error,
    liveTranscript,
    inputMode: enabled ? inputMode : "none",
    audioDestination,
    canRecord: enabled && inputMode !== "none",
    recording: status === "listening",
    transcribing: status === "transcribing",
    busy: status === "transcribing",
    streaming: inputMode === "stream",
    streamingAvailable,
    streamMaxSeconds,
    consentGranted,
    consentRequired,
    start,
    stop,
    cancel,
    grantConsent,
    grantConsentAndStart,
    dismissConsent,
    clearError,
    ttsSupported,
    muted,
    rate,
    setReadingRate,
    voices,
    selectedVoiceURI,
    setSelectedVoice,
    previewVoice,
    toggleMuted,
    speak,
    stopSpeaking,
    speaking,
  };
}
