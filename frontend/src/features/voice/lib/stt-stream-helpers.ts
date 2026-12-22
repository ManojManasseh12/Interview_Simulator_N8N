import type { AudioWindow } from "@/features/voice/lib/stt-support";

interface StreamSocketContext {
  setError: (message: string) => void;
  finishStreaming: (outcome: "review" | "error" | "idle") => void;
  applyStreamTranscript: (text: string) => void;
  stoppingRef: { current: boolean };
}

export function attachStreamSocketHandlers(
  socket: WebSocket,
  ctx: StreamSocketContext,
): void {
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
      ctx.applyStreamTranscript(text);
    } else if (type === "error") {
      ctx.setError(
        text || "Live transcription stopped. You can type your answer.",
      );
      ctx.finishStreaming("error");
    } else if (type === "done") {
      ctx.finishStreaming("review");
    }
  };
  socket.onerror = () => {
    if (ctx.stoppingRef.current) return;
    ctx.setError(
      "Live voice connection failed. You can type your answer or try again.",
    );
    ctx.finishStreaming("error");
  };
  socket.onclose = () => {
    if (ctx.stoppingRef.current) return;
    ctx.setError(
      "Live voice connection was lost. You can type your answer or try again.",
    );
    ctx.finishStreaming("error");
  };
}

interface AudioPipelineRefs {
  audioContextRef: { current: AudioContext | null };
  sourceRef: { current: MediaStreamAudioSourceNode | null };
  workletRef: { current: AudioWorkletNode | null };
  gainRef: { current: GainNode | null };
  wsRef: { current: WebSocket | null };
}

export async function startAudioPipeline({
  media,
  sampleRate,
  isCurrent,
  refs,
}: {
  media: MediaStream;
  sampleRate: number;
  isCurrent: () => boolean;
  refs: AudioPipelineRefs;
}): Promise<boolean> {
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
      return false;
    }
    const source = context.createMediaStreamSource(media);
    const worklet = new AudioWorkletNode(context, "pcm16-processor", {
      processorOptions: {
        targetRate: sampleRate,
        chunkSamples: Math.max(160, Math.round(sampleRate * 0.1)),
      },
    });
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(worklet);
    worklet.connect(gain);
    gain.connect(context.destination);

    refs.audioContextRef.current = context;
    refs.sourceRef.current = source;
    refs.workletRef.current = worklet;
    refs.gainRef.current = gain;

    worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      const active = refs.wsRef.current;
      if (!active || active.readyState !== WebSocket.OPEN) return;
      if (active.bufferedAmount > 1_000_000) return;
      active.send(event.data);
    };
    return true;
  } catch {
    return false;
  }
}
