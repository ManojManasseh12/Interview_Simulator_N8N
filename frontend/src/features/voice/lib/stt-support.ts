import type { Health } from "@/lib/api";
import type { VoiceInputMode, VoiceStatus } from "@/features/voice/lib/voice-logic";

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: { readonly transcript: string };
}

export interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

export interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
}

export interface SpeechRecognitionLike {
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

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export interface SpeechWindow extends Window {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
}

export interface AudioWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

export const CONSENT_KEY = "interview-voice-consent";
export const STREAM_STOP_GRACE_MS = 3000;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const speechWindow = window as SpeechWindow;
  return (
    speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null
  );
}

export function browserSpeechSupported(): boolean {
  return Boolean(getSpeechRecognitionCtor());
}

export function audioWorkletSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "AudioWorkletNode" in window &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

export function readConsent(): boolean {
  try {
    return window.localStorage.getItem(CONSENT_KEY) === "1";
  } catch {
    // Private browsing; ask again this session.
    return false;
  }
}

export function writeConsent(): void {
  try {
    window.localStorage.setItem(CONSENT_KEY, "1");
  } catch {
    // Private browsing; consent lasts for this page only.
  }
}

export function microphoneFailure(err: unknown): {
  status: VoiceStatus;
  error: string;
} {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return {
      status: "denied",
      error: "Microphone access was denied. You can type your answer instead.",
    };
  }
  if (name === "NotFoundError") {
    return {
      status: "unsupported",
      error: "No microphone was found. You can type your answer instead.",
    };
  }
  return {
    status: "error",
    error: "We couldn't start the microphone. You can type your answer instead.",
  };
}

export interface VoiceCapabilities {
  streamingAvailable: boolean;
  serverProviders: string[];
  streamProvider: string | null;
  streamMaxSeconds: number | null;
  inputMode: VoiceInputMode;
}

export function resolveVoiceCapabilities(
  voice: Health["voice"],
  browserSupported: boolean,
  workletSupported: boolean,
): VoiceCapabilities {
  const backendMode = voice?.stt_mode ?? "auto";
  const serverAvailable = voice?.server_available ?? false;
  const streamEnabled = Boolean(voice?.streaming?.enabled);
  // `browser` mode is an explicit opt-out of every server path.
  const canStream = streamEnabled && workletSupported && backendMode !== "browser";

  // Order: live stream, then server transcription, then browser STT.
  // The same provider is used across browsers, so scoring decisions do not
  // depend on which browser a candidate happens to use.
  let inputMode: VoiceInputMode;
  if (canStream) {
    inputMode = "stream";
  } else if (backendMode === "browser") {
    inputMode = browserSupported ? "browser" : "none";
  } else if (backendMode === "server") {
    inputMode = serverAvailable ? "server" : "none";
  } else if (serverAvailable) {
    inputMode = "server";
  } else if (browserSupported) {
    inputMode = "browser";
  } else {
    inputMode = "none";
  }

  return {
    streamingAvailable: canStream,
    serverProviders: serverAvailable ? (voice?.providers ?? []) : [],
    streamProvider: canStream
      ? (voice?.streaming?.provider ?? "deepgram")
      : null,
    streamMaxSeconds:
      voice?.streaming && voice.streaming.max_seconds > 0
        ? voice.streaming.max_seconds
        : null,
    inputMode,
  };
}

export function openVoiceSocket(
  url: string,
  ticket: string,
): Promise<WebSocket> {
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

export function releaseStreamTracks(streamRef: {
  current: MediaStream | null;
}): void {
  streamRef.current?.getTracks().forEach((track) => track.stop());
  streamRef.current = null;
}

export interface AudioCaptureRefs {
  capTimerRef: { current: ReturnType<typeof setTimeout> | null };
  workletRef: { current: AudioWorkletNode | null };
  sourceRef: { current: MediaStreamAudioSourceNode | null };
  gainRef: { current: GainNode | null };
  audioContextRef: { current: AudioContext | null };
  streamRef: { current: MediaStream | null };
}

export function releaseAudioCaptureRefs(refs: AudioCaptureRefs): void {
  if (refs.capTimerRef.current) {
    clearTimeout(refs.capTimerRef.current);
    refs.capTimerRef.current = null;
  }
  const worklet = refs.workletRef.current;
  refs.workletRef.current = null;
  if (worklet) {
    try {
      worklet.port.onmessage = null;
      worklet.disconnect();
    } catch {
      // Already disconnected.
    }
  }
  try {
    refs.sourceRef.current?.disconnect();
  } catch {
    // Ignored.
  }
  refs.sourceRef.current = null;
  try {
    refs.gainRef.current?.disconnect();
  } catch {
    // Ignored.
  }
  refs.gainRef.current = null;
  const context = refs.audioContextRef.current;
  refs.audioContextRef.current = null;
  if (context) {
    void context.close().catch(() => {
      // Already closed.
    });
  }
  releaseStreamTracks(refs.streamRef);
}

export function closeVoiceSocketRefs(wsRef: {
  current: WebSocket | null;
}): void {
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
}
