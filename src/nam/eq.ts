import type { EqParams } from "./params";

const SAMPLE_RATE = 48000;
export const FIR_LENGTH = 128;

const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Biquad coefficients for Web Audio preview (native `BiquadFilterNode`). */
export interface BiquadSpec {
  type: BiquadFilterType;
  frequency: number;
  q?: number;
  gain?: number;
}

export function eqBiquadChain(eq: EqParams): BiquadSpec[] {
  const chain: BiquadSpec[] = [
    { type: "lowshelf", frequency: 120, gain: eq.low * 7 },
    { type: "peaking", frequency: 750, q: 0.9, gain: eq.mid * 9 },
    { type: "highshelf", frequency: 3200, gain: eq.high * 8 },
  ];

  if (eq.cabSim) {
    const hpHz = lerp(40, 180, clamp01(eq.cabDepth));
    const presHz = lerp(1500, 4500, clamp01(eq.cabPresence));
    const presGain = lerp(2, 9, clamp01(eq.cabPresence));
    chain.push({ type: "highpass", frequency: hpHz, q: 0.707 });
    chain.push({ type: "peaking", frequency: presHz, q: 1.1, gain: presGain });
    chain.push({ type: "highshelf", frequency: 6500, gain: -5 });
  }

  return chain;
}

export function eqMagnitudeAt(eq: EqParams, hz: number): number {
  let mag = 1;
  mag *= shelfMag(hz, 120, eq.low * 7, true);
  mag *= peakMag(hz, 750, 0.9, eq.mid * 9);
  mag *= shelfMag(hz, 3200, eq.high * 8, false);

  if (eq.cabSim) {
    const hpHz = lerp(40, 180, clamp01(eq.cabDepth));
    const presHz = lerp(1500, 4500, clamp01(eq.cabPresence));
    const presGain = lerp(2, 9, clamp01(eq.cabPresence));
    mag *= highpassMag(hz, hpHz);
    mag *= peakMag(hz, presHz, 1.1, presGain);
    mag *= shelfMag(hz, 6500, -5, false);
  }

  return mag;
}

function shelfMag(hz: number, f0: number, gainDb: number, isLow: boolean): number {
  if (gainDb === 0) return 1;
  const a = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / SAMPLE_RATE;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = (sin / 2) * Math.sqrt((a + 1 / a) * (1 / 0.707 - 1) + 2);
  const ap1 = a + 1;
  const am1 = a - 1;
  const twoSqrtAalpha = 2 * Math.sqrt(a) * alpha;

  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (isLow) {
    b0 = ap1 - am1 * cos + twoSqrtAalpha;
    b1 = 2 * (am1 - ap1 * cos);
    b2 = ap1 - am1 * cos - twoSqrtAalpha;
    a0 = ap1 + am1 * cos + twoSqrtAalpha;
    a1 = -2 * (am1 + ap1 * cos);
    a2 = ap1 + am1 * cos - twoSqrtAalpha;
  } else {
    b0 = ap1 + am1 * cos + twoSqrtAalpha;
    b1 = -2 * (am1 + ap1 * cos);
    b2 = ap1 + am1 * cos - twoSqrtAalpha;
    a0 = ap1 - am1 * cos + twoSqrtAalpha;
    a1 = 2 * (am1 - ap1 * cos);
    a2 = ap1 - am1 * cos - twoSqrtAalpha;
  }

  return biquadMag(hz, b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
}

function peakMag(hz: number, f0: number, q: number, gainDb: number): number {
  if (gainDb === 0) return 1;
  const a = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / SAMPLE_RATE;
  const alpha = Math.sin(w0) / (2 * q);
  const cos = Math.cos(w0);
  const b0 = 1 + alpha * a;
  const b1 = -2 * cos;
  const b2 = 1 - alpha * a;
  const a0 = 1 + alpha / a;
  const a1 = -2 * cos;
  const a2 = 1 - alpha / a;
  return biquadMag(hz, b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
}

function highpassMag(hz: number, f0: number): number {
  const w0 = (2 * Math.PI * f0) / SAMPLE_RATE;
  const alpha = Math.sin(w0) / (2 * 0.707);
  const cos = Math.cos(w0);
  const b0 = (1 + cos) / 2;
  const b1 = -(1 + cos);
  const b2 = (1 + cos) / 2;
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  return biquadMag(hz, b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
}

function biquadMag(
  hz: number,
  b0: number,
  b1: number,
  b2: number,
  a1: number,
  a2: number,
): number {
  const w = (2 * Math.PI * hz) / SAMPLE_RATE;
  const cos = Math.cos(w);
  const cos2 = Math.cos(2 * w);
  const sin = Math.sin(w);
  const sin2 = Math.sin(2 * w);
  const re = b0 + b1 * cos + b2 * cos2;
  const im = b1 * sin + b2 * sin2;
  const magB = Math.sqrt(re * re + im * im);
  const reA = 1 + a1 * cos + a2 * cos2;
  const imA = a1 * sin + a2 * sin2;
  const magA = Math.sqrt(reA * reA + imA * imA);
  return magB / magA;
}

export function designEqFir(eq: EqParams): Float64Array {
  const n = FIR_LENGTH;
  const half = Math.floor(n / 2);
  const ir = new Float64Array(n);

  for (let t = 0; t < n; t++) {
    let sum = 0;
    for (let k = 0; k < n; k++) {
      const f = (k <= half ? k : n - k) * (SAMPLE_RATE / n);
      const mag = eqMagnitudeAt(eq, f);
      sum += mag * Math.cos((2 * Math.PI * k * t) / n);
    }
    ir[t] = sum / n;
  }

  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    ir[i] *= w;
  }

  let energy = 0;
  for (let i = 0; i < n; i++) energy += ir[i] * ir[i];
  const scale = 0.92 / Math.sqrt(energy / n);
  for (let i = 0; i < n; i++) ir[i] *= scale;

  return ir;
}

export function convolveFir(input: Float64Array, fir: Float64Array): Float64Array {
  const pad = fir.length - 1;
  const ext = new Float64Array(pad + input.length);
  ext.set(input, pad);
  const out = new Float64Array(input.length);
  for (let t = 0; t < input.length; t++) {
    let acc = 0;
    for (let k = 0; k < fir.length; k++) {
      const idx = pad + t + k;
      if (idx >= ext.length) break;
      acc += fir[fir.length - 1 - k] * ext[idx];
    }
    out[t] = acc;
  }
  return out;
}

export function isEqNeutral(eq: EqParams): boolean {
  return (
    Math.abs(eq.low) < 0.02 &&
    Math.abs(eq.mid) < 0.02 &&
    Math.abs(eq.high) < 0.02 &&
    !eq.cabSim
  );
}

export function eqMagnitudeCurve(eq: EqParams, points = 96): Float32Array {
  const curve = new Float32Array(points);
  const minF = 30;
  const maxF = 16000;
  let peak = 1e-6;
  for (let i = 0; i < points; i++) {
    const f = minF * Math.pow(maxF / minF, i / (points - 1));
    peak = Math.max(peak, eqMagnitudeAt(eq, f));
  }
  for (let i = 0; i < points; i++) {
    const f = minF * Math.pow(maxF / minF, i / (points - 1));
    curve[i] = eqMagnitudeAt(eq, f) / peak;
  }
  return curve;
}
