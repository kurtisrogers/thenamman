/**
 * Live tone preview on native Web Audio.
 *
 *   source → EQ/cab biquads → preGain → [shaper → wet] / [dry] → master
 *
 * EQ uses the same biquad recipe as the FIR target; the shaper curve matches the
 * downloaded .nam amplitude map. Full temporal accuracy is in the exported model.
 */

import type { EqParams } from "../nam/params";
import { eqBiquadChain } from "../nam/eq";

export type SourceType = "pluck" | "file" | "mic";

export class TonePreview {
  private ctx: AudioContext | null = null;
  private inputBus: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private shaper: WaveShaperNode | null = null;
  private wetGain: GainNode | null = null;
  private dryGain: GainNode | null = null;

  private bufferSource: AudioBufferSourceNode | null = null;
  private micNode: MediaStreamAudioSourceNode | null = null;
  private micStream: MediaStream | null = null;

  private pluckBuffer: AudioBuffer | null = null;
  private userBuffer: AudioBuffer | null = null;

  private curve = new Float32Array([-1, 0, 1]);
  private bypassed = false;
  private eq: EqParams = {
    low: 0,
    mid: 0,
    high: 0,
    cabSim: false,
    cabDepth: 0.35,
    cabPresence: 0.55,
  };

  playing = false;
  activeSource: SourceType | null = null;

  private async ensureGraph(): Promise<AudioContext> {
    if (this.ctx) {
      if (this.ctx.state === "suspended") await this.ctx.resume();
      return this.ctx;
    }

    const ctx = new AudioContext();
    const inputBus = ctx.createGain();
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

    let tail: AudioNode = inputBus;
    this.eqFilters = [];
    for (const spec of eqBiquadChain(this.eq)) {
      const f = ctx.createBiquadFilter();
      f.type = spec.type;
      f.frequency.value = spec.frequency;
      if (spec.q !== undefined) f.Q.value = spec.q;
      if (spec.gain !== undefined) f.gain.value = spec.gain;
      tail.connect(f);
      tail = f;
      this.eqFilters.push(f);
    }

    tail.connect(preGain);
    preGain.connect(shaper);
    shaper.connect(wetGain);
    preGain.connect(dryGain);
    wetGain.connect(master);
    dryGain.connect(master);
    master.connect(ctx.destination);

    this.ctx = ctx;
    this.inputBus = inputBus;
    this.shaper = shaper;
    this.wetGain = wetGain;
    this.dryGain = dryGain;
    return ctx;
  }

  setEq(eq: EqParams): void {
    this.eq = eq;
    if (this.eqFilters.length > 0 && this.eqFilters.length === eqBiquadChain(eq).length) {
      const chain = eqBiquadChain(eq);
      chain.forEach((spec, i) => {
        const f = this.eqFilters[i];
        f.type = spec.type;
        f.frequency.value = spec.frequency;
        f.Q.value = spec.q ?? 0.707;
        f.gain.value = spec.gain ?? 0;
      });
      return;
    }
    // Cab on/off changes filter count — rebuild on next playback.
    if (this.ctx) {
      this.stop();
      this.ctx.close();
      this.ctx = null;
      this.inputBus = null;
      this.eqFilters = [];
      this.shaper = null;
      this.wetGain = null;
      this.dryGain = null;
    }
  }

  setCurve(curve: Float32Array): void {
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

    const input = this.inputBus as GainNode;

    if (source === "mic") {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      this.micNode = ctx.createMediaStreamSource(this.micStream);
      this.micNode.connect(input);
    } else {
      const buffer = source === "file" ? this.userBuffer : this.getPluckBuffer(ctx);
      if (!buffer) throw new Error("No audio buffer available");
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.loop = true;
      node.connect(input);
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
