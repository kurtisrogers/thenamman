import { solveLeastSquares } from "./fit";
import type { ToneParams } from "./params";
import type { WaveNetLayerArrayConfig } from "./wavenet";

export type ToneCharacter = ToneParams["character"];

interface CharacterSpec {
  gain: [number, number];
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

const CURVE_RESOLUTION = 1024;

interface Basis {
  slopes: number[];
  centers: number[];
}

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

/** Ideal memoryless transfer curve (amplitude map after EQ). */
export function targetCurve(params: ToneParams): (x: number) => number {
  const spec = CHARACTERS[params.character];
  const gain = lerp(spec.gain[0], spec.gain[1], clamp01(params.drive));
  const hard = spec.hardness;
  const bias = params.asymmetry * 0.9;
  const dcOffset = Math.tanh(hard * bias);
  const rawShape = (x: number): number => Math.tanh(hard * (gain * x + bias)) - dcOffset;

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

export interface ShaperCompileResult {
  weights: number[];
  channels: number;
  curve: Float32Array;
  fitError: number;
}

export const SHAPER_ARRAY_CONFIG: WaveNetLayerArrayConfig = {
  input_size: 1,
  condition_size: 1,
  head_size: 1,
  channels: 0,
  kernel_size: 1,
  dilations: [1],
  activation: "Tanh",
  gated: false,
  head_bias: true,
};

function packShaperWeights(
  channels: number,
  A: number[],
  B: number[],
  headWeights: number[],
  headBias: number,
): number[] {
  const weights: number[] = [];
  for (let c = 0; c < channels; c++) weights.push(1);
  for (let o = 0; o < channels; o++) {
    for (let i = 0; i < channels; i++) weights.push(0);
  }
  for (let c = 0; c < channels; c++) weights.push(B[c]);
  for (let c = 0; c < channels; c++) weights.push(A[c]);
  for (let o = 0; o < channels; o++) {
    for (let i = 0; i < channels; i++) weights.push(0);
  }
  for (let c = 0; c < channels; c++) weights.push(0);
  for (let c = 0; c < channels; c++) weights.push(headWeights[c]);
  weights.push(headBias);
  return weights;
}

function fitTanhBasis(
  targetFn: (x: number) => number,
): { headWeights: number[]; headBias: number; fitError: number; slopes: number[]; centers: number[] } {
  const { slopes, centers } = buildBasis();
  const channels = slopes.length;

  const sampleCount = 600;
  const xs: number[] = new Array(sampleCount);
  const ys: number[] = new Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const x = -1.15 + (2.3 * i) / (sampleCount - 1);
    xs[i] = x;
    ys[i] = targetFn(x);
  }

  const designRow = (x: number): number[] => {
    const row = new Array(channels + 1);
    for (let c = 0; c < channels; c++) {
      row[c] = Math.tanh(slopes[c] * (x - centers[c]));
    }
    row[channels] = 1;
    return row;
  };

  const design: number[][] = xs.map(designRow);
  const originWeight = Math.sqrt(400);
  design.push(designRow(0).map((v) => v * originWeight));
  ys.push(0);

  const coeffs = solveLeastSquares(design, ys, 1e-7);
  const headWeights = coeffs.slice(0, channels);
  const headBias = coeffs[channels];

  const model = (x: number): number => {
    let acc = headBias;
    for (let c = 0; c < channels; c++) {
      acc += headWeights[c] * Math.tanh(slopes[c] * (x - centers[c]));
    }
    return acc;
  };

  let sqSum = 0;
  for (let i = 0; i < sampleCount; i++) {
    const d = model(xs[i]) - ys[i];
    sqSum += d * d;
  }

  return { headWeights, headBias, fitError: Math.sqrt(sqSum / sampleCount), slopes, centers };
}

/** Shaper stage for the two-array model (delta curve for head accumulation). */
export function compileShaperArrayFromParams(params: ToneParams): ShaperCompileResult {
  const shape = targetCurve(params);
  const delta = (x: number): number => shape(x) - x;
  const fit = fitTanhBasis(delta);
  const A = fit.slopes;
  const B = fit.slopes.map((s, c) => -s * fit.centers[c]);
  const weights = packShaperWeights(fit.slopes.length, A, B, fit.headWeights, fit.headBias);

  const curve = new Float32Array(CURVE_RESOLUTION);
  for (let i = 0; i < CURVE_RESOLUTION; i++) {
    const x = -1 + (2 * i) / (CURVE_RESOLUTION - 1);
    curve[i] = shape(x);
  }

  return { weights, channels: fit.slopes.length, curve, fitError: fit.fitError };
}

/** Memoryless shaper only (single layer array) — used by regression tests. */
export function compileShaperOnly(params: ToneParams): ShaperCompileResult & {
  config: { layers: WaveNetLayerArrayConfig[]; head: null; head_scale: number };
} {
  const shape = targetCurve(params);
  const fit = fitTanhBasis(shape);
  const A = fit.slopes;
  const B = fit.slopes.map((s, c) => -s * fit.centers[c]);
  const weights = packShaperWeights(fit.slopes.length, A, B, fit.headWeights, fit.headBias);

  const curve = new Float32Array(CURVE_RESOLUTION);
  for (let i = 0; i < CURVE_RESOLUTION; i++) {
    const x = -1 + (2 * i) / (CURVE_RESOLUTION - 1);
    curve[i] = shape(x);
  }

  const config = {
    layers: [{ ...SHAPER_ARRAY_CONFIG, channels: fit.slopes.length }],
    head: null,
    head_scale: 1,
  };

  return {
    weights: [...weights, 1],
    channels: fit.slopes.length,
    curve,
    fitError: fit.fitError,
    config,
  };
}
