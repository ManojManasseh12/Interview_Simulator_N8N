interface RecorderContext {
  chunksRef: { current: Blob[] };
  startedAtRef: { current: number | null };
  recorderRef: { current: MediaRecorder | null };
  discardRef: { current: boolean };
  setLiveTranscript: (value: string) => void;
  releaseMicrophone: () => void;
  uploadClip: (blob: Blob, durationMs: number) => void;
}

export function attachRecorderHandlers(
  recorder: MediaRecorder,
  ctx: RecorderContext,
): void {
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) ctx.chunksRef.current.push(event.data);
  };
  recorder.onstop = () => {
    const chunkType =
      recorder.mimeType || ctx.chunksRef.current[0]?.type || "audio/webm";
    const blob = new Blob(ctx.chunksRef.current, { type: chunkType });
    const duration = ctx.startedAtRef.current
      ? Date.now() - ctx.startedAtRef.current
      : 0;
    ctx.startedAtRef.current = null;
    ctx.recorderRef.current = null;
    ctx.releaseMicrophone();
    ctx.setLiveTranscript("");
    if (ctx.discardRef.current) {
      ctx.discardRef.current = false;
      return;
    }
    ctx.uploadClip(blob, duration);
  };
}
