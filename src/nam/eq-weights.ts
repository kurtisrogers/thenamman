import type { WaveNetLayerArrayConfig } from "./wavenet";
import { FIR_LENGTH } from "./eq";

/** EQ/cab layer array: single-channel linear FIR via Hardtanh (linear in [-1, 1]). */
export const EQ_ARRAY_CONFIG: WaveNetLayerArrayConfig = {
  input_size: 1,
  condition_size: 1,
  head_size: 1,
  channels: 1,
  kernel_size: FIR_LENGTH,
  dilations: [1],
  activation: "Hardtanh",
  gated: false,
  head_bias: false,
};

/**
 * Pack FIR taps into the first layer-array weights (EQ head path).
 * Weight order matches NAM `_export_weights()` for one `_Layers` block.
 */
export function packEqArrayWeights(fir: Float64Array): number[] {
  const weights: number[] = [];
  // rechannel 1->1
  weights.push(1);
  // conv 1->1, kernel k — taps reversed to match NAM conv indexing (w[k] * x[t+k]).
  for (let tap = fir.length - 1; tap >= 0; tap--) weights.push(fir[tap]);
  weights.push(0); // bias
  // input_mixer 1->1, no bias
  weights.push(0);
  // 1x1 1->1, bias true
  weights.push(0);
  weights.push(0);
  // head_rechannel 1->1, no bias
  weights.push(1);
  return weights;
}
