# 🐹 The NAM Man — Capybara Tone Generator

A tiny, mobile-first web app that lets you **design a guitar tone and download a
real `.nam` model** you can load on your NAM-compatible pedal, amp, or plugin.
No training, no accounts, no uploads — everything runs in your browser, and the
generated file is a genuine [Neural Amp Modeler](https://www.neuralampmodeler.com)
**WaveNet** model that the NAM ecosystem loads natively.

> Design → hear it live → download. With capybaras. 🍉

## How it works

**Drive (waveshaper):** each output sample depends only on the current input
sample — a one-hidden-layer `tanh` network inside a `kernel_size = 1` WaveNet layer:

```
f(x) = headScale · ( Σ_c h_c · tanh(A_c · x + B_c) + headBias )
```

**EQ & cab (temporal):** Low / Mid / High tone shaping plus an optional cab sim
(low cut + presence) are designed as a linear-phase FIR and packed into a first
WaveNet layer array (`kernel_size = 128`, `Hardtanh` for linearity). When EQ/cab
is active, the export is a **two-stage model**: FIR EQ → waveshaper. Neutral EQ
collapses to the original single-array waveshaper (fast and exact).

**Preview vs download:** the UI uses native Web Audio biquads + `WaveShaperNode`
for instant feedback. **Download** runs a numerical fit so the `.nam` bundles
EQ and drive into one file.

### It really loads on real NAM engines

The weight ordering and config schema are verified against the actual
`neural-amp-modeler` PyTorch package: loading a generated file into the real
engine and running it reproduces our in-browser curve to within ~`1e-5` (just
weight rounding). See [`scripts/validate_nam.py`](scripts/validate_nam.py).

This is the classic NAM WaveNet schema used by
[NeuralAmpModelerCore](https://github.com/sdatkinson/NeuralAmpModelerCore) — the
C++ engine inside NAM plugins, amps, and pedals.

## Tech

- **Vite + TypeScript**, no UI framework — fast, small (~14 KB JS gzipped), easy
  to maintain.
- **Web-native controls** themed with `accent-color`; custom pieces use BEM.
- **Web Audio** `WaveShaperNode` for preview + Karplus–Strong riff synth, so
  there are no bundled audio assets.
- **Vitest** unit tests that run the ported WaveNet forward pass over compiled
  models and assert they reproduce the designed curve.

## Develop

```bash
npm install
npm run dev      # local dev server
npm test         # forward-pass / fit verification
npm run build    # type-check + production build to dist/
```

### Validate against the real NAM engine (optional)

```bash
pip install "neural-amp-modeler==0.10.0"
npx esbuild scripts/gen-nam.ts --bundle --platform=node --format=esm --outfile=/tmp/gen.mjs
node /tmp/gen.mjs
python3 scripts/validate_nam.py
```

## Deploy (GitHub Pages)

Pushes to `main` build and deploy automatically via
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).

One-time setup: in the repo, go to **Settings → Pages → Build and deployment →
Source** and choose **GitHub Actions**. The site publishes at
`https://<user>.github.io/thenamman/` (the Vite `base` is set to `/thenamman/`).

## Using your tone

Download the `.nam`, then load it wherever you load NAM models — e.g. the NAM
plugin's model directory, or your pedal/amp's model folder. Pick a
`gear_type: pedal` slot and play.

---

Not affiliated with NAM or TONE3000. Made for fun. 🐹🎸
