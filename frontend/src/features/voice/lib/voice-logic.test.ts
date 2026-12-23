import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";
import {
  MAX_VARIANTS_PER_LANGUAGE,
  connectionErrorMessage,
  describeAudioDestination,
  pickRecorderMime,
  prepareVoices,
  voiceErrorMessage,
} from "@/features/voice/lib/voice-logic";

function voice(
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("prepareVoices", () => {
  it("de-duplicates by voiceURI", () => {
    const result = prepareVoices([
      voice("English", "en-US", "same"),
      voice("English duplicate", "en-US", "same"),
    ]);
    expect(result.voices).toHaveLength(1);
  });

  it("drops speech-dispatcher variants when a base voice exists", () => {
    const result = prepareVoices([
      voice("English (America)", "en-US", "base"),
      voice("English (America)+Adam", "en-US", "adam"),
      voice("English (America)+Bob", "en-US", "bob"),
    ]);
    expect(result.voices.map((item) => item.voiceURI)).toEqual(["base"]);
  });

  it("keeps a bounded number of variants when no base voice exists", () => {
    const variants = Array.from({ length: 12 }, (_, index) =>
      voice(`English+${index}`, "en-US", `variant-${index}`),
    );
    expect(prepareVoices(variants).voices).toHaveLength(
      MAX_VARIANTS_PER_LANGUAGE,
    );
  });

  it("sorts English voices before other languages", () => {
    const result = prepareVoices([
      voice("Français", "fr-FR", "fr"),
      voice("English", "en-US", "en"),
    ]);
    expect(result.voices[0].voiceURI).toBe("en");
  });
});

describe("describeAudioDestination", () => {
  it("names the streaming provider", () => {
    expect(describeAudioDestination("stream", [], "deepgram")).toBe("Deepgram");
  });

  it("names the configured server providers", () => {
    expect(describeAudioDestination("server", ["groq", "openai"], null)).toBe(
      "Groq or OpenAI",
    );
    expect(describeAudioDestination("server", ["groq"], null)).toBe("Groq");
  });

  it("falls back to a generic server description", () => {
    expect(describeAudioDestination("server", [], null)).toBe(
      "a third-party transcription service",
    );
  });

  it("names the browser vendor for browser STT", () => {
    expect(describeAudioDestination("browser", [], null)).toContain("browser");
  });

  it("returns null when voice is unavailable", () => {
    expect(describeAudioDestination("none", [], null)).toBeNull();
  });
});

describe("voiceErrorMessage", () => {
  it("maps rate limiting and size errors to friendly text", () => {
    expect(voiceErrorMessage(new ApiError("429 slow", 429))).toContain(
      "rate-limited",
    );
    expect(voiceErrorMessage(new ApiError("413 big", 413))).toContain("too long");
  });

  it("keeps a generic error message and hides unknown errors", () => {
    expect(voiceErrorMessage(new Error("plain failure"))).toBe("plain failure");
    expect(voiceErrorMessage("nope")).toContain("transcribe");
  });
});

describe("pickRecorderMime", () => {
  it("returns undefined when MediaRecorder is unavailable", () => {
    vi.stubGlobal("MediaRecorder", undefined);
    expect(pickRecorderMime()).toBeUndefined();
  });

  it("picks the first supported container", () => {
    vi.stubGlobal("MediaRecorder", {
      isTypeSupported: (type: string) => type === "audio/webm;codecs=opus",
    });
    expect(pickRecorderMime()).toBe("audio/webm;codecs=opus");
  });
});

describe("connectionErrorMessage", () => {
  it("shows a friendly server message unchanged", () => {
    expect(
      connectionErrorMessage(new Error("Voice input is busy right now.")),
    ).toBe("Voice input is busy right now.");
  });

  it("hides internal transport details", () => {
    expect(connectionErrorMessage(new Error("Voice socket failed"))).toContain(
      "couldn't connect",
    );
  });
});
