// Browser audio plumbing for the Live API:
//   mic -> (optional injected noise) -> 16 kHz PCM16 chunks -> onChunk(base64)
//   base64 PCM16 24 kHz from the model -> gapless playback, flushable on barge-in.

const WORKLET = `
class PcmCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(640); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const s = Math.max(-1, Math.min(1, ch[i]));
      this.buf[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice(0).buffer, []); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
`;

function toBase64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

// Café-style background: pink noise plus slow amplitude wobble that reads as distant chatter.
function makeNoiseBuffer(ctx: AudioContext, seconds = 4) {
  const len = ctx.sampleRate * seconds;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    const pink = (b0 + b1 + b2 + w * 0.1848) * 0.11;
    const babble = 0.6 + 0.4 * Math.sin((i / ctx.sampleRate) * 2 * Math.PI * 3.1) * Math.sin((i / ctx.sampleRate) * 2 * Math.PI * 0.7);
    d[i] = pink * babble;
  }
  return buf;
}

export class MicCapture {
  private ctx?: AudioContext;
  private stream?: MediaStream;
  private node?: AudioWorkletNode;
  private noiseGain?: GainNode;
  analyser?: AnalyserNode;

  async start(onChunk: (b64: string) => void) {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.ctx = new AudioContext({ sampleRate: 16000 });
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    await this.ctx.audioWorklet.addModule(url);
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "pcm-capture");
    this.node.port.onmessage = (e) => onChunk(toBase64(e.data as ArrayBuffer));

    // Analyser sits on the clean mic so latency and the level meter ignore injected noise.
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    src.connect(this.analyser);
    src.connect(this.node);

    const noise = this.ctx.createBufferSource();
    noise.buffer = makeNoiseBuffer(this.ctx);
    noise.loop = true;
    this.noiseGain = this.ctx.createGain();
    this.noiseGain.gain.value = 0;
    noise.connect(this.noiseGain).connect(this.node);
    noise.start();

    // Worklets only run when connected to a destination; route through a muted gain.
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    this.node.connect(mute).connect(this.ctx.destination);
  }

  setNoise(level: number) {
    if (this.noiseGain) this.noiseGain.gain.value = level;
  }

  level() {
    if (!this.analyser) return 0;
    const a = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(a);
    let sum = 0;
    for (const v of a) sum += v * v;
    return Math.sqrt(sum / a.length);
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
    this.ctx = undefined;
  }
}

export class PcmPlayer {
  private ctx?: AudioContext;
  private next = 0;
  private sources = new Set<AudioBufferSourceNode>();
  analyser?: AnalyserNode;

  private ensure() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: 24000 });
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  async resume() {
    await this.ensure().resume();
  }

  play(b64: string) {
    const ctx = this.ensure();
    const pcm = new Int16Array(fromBase64(b64));
    const buf = ctx.createBuffer(1, pcm.length, 24000);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.analyser!);
    this.next = Math.max(this.next, ctx.currentTime + 0.02);
    src.start(this.next);
    this.next += buf.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  // Barge-in: drop everything queued so the agent stops talking immediately.
  flush() {
    this.sources.forEach((s) => {
      try {
        s.stop();
      } catch {}
    });
    this.sources.clear();
    if (this.ctx) this.next = this.ctx.currentTime;
  }

  get speaking() {
    return this.sources.size > 0;
  }

  level() {
    if (!this.analyser) return 0;
    const a = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(a);
    let sum = 0;
    for (const v of a) sum += v * v;
    return Math.sqrt(sum / a.length);
  }

  close() {
    this.flush();
    this.ctx?.close();
    this.ctx = undefined;
  }
}
