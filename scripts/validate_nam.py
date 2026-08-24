"""
Validate generated .nam files against the real Neural Amp Modeler engine.

This loads each /tmp/*.nam file with the actual `neural-amp-modeler` PyTorch
package and checks that its output matches the transfer curve our TypeScript
compiler / Web Audio preview produces. A tiny error (~1e-5, from rounding the
weights to 9 decimals) proves the weight layout, config schema, and audio
behaviour are all correct.

Setup:
    pip install "neural-amp-modeler==0.10.0"
    npx esbuild scripts/gen-nam.ts --bundle --platform=node --format=esm --outfile=/tmp/gen.mjs
    node /tmp/gen.mjs
    python3 scripts/validate_nam.py
"""

import sys
import json
import glob
from unittest.mock import MagicMock

# nam's package __init__ imports the Colab trainer (which needs tkinter). We
# only need inference, so stub the GUI modules out.
for _name in ["tkinter", "tkinter.filedialog", "tkinter.messagebox", "tkinter.ttk"]:
    sys.modules[_name] = MagicMock()

import numpy as np
import torch
from nam.models.wavenet import WaveNet


def main() -> int:
    files = sorted(glob.glob("/tmp/*.nam"))
    if not files:
        print("No /tmp/*.nam files found. Run the gen script first.")
        return 1

    max_err = 0.0
    for path in files:
        with open(path) as fp:
            cfg = json.load(fp)
        c = cfg["config"]
        model = WaveNet(
            layers_configs=c["layers"],
            head_config=c["head"],
            head_scale=c["head_scale"],
            sample_rate=cfg.get("sample_rate"),
        )
        model.import_weights(torch.Tensor(cfg["weights"]))
        model.eval()

        expected = json.load(open(path.replace(".nam", ".expected.json")))
        xs = torch.tensor([row[0] for row in expected], dtype=torch.float32)
        js_out = np.array([row[1] for row in expected], dtype=np.float64)

        with torch.no_grad():
            y = model(xs, pad_start=True)
        y = y.detach().cpu().numpy().reshape(-1).astype(np.float64)

        assert y.shape[0] == xs.shape[0], f"length mismatch: {y.shape} vs {xs.shape}"
        err = float(np.max(np.abs(y - js_out)))
        max_err = max(max_err, err)
        print(f"{path.split('/')[-1]:>18}: max|py-js| = {err:.3e}  (n={y.shape[0]})")

    print(f"\nOverall max abs error (real NAM engine vs our JS): {max_err:.3e}")
    ok = max_err < 1e-4
    print("PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
