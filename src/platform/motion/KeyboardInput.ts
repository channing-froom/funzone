import type { Lane, MotionBus } from "./events";

/**
 * Dev / no-camera fallback that emits the same motion events as the camera.
 * Keyboard: ←/A and →/D hold for a side lane (release = centre, like standing back
 * in the middle), ↑/W/Space jump, ↓/S hold to duck, Enter/P = "both hands up".
 * Touch: swipe left/right to step a lane, up to jump, down to duck, two-finger tap = hands up.
 */
export class KeyboardInput {
  private held = new Set<string>();
  private touchLane: Lane = 0;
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

  private laneFromKeys(): Lane {
    const l = this.held.has("left"), r = this.held.has("right");
    return l && !r ? -1 : r && !l ? 1 : 0;
  }

  private onDown = (e: KeyboardEvent) => {
    if (!this.enabled || e.repeat) return;
    const k = e.key.toLowerCase();
    const t = this.now();
    if (k === "arrowleft" || k === "a") { this.held.add("left"); this.bus.emit({ type: "lane", lane: this.laneFromKeys(), t }); }
    else if (k === "arrowright" || k === "d") { this.held.add("right"); this.bus.emit({ type: "lane", lane: this.laneFromKeys(), t }); }
    else if (k === "arrowup" || k === "w" || k === " ") this.bus.emit({ type: "jump", t });
    else if (k === "arrowdown" || k === "s") this.bus.emit({ type: "duckStart", t });
    else if (k === "enter" || k === "p") this.bus.emit({ type: "handsUpHold", t });
    else return;
    e.preventDefault();
  };

  private onUp = (e: KeyboardEvent) => {
    if (!this.enabled) return;
    const k = e.key.toLowerCase();
    const t = this.now();
    if (k === "arrowleft" || k === "a") { this.held.delete("left"); this.bus.emit({ type: "lane", lane: this.laneFromKeys(), t }); }
    else if (k === "arrowright" || k === "d") { this.held.delete("right"); this.bus.emit({ type: "lane", lane: this.laneFromKeys(), t }); }
    else if (k === "arrowdown" || k === "s") this.bus.emit({ type: "duckEnd", t });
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
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 30) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      this.touchLane = Math.max(-1, Math.min(1, this.touchLane + (dx > 0 ? 1 : -1))) as Lane;
      this.bus.emit({ type: "lane", lane: this.touchLane, t });
    } else if (dy < 0) {
      this.bus.emit({ type: "jump", t });
    } else {
      this.bus.emit({ type: "duckStart", t });
      clearTimeout(this.duckTimer);
      this.duckTimer = window.setTimeout(() => this.bus.emit({ type: "duckEnd", t: this.now() }), 600);
    }
  };

  resetLane(): void {
    this.touchLane = 0;
  }
}
