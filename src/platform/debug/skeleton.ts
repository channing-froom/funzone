import { BONES, LM } from "../pose/landmarks";
import type { Pt } from "../motion/body";
import type { Calib } from "../motion/Calibration";

/**
 * Draw mirrored, square-unit points onto a canvas. The frame spans x 0..aspect, y 0..1.
 * Optionally shows lane boundaries and the baseline hip line from calibration.
 */
export function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  pts: Pt[] | null,
  aspect: number,
  opts: { calib?: Calib | null; laneEnter?: number; color?: string; bg?: string } = {},
): void {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  if (opts.bg) {
    ctx.fillStyle = opts.bg;
    ctx.fillRect(0, 0, w, h);
  }
  // fit the frame (aspect:1) inside the canvas
  const s = Math.min(w / aspect, h);
  const ox = (w - aspect * s) / 2, oy = (h - s) / 2;
  const X = (x: number) => ox + x * s, Y = (y: number) => oy + y * s;

  ctx.strokeStyle = "rgba(255,255,255,0.15)";
  ctx.lineWidth = 1;
  ctx.strokeRect(ox + 0.5, oy + 0.5, aspect * s - 1, s - 1);

  const c = opts.calib;
  if (c && opts.laneEnter) {
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = "rgba(200,220,235,0.6)";
    for (const sign of [-1, 1]) {
      const x = X(c.centreX + sign * opts.laneEnter * c.shoulderW);
      ctx.beginPath();
      ctx.moveTo(x, oy);
      ctx.lineTo(x, oy + s);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(242,199,68,0.6)";
    ctx.beginPath();
    ctx.moveTo(ox, Y(c.hipY));
    ctx.lineTo(ox + aspect * s, Y(c.hipY));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (!pts) return;

  const color = opts.color ?? "#ffffff";
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(2, s / 60);
  for (const [a, b] of BONES) {
    const p = pts[a], q = pts[b];
    if (!p || !q || p.v < 0.5 || q.v < 0.5) continue;
    ctx.beginPath();
    ctx.moveTo(X(p.x), Y(p.y));
    ctx.lineTo(X(q.x), Y(q.y));
    ctx.stroke();
  }
  const n = pts[LM.NOSE];
  if (n && n.v >= 0.5) {
    ctx.beginPath();
    ctx.arc(X(n.x), Y(n.y), s / 22, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "#3fc1c4";
  for (const i of [LM.L_HIP, LM.R_HIP, LM.L_WRIST, LM.R_WRIST, LM.L_ANKLE, LM.R_ANKLE]) {
    const p = pts[i];
    if (!p || p.v < 0.5) continue;
    ctx.beginPath();
    ctx.arc(X(p.x), Y(p.y), Math.max(2.5, s / 70), 0, Math.PI * 2);
    ctx.fill();
  }
}
