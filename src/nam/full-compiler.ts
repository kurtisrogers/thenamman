import type { ToneParams } from "./params";
import { designEqFir, convolveFir, isEqNeutral } from "./eq";
import { EQ_ARRAY_CONFIG, packEqArrayWeights } from "./eq-weights";
import {
  compileShaperArrayFromParams,
  compileShaperOnly,
  SHAPER_ARRAY_CONFIG,
  targetCurve,
} from "./shaper";
import { runWaveNet, totalReceptiveField, type WaveNetConfig } from "./wavenet";

export interface CompiledTone {
  config: WaveNetConfig;
  weights: number[];
  /** Transfer curve (amplitude map) for UI + WaveShaper preview */
  curve: Float32Array;
  fitError: number;
}

function targetProcess(input: Float64Array, params: ToneParams): Float64Array {
  const fir = designEqFir(params.eq);
  const filtered = convolveFir(input, fir);
  const shape = targetCurve(params);
  const out = new Float64Array(input.length);
  for (let i = 0; i < input.length; i++) out[i] = shape(filtered[i]);
  return out;
}

function modelMse(
  config: WaveNetConfig,
  weights: number[],
  signals: Float64Array[],
  params: ToneParams,
): number {
  let sum = 0;
  let count = 0;
  for (const sig of signals) {
    const target = targetProcess(sig, params);
    const pred = runWaveNet(config, weights, sig, true);
    const n = Math.min(target.length, pred.length);
    for (let i = 0; i < n; i++) {
      const d = pred[i] - target[i];
      sum += d * d;
      count++;
    }
  }
  return sum / count;
}

function makeTrainingSignals(count: number, length: number): Float64Array[] {
  const signals: Float64Array[] = [];
  for (let s = 0; s < count; s++) {
    const sig = new Float64Array(length);
    for (let i = 0; i < length; i++) {
      // Mix of noise, sine, and a soft transient so EQ + shaper both matter.
      const t = i / 48000;
      const sine = Math.sin(2 * Math.PI * (82 + s * 37) * t) * 0.55;
      const noise = (Math.random() * 2 - 1) * 0.25;
      sig[i] = sine + noise;
    }
    signals.push(sig);
  }
  return signals;
}

function refineWeights(
  config: WaveNetConfig,
  weights: number[],
  params: ToneParams,
  iterations = 10,
): number[] {
  const rf = totalReceptiveField(config);
  const signals = makeTrainingSignals(3, rf + 96);
  let best = weights.slice();
  let bestMse = modelMse(config, best, signals, params);
  const step = 0.002;

  for (let iter = 0; iter < iterations; iter++) {
    for (let t = 0; t < 48; t++) {
      const w = Math.floor(Math.random() * best.length);
      for (const dir of [-1, 1]) {
        const trial = best.slice();
        trial[w] += dir * step;
        const mse = modelMse(config, trial, signals, params);
        if (mse < bestMse) {
          bestMse = mse;
          best = trial;
        }
      }
    }
  }

  return best;
}

export function compileTone(params: ToneParams, options?: { fast?: boolean }): CompiledTone {
  // Neutral EQ: export the proven single-array waveshaper (fast, exact).
  if (isEqNeutral(params.eq) && params.mix >= 0.98) {
    const shaper = compileShaperOnly(params);
    return {
      config: shaper.config as WaveNetConfig,
      weights: shaper.weights,
      curve: shaper.curve,
      fitError: shaper.fitError,
    };
  }

  const fir = designEqFir(params.eq);
  const eqWeights = packEqArrayWeights(fir);
  const shaper = compileShaperArrayFromParams(params);

  const config: WaveNetConfig = {
    layers: [
      EQ_ARRAY_CONFIG,
      { ...SHAPER_ARRAY_CONFIG, channels: shaper.channels },
    ],
    head: null,
    head_scale: 1,
  };

  let weights = [...eqWeights, ...shaper.weights, 1];

  const needsRefine = !isEqNeutral(params.eq) || params.mix < 0.98;
    weights = refineWeights(
    config,
    weights,
    params,
    options?.fast ? 6 : needsRefine ? 24 : 4,
  );

  const rf = totalReceptiveField(config);
  const probe = new Float64Array(rf + 120);
  for (let i = 0; i < probe.length; i++) {
    probe[i] = Math.sin((2 * Math.PI * 220 * i) / 48000) * 0.7;
  }
  const target = targetProcess(probe, params);
  const pred = runWaveNet(config, weights, probe, true);
  let sq = 0;
  for (let i = 0; i < probe.length; i++) {
    const d = pred[i] - target[i];
    sq += d * d;
  }
  const fitError = Math.sqrt(sq / probe.length);

  return { config, weights, curve: shaper.curve, fitError };
}

export { runWaveNet, totalReceptiveField } from "./wavenet";
