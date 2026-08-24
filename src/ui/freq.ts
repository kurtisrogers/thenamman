/** Log-frequency magnitude response plot for EQ + cab. */
export function drawFreqCurve(canvas: HTMLCanvasElement, mag: Float32Array): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || 320;
  const cssH = canvas.clientHeight || 100;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const w = canvas.width;
  const h = canvas.height;

  ctx.clearRect(0, 0, w, h);
  const style = getComputedStyle(canvas);
  const grid = style.getPropertyValue("--curve-grid").trim() || "rgba(120,90,60,0.14)";
  const line = style.getPropertyValue("--curve-line").trim() || "#6b8e5a";
  const flat = style.getPropertyValue("--curve-dry").trim() || "rgba(120,90,60,0.35)";

  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.5);
  ctx.lineTo(w, h * 0.5);
  ctx.stroke();

  ctx.strokeStyle = flat;
  ctx.setLineDash([4 * dpr, 4 * dpr]);
  ctx.beginPath();
  ctx.moveTo(0, h * 0.35);
  ctx.lineTo(w, h * 0.35);
  ctx.stroke();
  ctx.setLineDash([]);

  const n = mag.length;
  ctx.strokeStyle = line;
  ctx.lineWidth = 2 * dpr;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * w;
    const db = 20 * Math.log10(mag[i]);
    const y = h - ((db + 12) / 24) * h;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}
