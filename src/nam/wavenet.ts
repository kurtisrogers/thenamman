/**
 * Faithful (batch-size-1) port of the NAM WaveNet model, matching
 * `nam/models/wavenet.py` from sdatkinson/neural-amp-modeler.
 *
 * We only need this to (a) describe the exact `config`/`weights` layout that
 * NeuralAmpModelerCore expects and (b) verify, in tests, that a model we build
 * reproduces the tone we designed. Real hardware / plugins run the same math.
 */

export type Activation = "Tanh" | "ReLU" | "LeakyReLU" | "Sigmoid" | "Hardtanh";

export interface WaveNetLayerArrayConfig {
  input_size: number;
  condition_size: number;
  head_size: number;
  channels: number;
  kernel_size: number;
  dilations: number[];
  activation: Activation;
  gated: boolean;
  head_bias: boolean;
}

export interface WaveNetConfig {
  layers: WaveNetLayerArrayConfig[];
  head: null;
  head_scale: number;
}

/** A signal is stored as `channels` rows, each a Float64Array of length L. */
type Signal = Float64Array[];

function makeSignal(channels: number, length: number): Signal {
  const s: Signal = new Array(channels);
  for (let c = 0; c < channels; c++) s[c] = new Float64Array(length);
  return s;
}

/**
 * Sequential reader over the flat NAM weights array. The consumption order is
 * fixed by `_export_weights()` and must match exactly.
 */
export class WeightReader {
  private i = 0;
  private readonly weights: readonly number[];
  constructor(weights: readonly number[]) {
    this.weights = weights;
  }

  /** Read a Conv1d's parameters and return a forward function over a Signal. */
  readConv(
    inCh: number,
    outCh: number,
    kernel: number,
    dilation: number,
    bias: boolean,
  ): (input: Signal) => Signal {
    // weight shape: (outCh, inCh, kernel), row-major flatten.
    const w: number[][][] = [];
    for (let o = 0; o < outCh; o++) {
      const wo: number[][] = [];
      for (let ic = 0; ic < inCh; ic++) {
        const wk: number[] = [];
        for (let k = 0; k < kernel; k++) wk.push(this.next());
        wo.push(wk);
      }
      w.push(wo);
    }
    const b = new Float64Array(outCh);
    if (bias) for (let o = 0; o < outCh; o++) b[o] = this.next();

    const span = (kernel - 1) * dilation;
    return (input: Signal): Signal => {
      const L = input[0].length;
      const outLen = L - span;
      const out = makeSignal(outCh, Math.max(outLen, 0));
      for (let o = 0; o < outCh; o++) {
        const outRow = out[o];
        for (let t = 0; t < outLen; t++) {
          let acc = b[o];
          for (let ic = 0; ic < inCh; ic++) {
            const inRow = input[ic];
            const wo = w[o][ic];
            for (let k = 0; k < kernel; k++) {
              acc += wo[k] * inRow[t + k * dilation];
            }
          }
          outRow[t] = acc;
        }
      }
      return out;
    };
  }

  done(): boolean {
    return this.i === this.weights.length;
  }

  remaining(): number {
    return this.weights.length - this.i;
  }

  next(): number {
    if (this.i >= this.weights.length) {
      throw new Error("WeightReader ran out of weights");
    }
    return this.weights[this.i++];
  }
}

function applyActivation(name: Activation, x: number): number {
  switch (name) {
    case "Tanh":
      return Math.tanh(x);
    case "ReLU":
      return x > 0 ? x : 0;
    case "LeakyReLU":
      return x > 0 ? x : 0.01 * x;
    case "Sigmoid":
      return 1 / (1 + Math.exp(-x));
    case "Hardtanh":
      return x < -1 ? -1 : x > 1 ? 1 : x;
    default: {
      const _exhaustive: never = name;
      throw new Error(`Unknown activation: ${_exhaustive as string}`);
    }
  }
}

function tail(sig: Signal, length: number): Signal {
  const L = sig[0].length;
  const start = L - length;
  return sig.map((row) => row.subarray(start));
}

function receptiveField(cfg: WaveNetLayerArrayConfig): number {
  const sumDil = cfg.dilations.reduce((a, b) => a + b, 0);
  return 1 + (cfg.kernel_size - 1) * sumDil;
}

/** Total model receptive field (matches NAM WaveNet). */
export function totalReceptiveField(config: WaveNetConfig): number {
  return 1 + config.layers.reduce((sum, lc) => sum + receptiveField(lc) - 1, 0);
}

/**
 * Run a full WaveNet model on a mono input signal.
 * With `padStart` (NAM default), output length equals input length.
 */
