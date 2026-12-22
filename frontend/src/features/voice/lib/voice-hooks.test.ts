import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Health } from "@/lib/api";
import { useStt } from "@/features/voice/hooks/use-stt";
import { useTts } from "@/features/voice/hooks/use-tts";

function fakeVoice(
  name: string,
  lang: string,
  voiceURI = name,
): SpeechSynthesisVoice {
  return {
    name,
    lang,
    voiceURI,
    default: false,
    localService: true,
  } as SpeechSynthesisVoice;
}

function stubSpeechSynthesis(voices: SpeechSynthesisVoice[] = []) {
  const synth = {
    getVoices: vi.fn(() => voices),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    speak: vi.fn(),
    cancel: vi.fn(),
  };
  vi.stubGlobal("speechSynthesis", synth);
  return synth;
}

function health(voice: Health["voice"]): Health {
  return { ok: true, voice } as Health;
}

const STREAMING = {
  enabled: true,
  provider: "deepgram",
  sample_rate: 16000,
  max_seconds: 120,
  max_frame_bytes: 320,
};

beforeEach(() => {
  window.localStorage.clear();
  stubSpeechSynthesis([fakeVoice("English", "en-US", "en")]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (window as { webkitSpeechRecognition?: unknown })
    .webkitSpeechRecognition;
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: undefined,
  });
});

describe("useTts", () => {
  it("persists mute changes", () => {
    const { result } = renderHook(() => useTts());
    expect(result.current.muted).toBe(false);

    act(() => result.current.toggleMuted());

    expect(result.current.muted).toBe(true);
    expect(window.localStorage.getItem("interview-voice-muted")).toBe("1");
  });

  it("clamps and persists reading speed", () => {
    const { result } = renderHook(() => useTts());

    act(() => result.current.setReadingRate(9));

    expect(result.current.rate).toBe(2);
    expect(window.localStorage.getItem("interview-voice-rate")).toBe("2");
  });

  it("exposes the prepared browser voice list", async () => {
    const { result } = renderHook(() => useTts());
    await waitFor(() => expect(result.current.voices).toHaveLength(1));
    expect(result.current.selectedVoiceURI).toBe("");
  });
});

describe("useStt capability order", () => {
  it("prefers server transcription over browser STT in auto mode", async () => {
    vi.spyOn(api, "health").mockResolvedValue(
      health({
        stt_mode: "auto",
        server_available: true,
        providers: ["groq"],
        max_seconds: 120,
        max_bytes: 5_242_880,
        streaming: { ...STREAMING, enabled: false, provider: null },
      }),
    );
    // Browser STT exists too, so the old order would have chosen it.
    (window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition =
      class {};

    const { result } = renderHook(() =>
      useStt({ sessionId: "s", enabled: true, onTranscript: () => {} }),
    );

    await waitFor(() => expect(result.current.inputMode).toBe("server"));
    expect(result.current.audioDestination).toBe("Groq");
  });

  it("prefers live streaming when it is enabled", async () => {
    vi.stubGlobal("AudioWorkletNode", class {});
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });
    vi.spyOn(api, "health").mockResolvedValue(
      health({
        stt_mode: "auto",
        server_available: true,
        providers: ["groq"],
        max_seconds: 120,
        max_bytes: 5_242_880,
        streaming: STREAMING,
      }),
    );

    const { result } = renderHook(() =>
      useStt({ sessionId: "s", enabled: true, onTranscript: () => {} }),
    );

    await waitFor(() => expect(result.current.inputMode).toBe("stream"));
    expect(result.current.audioDestination).toBe("Deepgram");
  });

  it("honours an explicit browser-only mode", async () => {
    (window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition =
      class {};
    vi.spyOn(api, "health").mockResolvedValue(
      health({
        stt_mode: "browser",
        server_available: false,
        providers: [],
        max_seconds: 120,
        max_bytes: 5_242_880,
        streaming: { ...STREAMING, enabled: false, provider: null },
      }),
    );

    const { result } = renderHook(() =>
      useStt({ sessionId: "s", enabled: true, onTranscript: () => {} }),
    );

    await waitFor(() => expect(result.current.inputMode).toBe("browser"));
  });
});
