/**
 * Mono PCM16 capture for the live voice WebSocket.
 *
 * Runs on the audio rendering thread. It mixes all input channels to mono,
 * resamples from the AudioContext rate to the provider's rate with linear
 * interpolation, then posts 16-bit little-endian chunks to the main thread.
 *
 * The main thread sends each posted ArrayBuffer as one binary WebSocket frame.
 */
class PCM16Processor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetRate = opts.targetRate || 16000;
    // Default to ~100 ms chunks at the target rate.
    this.chunkSamples =
      opts.chunkSamples || Math.max(160, Math.round(this.targetRate * 0.1));
    this.leftover = new Float32Array(0);
    this.phase = 0;
    this.pending = new Int16Array(this.chunkSamples);
    this.offset = 0;
    this.port.onmessage = (event) => {
      if (event.data && event.data.type === "flush") this.flush();
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0] || input[0].length === 0) {
      return true;
    }
    const frames = input[0].length;
    const mono = input.length === 1 ? input[0] : this.mixToMono(input, frames);
    this.resample(mono);
    return true;
  }

  mixToMono(input, frames) {
    const mono = new Float32Array(frames);
    for (let channel = 0; channel < input.length; channel += 1) {
      const data = input[channel];
      for (let i = 0; i < frames; i += 1) mono[i] += data[i];
    }
    for (let i = 0; i < frames; i += 1) mono[i] /= input.length;
    return mono;
  }

  resample(mono) {
    const combined = new Float32Array(this.leftover.length + mono.length);
    combined.set(this.leftover, 0);
    combined.set(mono, this.leftover.length);

    const step = sampleRate / this.targetRate;
    let position = this.phase;
    while (position + 1 < combined.length) {
      const index = Math.floor(position);
      const fraction = position - index;
      const sample =
        combined[index] + (combined[index + 1] - combined[index]) * fraction;
      this.pushSample(sample);
      position += step;
    }

    const consumed = Math.min(Math.floor(position), combined.length);
    this.leftover = combined.slice(consumed);
    this.phase = position - consumed;
  }

  pushSample(sample) {
    const clamped = sample < -1 ? -1 : sample > 1 ? 1 : sample;
    this.pending[this.offset] =
      clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    this.offset += 1;
    if (this.offset >= this.chunkSamples) this.flush();
  }

  flush() {
    if (this.offset === 0) return;
    const chunk = this.pending.slice(0, this.offset);
    this.pending = new Int16Array(this.chunkSamples);
    this.offset = 0;
    this.port.postMessage(chunk.buffer, [chunk.buffer]);
  }
}

registerProcessor("pcm16-processor", PCM16Processor);
