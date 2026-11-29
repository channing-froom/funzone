import type { Lane, MotionBus } from "./events";

/**
 * Dev / no-camera fallback that emits the same motion events as the camera.
 * Keyboard: ←/A and →/D move one lane and stay there, ↑/W/Space jump, ↓/S hold to duck,
 * Enter/P = "both hands up", hold E = reach up, F = punch.
 * Touch: swipe left/right to step a lane, up to jump, down to duck, tap = punch,
 * two-finger tap = hands up.
 */
export class KeyboardInput {
  private lane: Lane = 0;
  private duckTimer = 0;
  private start: { x: number; y: number } | null = null;
  enabled = true;
  touchEnabled = false;

  constructor(private bus: MotionBus) {
    window.addEventListener("keydown", this.onDown);
    window.addEventListener("keyup", this.onUp);
    window.addEventListener("touchstart", this.onTouchStart, { passive: true });
    window.addEventListener("touchend", this.onTouchEnd, { passive: true });
  }

  private now = () => performance.now();

  private step(dir: -1 | 1, t: number): void {
    const next = Math.max(-1, Math.min(1, this.lane + dir)) as Lane;
    if (next === this.lane) return;
    this.lane = next;
    this.bus.emit({ type: "lane", lane: next, t });
  }

  private onDown = (e: KeyboardEvent) => {
    if (!this.enabled || e.repeat) return;
    const k = e.key.toLowerCase();
    const t = this.now();
    if (k === "arrowleft" || k === "a") this.step(-1, t);
    else if (k === "arrowright" || k === "d") this.step(1, t);
    else if (k === "arrowup" || k === "w" || k === " ") this.bus.emit({ type: "jump", t });
    else if (k === "arrowdown" || k === "s") this.bus.emit({ type: "duckStart", t });
    else if (k === "enter" || k === "p") this.bus.emit({ type: "handsUpHold", t });
    else if (k === "e") this.bus.emit({ type: "reachStart", t });
    else if (k === "f") this.bus.emit({ type: "punch", t });
    else return;
    e.preventDefault();
  };

  private onUp = (e: KeyboardEvent) => {
    if (!this.enabled) return;
    const k = e.key.toLowerCase();
    const t = this.now();
    if (k === "arrowdown" || k === "s") this.bus.emit({ type: "duckEnd", t });
    else if (k === "e") this.bus.emit({ type: "reachEnd", t });
  };

  private onTouchStart = (e: TouchEvent) => {
    if (!this.touchEnabled) return;
    if (e.touches.length === 2) {
      this.bus.emit({ type: "handsUpHold", t: this.now() });
      this.start = null;
      return;
    }
    const p = e.touches[0];
    this.start = { x: p.clientX, y: p.clientY };
  };

  private onTouchEnd = (e: TouchEvent) => {
    if (!this.touchEnabled || !this.start) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - this.start.x, dy = p.clientY - this.start.y;
    this.start = null;
    const t = this.now();
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 30) {
      this.bus.emit({ type: "punch", t }); // a tap
      return;
    }
    if (Math.abs(dx) > Math.abs(dy)) {
      this.step(dx > 0 ? 1 : -1, t);
    } else if (dy < 0) {
      this.bus.emit({ type: "jump", t });
    } else {
      this.bus.emit({ type: "duckStart", t });
      clearTimeout(this.duckTimer);
      this.duckTimer = window.setTimeout(() => this.bus.emit({ type: "duckEnd", t: this.now() }), 600);
    }
  };

  resetLane(): void {
    this.lane = 0;
  }
}
