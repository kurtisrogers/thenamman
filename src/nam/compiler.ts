/**
 * Tone compiler: musical controls -> target transfer curve -> exact NAM WaveNet.
 *
 * The generated model is a single-layer, kernel-size-1 WaveNet. With a 1x1
 * kernel every sample is processed independently, so the whole network reduces
 * to a memoryless waveshaper:
 *
 *     f(x) = headScale * ( Σ_c h_c · tanh(A_c · x + B_c) + headBias )
 *
 * That is exactly a one-hidden-layer tanh network — a universal approximator of
 * any smooth transfer curve — which is precisely the class of "tone" a boost /
 * overdrive / distortion / fuzz pedal capture represents. Because the curve is
 * memoryless it also maps 1:1 onto a native Web Audio `WaveShaperNode`, so the
 * in-browser preview is bit-for-bit the same shape as the downloaded model.
 */

import { solveLeastSquares } from "./fit";
import type { WaveNetConfig } from "./wavenet";

export type ToneCharacter = "clean" | "overdrive" | "distortion" | "fuzz";

export interface ToneParams {
  name: string;
  character: ToneCharacter;
  /** 0..1 input gain into the shaper */
  drive: number;
  /** -1..1 DC bias -> asymmetric clipping -> even harmonics */
  asymmetry: number;
  /** 0..1 output level */
  level: number;
  /** 0..1 dry/wet blend (0 = clean signal, 1 = fully shaped) */
  mix: number;
}

export const DEFAULT_TONE: ToneParams = {
  name: "Capy Crunch",
  character: "overdrive",
  drive: 0.5,
  asymmetry: 0.15,
  level: 0.7,
  mix: 1,
};

interface CharacterSpec {
  /** drive gain range [min, max] mapped from the drive control */
  gain: [number, number];
  /** shaper "hardness" fed into tanh */
  hardness: number;
}

const CHARACTERS: Record<ToneCharacter, CharacterSpec> = {
  clean: { gain: [1, 4], hardness: 0.8 },
  overdrive: { gain: [3, 16], hardness: 1.0 },
  distortion: { gain: [6, 28], hardness: 1.3 },
  fuzz: { gain: [10, 34], hardness: 1.4 },
};

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);

/**
 * The idealised transfer function the model should reproduce, defined for input
 * in roughly [-1, 1]. Silence maps to silence (DC removed) so the curve is safe.
 */
export function targetCurve(params: ToneParams): (x: number) => number {
  const spec = CHARACTERS[params.character];
  const gain = lerp(spec.gain[0], spec.gain[1], clamp01(params.drive));
  const hard = spec.hardness;
  const bias = params.asymmetry * 0.9;
  const dcOffset = Math.tanh(hard * bias);

  const rawShape = (x: number): number => Math.tanh(hard * (gain * x + bias)) - dcOffset;

  // Normalise the wet path so it peaks near unity across the working range.
  let peak = 1e-6;
  for (let i = 0; i <= 256; i++) {
    const x = -1 + (2 * i) / 256;
    peak = Math.max(peak, Math.abs(rawShape(x)));
  }

  const mix = clamp01(params.mix);
  const level = clamp01(params.level);

  return (x: number): number => {
    const wet = rawShape(x) / peak;
    const dry = x;
    return level * (mix * wet + (1 - mix) * dry);
  };
}

interface Basis {
  /** slope A_c for each hidden channel */
  slopes: number[];
  /** center used to derive bias B_c = -A_c * center */
  centers: number[];
}

/**
 * A fixed, well-conditioned tanh basis. Broad, gentle tanhs span the whole
 * range while a denser cluster of steep tanhs near the origin captures the
 * sharp clipping knees of distortion and fuzz (whose knees sit close to 0).
 */
function buildBasis(): Basis {
  const slopes: number[] = [];
  const centers: number[] = [];

  const add = (slopeScales: number[], cs: number[]): void => {
    for (const s of slopeScales) {
      for (const c of cs) {
        slopes.push(s);
        centers.push(c);
      }
    }
  };

  const broad: number[] = [];
  for (let i = 0; i < 9; i++) broad.push(-1.1 + (2.2 * i) / 8);
  add([0.7, 1.8, 4.5], broad);

  const fine: number[] = [];
  for (let i = 0; i < 9; i++) fine.push(-0.4 + (0.8 * i) / 8);
  add([11, 26, 55], fine);

  return { slopes, centers };
}

