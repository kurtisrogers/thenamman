// Dev-only: emit sample .nam files + expected transfer curves to /tmp so we can
// validate them against the real neural-amp-modeler Python engine. Because the
// app sources use extensionless imports (for Vite), bundle before running:
//   npx esbuild scripts/gen-nam.ts --bundle --platform=node --format=esm --outfile=/tmp/gen.mjs
//   node /tmp/gen.mjs
// Then: python3 scripts/validate_nam.py
import { writeFileSync } from "node:fs";
import { buildNamFile } from "../src/nam/export.ts";
import { runWaveNet } from "../src/nam/wavenet.ts";
import type { ToneParams } from "../src/nam/compiler.ts";

const tones: ToneParams[] = [
  { name: "Clean Capy", character: "clean", drive: 0.3, asymmetry: 0, level: 0.8, mix: 1 },
  { name: "Warm OD", character: "overdrive", drive: 0.55, asymmetry: 0.2, level: 0.7, mix: 1 },
  { name: "Big Dist", character: "distortion", drive: 0.8, asymmetry: -0.3, level: 0.6, mix: 0.9 },
  { name: "Fuzz Bara", character: "fuzz", drive: 0.85, asymmetry: 0.4, level: 0.6, mix: 1 },
];

const xs = Array.from({ length: 41 }, (_, i) => -1 + (2 * i) / 40);

for (const tone of tones) {
  const { file, curve } = buildNamFile(tone);
  const slug = tone.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  writeFileSync(`/tmp/${slug}.nam`, JSON.stringify(file));

  // Also emit the expected transfer curve (JS side) for comparison.
  const out = runWaveNet(file.config, file.weights, Float64Array.from(xs));
  const expected = xs.map((x, i) => {
    const idx = Math.round(((x + 1) / 2) * (curve.length - 1));
    return [x, out[i], curve[idx]];
  });
  writeFileSync(`/tmp/${slug}.expected.json`, JSON.stringify(expected));
  console.log(`wrote /tmp/${slug}.nam (${file.weights.length} weights)`);
}
