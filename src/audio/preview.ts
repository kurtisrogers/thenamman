/**
 * Live tone preview built entirely on native Web Audio. The heart of it is a
 * `WaveShaperNode` fed the *exact* transfer curve we bake into the .nam file,
 * so what you hear here is what the pedal will do (for this memoryless model).
 *
 * Signal graph:
 *   source -> preGain -> [ shaper -> wetGain ] \
 *                        [ ----------> dryGain ] -> master -> destination
 * Bypass just crossfades wet/dry so A/B is click-free.
 */

export type SourceType = "pluck" | "file" | "mic";

export class TonePreview {
  private ctx: AudioContext | null = null;
  private shaper: WaveShaperNode | null = null;
  private preGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private dryGain: GainNode | null = null;

  private bufferSource: AudioBufferSourceNode | null = null;
  private micNode: MediaStreamAudioSourceNode | null = null;
  private micStream: MediaStream | null = null;

  private pluckBuffer: AudioBuffer | null = null;
  private userBuffer: AudioBuffer | null = null;

  private curve = new Float32Array([-1, 0, 1]);
  private bypassed = false;

  playing = false;
  activeSource: SourceType | null = null;

  private async ensureGraph(): Promise<AudioContext> {
    if (this.ctx) {
      if (this.ctx.state === "suspended") await this.ctx.resume();
      return this.ctx;
    }
    const ctx = new AudioContext();
    const shaper = ctx.createWaveShaper();
    shaper.oversample = "4x";
    shaper.curve = this.curve;

    const preGain = ctx.createGain();
    const wetGain = ctx.createGain();
    const dryGain = ctx.createGain();
    const master = ctx.createGain();

    preGain.gain.value = 1;
    wetGain.gain.value = this.bypassed ? 0 : 1;
    dryGain.gain.value = this.bypassed ? 1 : 0;
    master.gain.value = 0.9;

    preGain.connect(shaper);
    shaper.connect(wetGain);
    preGain.connect(dryGain);
    wetGain.connect(master);
    dryGain.connect(master);
    master.connect(ctx.destination);

    this.ctx = ctx;
    this.shaper = shaper;
    this.preGain = preGain;
    this.wetGain = wetGain;
    this.dryGain = dryGain;
    return ctx;
  }

  setCurve(curve: Float32Array): void {
    // WaveShaperNode wants a copy it owns; clamp to the node's [-1, 1] domain.
    const copy = new Float32Array(curve.length);
    for (let i = 0; i < curve.length; i++) {
      const v = curve[i];
      copy[i] = v < -1 ? -1 : v > 1 ? 1 : v;
    }
    this.curve = copy;
    if (this.shaper) this.shaper.curve = copy;
  }

  setBypass(bypassed: boolean): void {
    this.bypassed = bypassed;
    if (this.wetGain && this.dryGain && this.ctx) {
      const t = this.ctx.currentTime;
      this.wetGain.gain.setTargetAtTime(bypassed ? 0 : 1, t, 0.01);
      this.dryGain.gain.setTargetAtTime(bypassed ? 1 : 0, t, 0.01);
    }
  }

  isBypassed(): boolean {
    return this.bypassed;
  }

  async loadFile(file: File): Promise<void> {
    const ctx = await this.ensureGraph();
    const data = await file.arrayBuffer();
    this.userBuffer = await ctx.decodeAudioData(data);
  }

  hasUserFile(): boolean {
    return this.userBuffer !== null;
  }

  async play(source: SourceType): Promise<void> {
    const ctx = await this.ensureGraph();
    this.stopSources();

    if (source === "mic") {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      this.micNode = ctx.createMediaStreamSource(this.micStream);
      this.micNode.connect(this.preGain as GainNode);
    } else {
      const buffer = source === "file" ? this.userBuffer : this.getPluckBuffer(ctx);
      if (!buffer) throw new Error("No audio buffer available");
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.loop = true;
      node.connect(this.preGain as GainNode);
      node.start();
      this.bufferSource = node;
    }

    this.playing = true;
    this.activeSource = source;
  }

  stop(): void {
    this.stopSources();
    this.playing = false;
    this.activeSource = null;
  }

  private stopSources(): void {
    if (this.bufferSource) {
      try {
        this.bufferSource.stop();
      } catch {
        /* already stopped */
      }
      this.bufferSource.disconnect();
      this.bufferSource = null;
    }
    if (this.micNode) {
      this.micNode.disconnect();
      this.micNode = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  private getPluckBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.pluckBuffer) this.pluckBuffer = renderRiff(ctx);
    return this.pluckBuffer;
  }
}

/** MIDI-ish note frequencies for a short, chuggy riff (drop-friendly). */
const RIFF: { freq: number; at: number; dur: number; gain: number }[] = (() => {
  const E2 = 82.41;
  const G2 = 97.999;
  const A2 = 110.0;
  const B2 = 123.47;
  const D3 = 146.83;
  const notes = [E2, E2, G2, E2, A2, E2, B2, D3, A2, G2, E2, E2];
  const step = 0.28;
  return notes.map((freq, i) => ({
    freq,
    at: i * step,
    dur: step * 1.6,
    gain: i % 4 === 0 ? 0.95 : 0.7,
  }));
})();

/** Render a looping guitar-ish phrase with Karplus–Strong string synthesis. */
function renderRiff(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const totalDur = RIFF[RIFF.length - 1].at + RIFF[RIFF.length - 1].dur + 0.1;
  const length = Math.ceil(totalDur * sr);
  const buffer = ctx.createBuffer(1, length, sr);
  const out = buffer.getChannelData(0);

  for (const note of RIFF) {
    const start = Math.floor(note.at * sr);
    karplusStrong(out, start, note.freq, note.dur, note.gain, sr);
  }

  // Normalise to avoid clipping before the shaper.
  let peak = 1e-6;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(out[i]));
  const norm = 0.9 / peak;
  for (let i = 0; i < length; i++) out[i] *= norm;

  return buffer;
}

function karplusStrong(
  out: Float32Array,
  start: number,
  freq: number,
  dur: number,
  gain: number,
  sr: number,
): void {
  const n = Math.max(2, Math.round(sr / freq));
  const delay = new Float32Array(n);
  for (let i = 0; i < n; i++) delay[i] = Math.random() * 2 - 1;

  const samples = Math.floor(dur * sr);
  const decay = 0.996;
  let idx = 0;
  for (let i = 0; i < samples; i++) {
    const pos = start + i;
    if (pos >= out.length) break;
    const current = delay[idx];
    out[pos] += current * gain;
    const nextIdx = (idx + 1) % n;
    delay[idx] = decay * 0.5 * (current + delay[nextIdx]);
    idx = nextIdx;
  }
}
