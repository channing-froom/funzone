import type { MotionBus } from "../motion/events";
import type { MotionEngine } from "../motion/MotionEngine";

/** Text panel with FPS, pose rate, inference time and live detector values. Toggle with ?debug or a 3-finger tap. */
export class DebugOverlay {
  readonly el: HTMLDivElement;
  visible: boolean;
  private frames = 0;
  private poseFrames = 0;
  private lastSample = performance.now();
  private fps = 0;
  private poseHz = 0;
  private infer: number[] = [];

  constructor(private engine: MotionEngine, private bus: MotionBus, private video: HTMLVideoElement, public delegate = () => "-") {
    this.el = document.createElement("div");
    this.el.className = "debug";
    this.visible = new URLSearchParams(location.search).has("debug");
    this.el.hidden = !this.visible;
    document.body.appendChild(this.el);
    window.addEventListener("touchstart", (e) => { if (e.touches.length === 3) this.toggle(); }, { passive: true });
    window.addEventListener("keydown", (e) => { if (e.key === "`") this.toggle(); });
  }

  toggle(): void {
    this.visible = !this.visible;
    this.el.hidden = !this.visible;
    this.video.classList.toggle("show", this.visible);
  }

  frame(): void {
    this.frames++;
  }

  pose(ms: number): void {
    this.poseFrames++;
    this.infer.push(ms);
    if (this.infer.length > 60) this.infer.shift();
  }

  draw(extra: Record<string, string | number> = {}): void {
    const now = performance.now();
    if (now - this.lastSample > 500) {
      const s = (now - this.lastSample) / 1000;
      this.fps = this.frames / s;
      this.poseHz = this.poseFrames / s;
      this.frames = this.poseFrames = 0;
      this.lastSample = now;
    } else if (!this.visible) return;
    if (!this.visible) return;
    const sorted = [...this.infer].sort((a, b) => a - b);
    const avg = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
    const p95 = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : 0;
    const d = this.engine.detectors?.debug;
    const lines = [
      `render ${this.fps.toFixed(0)} fps · pose ${this.poseHz.toFixed(0)} Hz`,
      `inference ${avg.toFixed(1)} ms avg · ${p95.toFixed(1)} p95 · ${this.delegate()}`,
      `video ${this.video.videoWidth}×${this.video.videoHeight}`,
      d ? `rise ${d.rise.toFixed(2)} (>0.12) · vy ${d.vy.toFixed(2)} (>0.8)` : "not calibrated",
      d ? `drop ${d.drop.toFixed(2)} (>0.30) · dx ${d.dx.toFixed(2)} (±0.9)` : "",
      d ? `lane ${d.lane} · duck ${d.ducking ? "yes" : "no"} · hands ${(d.handsUp * 100).toFixed(0)}%` : "",
      ...Object.entries(extra).map(([k, v]) => `${k} ${v}`),
      "— events —",
      ...this.bus.log.slice(-6).reverse().map((e) => `${(e.t / 1000).toFixed(2)}s ${e.type}${"lane" in e ? " " + e.lane : ""}${"ok" in e ? " " + e.ok + (e.reason ? " " + e.reason : "") : ""}`),
    ];
    this.el.textContent = lines.filter(Boolean).join("\n");
  }
}
