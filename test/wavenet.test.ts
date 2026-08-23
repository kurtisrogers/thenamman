import { describe, expect, it } from "vitest";
import { compileTone, targetCurve, type ToneParams } from "../src/nam/compiler";
import { runWaveNet } from "../src/nam/wavenet";
import { buildNamFile } from "../src/nam/export";

const TONES: ToneParams[] = [
  { name: "Clean Capy", character: "clean", drive: 0.2, asymmetry: 0, level: 0.8, mix: 1 },
  { name: "Warm OD", character: "overdrive", drive: 0.5, asymmetry: 0.2, level: 0.7, mix: 1 },
  { name: "Big Dist", character: "distortion", drive: 0.8, asymmetry: -0.3, level: 0.6, mix: 0.9 },
  { name: "Fuzz Bara", character: "fuzz", drive: 0.9, asymmetry: 0.4, level: 0.6, mix: 1 },
  { name: "Blend", character: "distortion", drive: 0.6, asymmetry: 0, level: 0.7, mix: 0.5 },
];

const INPUTS = Array.from({ length: 41 }, (_, i) => -1 + (2 * i) / 40);

describe("WaveNet waveshaper compiler", () => {
  for (const tone of TONES) {
    it(`forward pass matches the compiled curve for "${tone.name}"`, () => {
      const compiled = compileTone(tone);
      const n = compiled.curve.length;
      // Sample the exact x-values the curve is defined on so there is no
      // discretisation error: the real NAM forward pass must equal the curve.
      const step = 37;
      const xs: number[] = [];
      const idxs: number[] = [];
      for (let idx = 0; idx < n; idx += step) {
        idxs.push(idx);
        xs.push(-1 + (2 * idx) / (n - 1));
      }
      const out = runWaveNet(compiled.config, compiled.weights, Float64Array.from(xs));
      expect(out.length).toBe(xs.length); // memoryless -> same length
      for (let i = 0; i < xs.length; i++) {
        expect(out[i]).toBeCloseTo(compiled.curve[idxs[i]], 5);
      }
    });

    it(`fit stays close to the target for "${tone.name}"`, () => {
      const compiled = compileTone(tone);
      expect(compiled.fitError).toBeLessThan(0.02);

      const target = targetCurve(tone);
      const out = runWaveNet(
        compiled.config,
        compiled.weights,
        Float64Array.from(INPUTS),
      );
      // Allow a small absolute tolerance around steep knees.
      for (let i = 0; i < INPUTS.length; i++) {
        expect(Math.abs(out[i] - target(INPUTS[i]))).toBeLessThan(0.06);
      }
    });

    it(`silence maps to silence for "${tone.name}"`, () => {
      const compiled = compileTone(tone);
      const out = runWaveNet(compiled.config, compiled.weights, Float64Array.from([0]));
      expect(Math.abs(out[0])).toBeLessThan(0.02);
    });

    it(`stays within [-1.1, 1.1] for "${tone.name}"`, () => {
      const compiled = compileTone(tone);
      for (const v of compiled.curve) {
        expect(Math.abs(v)).toBeLessThan(1.1);
      }
    });
  }

  it("produces a valid .nam structure", () => {
    const { file } = buildNamFile(TONES[1]);
    expect(file.architecture).toBe("WaveNet");
    expect(file.sample_rate).toBe(48000);
    expect(file.config.layers).toHaveLength(1);
    expect(file.config.head).toBeNull();
    expect(Array.isArray(file.weights)).toBe(true);
    expect(file.weights.length).toBeGreaterThan(0);
    expect(file.metadata.gear_type).toBe("pedal");
  });
});