export function runWaveNet(
  config: WaveNetConfig,
  weights: readonly number[],
  input: Float64Array,
  padStart = true,
): Float64Array {
  let signal = input;
  if (padStart) {
    const pad = totalReceptiveField(config) - 1;
    const padded = new Float64Array(pad + input.length);
    padded.set(input, pad);
    signal = padded;
  }

  const reader = new WeightReader(weights);

  // Pre-parse every conv in export order so the reader consumes correctly.
  interface ParsedLayer {
    conv: (s: Signal) => Signal;
    mixer: (s: Signal) => Signal;
    oneByOne: (s: Signal) => Signal;
    activation: Activation;
    gated: boolean;
    channels: number;
  }
  interface ParsedArray {
    rechannel: (s: Signal) => Signal;
    layers: ParsedLayer[];
    headRechannel: (s: Signal) => Signal;
    receptive: number;
  }

  const arrays: ParsedArray[] = config.layers.map((lc) => {
    const mid = lc.gated ? 2 * lc.channels : lc.channels;
    const rechannel = reader.readConv(lc.input_size, lc.channels, 1, 1, false);
    const layers: ParsedLayer[] = lc.dilations.map((dil) => {
      const conv = reader.readConv(lc.channels, mid, lc.kernel_size, dil, true);
      const mixer = reader.readConv(lc.condition_size, mid, 1, 1, false);
      const oneByOne = reader.readConv(lc.channels, lc.channels, 1, 1, true);
      return {
        conv,
        mixer,
        oneByOne,
        activation: lc.activation,
        gated: lc.gated,
        channels: lc.channels,
      };
    });
    const headRechannel = reader.readConv(
      lc.channels,
      lc.head_size,
      1,
      1,
      lc.head_bias,
    );
    return { rechannel, layers, headRechannel, receptive: receptiveField(lc) };
  });

  const headScale = reader.next();
  if (!reader.done()) {
    throw new Error(
      `WaveNet weight count mismatch: ${reader.remaining()} unused weight(s)`,
    );
  }

  let y: Signal = [Float64Array.from(signal)];
  const condition: Signal = [Float64Array.from(signal)];
  let headInput: Signal | null = null;

  for (const arr of arrays) {
    const L = y[0].length;
    const outLength = L - (arr.receptive - 1);
    let x = arr.rechannel(y);

    for (const layer of arr.layers) {
      const zconv = layer.conv(x);
      const zconvLen = zconv[0].length;
      const mixed = tail(layer.mixer(condition), zconvLen);

      // z1 = zconv + mixer(condition)[..., -zconvLen:]
      const z1 = makeSignal(zconv.length, zconvLen);
      for (let c = 0; c < zconv.length; c++) {
        for (let t = 0; t < zconvLen; t++) {
          z1[c][t] = zconv[c][t] + mixed[c][t];
        }
      }

      // activation (gated or plain)
      const post = makeSignal(layer.channels, zconvLen);
      if (!layer.gated) {
        for (let c = 0; c < layer.channels; c++) {
          for (let t = 0; t < zconvLen; t++) {
            post[c][t] = applyActivation(layer.activation, z1[c][t]);
          }
        }
      } else {
        for (let c = 0; c < layer.channels; c++) {
          for (let t = 0; t < zconvLen; t++) {
            const a = applyActivation(layer.activation, z1[c][t]);
            const g = applyActivation("Sigmoid", z1[c + layer.channels][t]);
            post[c][t] = a * g;
          }
        }
      }

      // next-layer signal: x[..., -postLen:] + 1x1(post)
      const oneByOne = layer.oneByOne(post);
      const xTail = tail(x, zconvLen);
      const nextX = makeSignal(layer.channels, zconvLen);
      for (let c = 0; c < layer.channels; c++) {
        for (let t = 0; t < zconvLen; t++) {
          nextX[c][t] = xTail[c][t] + oneByOne[c][t];
        }
      }
      x = nextX;

      // accumulate head term (post trimmed to out_length)
      const headTerm = tail(post, outLength);
      if (headInput === null) {
        headInput = headTerm.map((r) => Float64Array.from(r));
      } else {
        const trimmed = tail(headInput, outLength);
        const headCh = headTerm.length;
        headInput = Array.from({ length: headCh }, (_, c) => {
          const merged = new Float64Array(outLength);
          // PyTorch broadcasts a 1-wide head across all channels when widths differ.
          const src = trimmed[c] ?? trimmed[0];
          for (let t = 0; t < outLength; t++) merged[t] = src[t] + headTerm[c][t];
          return merged;
        });
      }
    }

    headInput = arr.headRechannel(headInput as Signal);
    y = x;
  }

  const result = headInput as Signal;
  const out = new Float64Array(result[0].length);
  for (let t = 0; t < out.length; t++) out[t] = headScale * result[0][t];
  return out;
}
