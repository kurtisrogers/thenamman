/**
 * Draws the transfer curve (input sample -> output sample) on a canvas so the
 * player can see the "shape" of their tone. Purely presentational.
 */
export function drawCurve(canvas: HTMLCanvasElement, curve: Float32Array): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || 320;
  const cssH = canvas.clientHeight || 220;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const w = canvas.width;
  const h = canvas.height;

  ctx.clearRect(0, 0, w, h);

  const style = getComputedStyle(canvas);
  const gridColor = style.getPropertyValue("--curve-grid").trim() || "rgba(120,90,60,0.18)";
  const axisColor = style.getPropertyValue("--curve-axis").trim() || "rgba(120,90,60,0.4)";
  const dryColor = style.getPropertyValue("--curve-dry").trim() || "rgba(120,90,60,0.35)";
  const lineColor = style.getPropertyValue("--curve-line").trim() || "#a9744f";

  // value range [-1.1, 1.1] mapped to canvas.
  const range = 1.1;
  const xToPx = (v: number): number => ((v + range) / (2 * range)) * w;
  const yToPx = (v: number): number => h - ((v + range) / (2 * range)) * h;

  // grid
  ctx.lineWidth = 1;
  ctx.strokeStyle = gridColor;
  ctx.beginPath();
  for (let g = -1; g <= 1; g += 0.5) {
    ctx.moveTo(xToPx(g), 0);
    ctx.lineTo(xToPx(g), h);
    ctx.moveTo(0, yToPx(g));
    ctx.lineTo(w, yToPx(g));
  }
  ctx.stroke();

  // axes
  ctx.strokeStyle = axisColor;
  ctx.beginPath();
  ctx.moveTo(xToPx(0), 0);
  ctx.lineTo(xToPx(0), h);
  ctx.moveTo(0, yToPx(0));
  ctx.lineTo(w, yToPx(0));
  ctx.stroke();

  // dry reference (y = x)
  ctx.strokeStyle = dryColor;
  ctx.setLineDash([4 * dpr, 4 * dpr]);
  ctx.beginPath();
  ctx.moveTo(xToPx(-1), yToPx(-1));
  ctx.lineTo(xToPx(1), yToPx(1));
  ctx.stroke();
  ctx.setLineDash([]);

  // transfer curve
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 2.5 * dpr;
  ctx.lineJoin = "round";
  ctx.beginPath();
  const n = curve.length;
  for (let i = 0; i < n; i++) {
    const x = -1 + (2 * i) / (n - 1);
    const px = xToPx(x);
    const py = yToPx(curve[i]);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}
