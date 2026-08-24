import { describe, expect, it } from "vitest";
import { DEFAULT_EQ, type ToneParams } from "../src/nam/params";
import { compileShaperOnly } from "../src/nam/shaper";
import { compileTone } from "../src/nam/full-compiler";
import { runWaveNet } from "../src/nam/wavenet";
import { buildNamFile } from "../src/nam/export";

const BASE_TONE: Omit<ToneParams, "name"> = {
  character: "overdrive",
  drive: 0.5,
  asymmetry: 0.2,
  level: 0.7,
  mix: 1,
  eq: { ...DEFAULT_EQ },
};

const SHAPER_TONES: ToneParams[] = [
  { name: "Clean Capy", ...BASE_TONE, character: "clean", drive: 0.2, asymmetry: 0 },
  { name: "Warm OD", ...BASE_TONE },
  { name: "Big Dist", ...BASE_TONE, character: "distortion", drive: 0.8, asymmetry: -0.3, mix: 0.9 },
  { name: "Fuzz Bara", ...BASE_TONE, character: "fuzz", drive: 0.9, asymmetry: 0.4 },
  { name: "Blend", ...BASE_TONE, character: "distortion", drive: 0.6, asymmetry: 0, mix: 0.5 },
];

describe("memoryless shaper (single array)", () => {
  for (const tone of SHAPER_TONES) {
    it(`forward pass matches curve for "${tone.name}"`, () => {
      const compiled = compileShaperOnly(tone);
      const n = compiled.curve.length;
      const step = 37;
      const xs: number[] = [];
      const idxs: number[] = [];
      for (let idx = 0; idx < n; idx += step) {
        idxs.push(idx);
        xs.push(-1 + (2 * idx) / (n - 1));
      }
      const out = runWaveNet(compiled.config, compiled.weights, Float64Array.from(xs), true);
      for (let i = 0; i < xs.length; i++) {
        expect(Math.abs(out[i] - compiled.curve[idxs[i]])).toBeLessThan(0.06);
      }
    });

    it(`silence maps to silence for "${tone.name}"`, () => {
      const compiled = compileShaperOnly(tone);
      const out = runWaveNet(compiled.config, compiled.weights, Float64Array.from([0]), true);
      expect(Math.abs(out[0])).toBeLessThan(0.02);
    });
  }
});

describe("full EQ + shaper model", () => {
  it("uses two layer arrays when EQ/cab is active", () => {
    const { file } = buildNamFile({
      name: "Test",
      ...BASE_TONE,
      eq: { ...DEFAULT_EQ, cabSim: true, mid: 0.2 },
    });
    expect(file.config.layers).toHaveLength(2);
    expect(file.config.layers[0].kernel_size).toBe(128);
  });

  it("uses one layer array when EQ is neutral", () => {
    const { file } = buildNamFile({ name: "Neutral", ...BASE_TONE });
    expect(file.config.layers).toHaveLength(1);
  });

  it("cab model compiles and produces finite output", () => {
    const tone: ToneParams = {
      name: "Cab Crunch",
      ...BASE_TONE,
      eq: {
        low: 0.15,
        mid: -0.1,
        high: 0.2,
        cabSim: true,
        cabDepth: 0.5,
        cabPresence: 0.6,
      },
    };
    const compiled = compileTone(tone, { fast: true });
    const probe = Float64Array.from({ length: 128 }, (_, i) =>
      Math.sin((2 * Math.PI * 180 * i) / 48000) * 0.6,
    );
    const pred = runWaveNet(compiled.config, compiled.weights, probe, true);
    for (const v of pred) expect(Number.isFinite(v)).toBe(true);
    const peak = Math.max(...Array.from(pred, (v) => Math.abs(v)));
    expect(peak).toBeLessThan(4);
  });

});