export interface CompiledTone {
  config: WaveNetConfig;
  weights: number[];
  /** transfer-curve samples over [-1, 1] for UI + WaveShaperNode */
  curve: Float32Array;
  /** RMS error of the fit vs. the target (sanity metric) */
  fitError: number;
}

const CURVE_RESOLUTION = 1024;

/**
 * Compile tone params into a ready-to-serialise WaveNet (config + flat weights).
 */
export function compileTone(params: ToneParams): CompiledTone {
  const target = targetCurve(params);
  const { slopes, centers } = buildBasis();
  const channels = slopes.length;

  // Fit h_c (+ constant) to the target over a dense grid.
  const sampleCount = 600;
  const xs: number[] = new Array(sampleCount);
  const ys: number[] = new Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const x = -1.15 + (2.3 * i) / (sampleCount - 1);
    xs[i] = x;
    ys[i] = target(x);
  }

  const designRow = (x: number): number[] => {
    const row = new Array(channels + 1);
    for (let c = 0; c < channels; c++) {
      row[c] = Math.tanh(slopes[c] * (x - centers[c]));
    }
    row[channels] = 1; // constant -> head bias
    return row;
  };

  // design columns: [tanh basis..., constant]
  const design: number[][] = xs.map(designRow);

  // Heavily-weighted constraint row pinning f(0) = 0 (silence -> silence)
  // without disturbing the overall fit.
  const originWeight = Math.sqrt(400);
  design.push(designRow(0).map((v) => v * originWeight));
  ys.push(0);

  const coeffs = solveLeastSquares(design, ys, 1e-7);
  const headWeights = coeffs.slice(0, channels);
  const headBias = coeffs[channels];

  // Evaluate the fitted model f(x) = Σ h_c tanh(A_c x + B_c) + headBias.
  const model = (x: number): number => {
    let acc = headBias;
    for (let c = 0; c < channels; c++) {
      acc += headWeights[c] * Math.tanh(slopes[c] * (x - centers[c]));
    }
    return acc;
  };

  // Fit error (RMS) over the grid.
  let sqSum = 0;
  for (let i = 0; i < sampleCount; i++) {
    const d = model(xs[i]) - ys[i];
    sqSum += d * d;
  }
  const fitError = Math.sqrt(sqSum / sampleCount);

  // Transfer curve samples for UI + WaveShaperNode (domain [-1, 1]).
  const curve = new Float32Array(CURVE_RESOLUTION);
  for (let i = 0; i < CURVE_RESOLUTION; i++) {
    const x = -1 + (2 * i) / (CURVE_RESOLUTION - 1);
    curve[i] = model(x);
  }

  // Assemble WaveNet weights in the exact NAM export order.
  const A = slopes; // A_c = slope
  const B = slopes.map((s, c) => -s * centers[c]); // B_c = -A_c * center

  const config: WaveNetConfig = {
    layers: [
      {
        input_size: 1,
        condition_size: 1,
        head_size: 1,
        channels,
        kernel_size: 1,
        dilations: [1],
        activation: "Tanh",
        gated: false,
        head_bias: true,
      },
    ],
    head: null,
    head_scale: 1,
  };

  const weights: number[] = [];
  // 1) rechannel Conv1d(1 -> channels, k1, bias=false): copy input to every channel
  for (let c = 0; c < channels; c++) weights.push(1);
  // 2) single layer:
  //    a) conv Conv1d(channels -> channels, k1, bias=true): zero weights, bias = B
  for (let o = 0; o < channels; o++) {
    for (let i = 0; i < channels; i++) weights.push(0);
  }
  for (let c = 0; c < channels; c++) weights.push(B[c]);
  //    b) input_mixer Conv1d(1 -> channels, k1, bias=false): weight = A (slope)
  for (let c = 0; c < channels; c++) weights.push(A[c]);
  //    c) 1x1 Conv1d(channels -> channels, k1, bias=true): unused (single layer) -> zeros
  for (let o = 0; o < channels; o++) {
    for (let i = 0; i < channels; i++) weights.push(0);
  }
  for (let c = 0; c < channels; c++) weights.push(0);
  // 3) head_rechannel Conv1d(channels -> 1, k1, bias=true): weight = h, bias = headBias
  for (let c = 0; c < channels; c++) weights.push(headWeights[c]);
  weights.push(headBias);
  // 4) head_scale
  weights.push(1);

  return { config, weights, curve, fitError };
}
