import type { Lane } from "../../platform/motion/events";
import { CFG, laneX } from "./config";

/** Runner state: lane slide, jump arc with a short input buffer, duck with a minimum hold. */
export class Runner {
  lane: Lane = 0;
  x = 0;
  private vx = 0;
  y = 0;
  vy = 0;
  ducking = false;
  private duckHeld = false;
  private duckTimer = 0;
  private jumpBuffer = 0;
  ghost = 0;
  runPhase = 0;
  /** Seconds into a knock-down (0 = on your feet). */
  fall = 0;

  get falling(): boolean {
    return this.fall > 0;
  }

  /** Ran into something: drop everything and go down. */
  knockDown(): void {
    this.fall = 1e-3;
    this.ducking = this.duckHeld = false;
    this.jumpBuffer = 0;
  }

  get grounded(): boolean {
    return this.y <= 0 && this.vy <= 0;
  }

  get height(): number {
    return this.ducking ? CFG.duckHeight : CFG.runnerHeight;
  }

  setLane(l: Lane): void {
    this.lane = l;
  }

  jump(): void {
    if (this.falling) return;
    this.jumpBuffer = CFG.jumpBufferMs / 1000;
  }

  duck(on: boolean): void {
    if (this.falling) on = false;
    this.duckHeld = on;
    if (on) {
      this.ducking = true;
      this.duckTimer = CFG.duckMinS;
      // ducking mid-air pulls you down faster
      if (!this.grounded) this.vy = Math.min(this.vy, -6);
    }
  }

  update(dt: number, speed: number): void {
    // lane slide: critically damped spring, ~laneSlideS to settle
    const w = 8 / CFG.laneSlideS / 2;
    const target = laneX(this.lane);
    const a = w * w * (target - this.x) - 2 * w * this.vx;
    if (!this.falling) {
      this.vx += a * dt;
      this.x += this.vx * dt;
    }

    // jump
    if (this.jumpBuffer > 0) {
      this.jumpBuffer -= dt;
      if (this.grounded && !this.ducking) {
        this.vy = CFG.jumpVel;
        this.jumpBuffer = 0;
      }
    }
    this.vy -= CFG.gravity * dt;
    this.y += this.vy * dt;
    if (this.y < 0) {
      this.y = 0;
      this.vy = 0;
    }

    // duck
    if (this.ducking) {
      this.duckTimer -= dt;
      if (!this.duckHeld && this.duckTimer <= 0) this.ducking = false;
    }

    if (this.falling) {
      this.fall += dt;
      if (this.fall >= CFG.fallS) {
        this.fall = 0;
        this.ghost = CFG.ghostS;
      }
    } else if (this.ghost > 0) {
      this.ghost -= dt;
    }
    this.runPhase += dt * speed * 1.4;
  }

  reset(): void {
    this.lane = 0;
    this.x = this.vx = this.y = this.vy = 0;
    this.ducking = this.duckHeld = false;
    this.ghost = 0;
    this.fall = 0;
  }
}
