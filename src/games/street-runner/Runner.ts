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
  /** Seconds since the current slide started. */
  duckAge = 0;
  private jumpBuffer = 0;
  ghost = 0;
  /** A hand is raised above the head (grabs overhead rings). */
  reaching = false;
  runPhase = 0;
  /** Seconds into a knock-down (0 = on your feet). */
  fall = 0;
  /** Set for one step when the runner touches down after a jump (read and cleared by the game). */
  landed = false;
  /** Set for one step when a jump leaves the ground. */
  tookOff = false;
  /** Set for one step on each footfall of the run cycle. */
  stepped = false;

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
      if (!this.ducking) this.duckAge = 0;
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
      // jumping out of a slide cancels it, so the next obstacle never waits on the slide timer
      if (this.grounded && this.ducking && !this.duckHeld) this.ducking = false;
      if (this.grounded && !this.ducking) {
        this.vy = CFG.jumpVel;
        this.jumpBuffer = 0;
        this.tookOff = true;
      }
    }
    this.vy -= CFG.gravity * dt;
    this.y += this.vy * dt;
    if (this.y < 0) {
      if (this.vy < -2) this.landed = true;
      this.y = 0;
      this.vy = 0;
    }

    // duck
    if (this.ducking) {
      this.duckAge += dt;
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
    const before = Math.floor(this.runPhase / Math.PI);
    this.runPhase += dt * speed * 1.4;
    if (Math.floor(this.runPhase / Math.PI) !== before && this.y <= 0 && !this.falling && !this.ducking) this.stepped = true;
  }

  reset(): void {
    this.lane = 0;
    this.x = this.vx = this.y = this.vy = 0;
    this.ducking = this.duckHeld = false;
    this.ghost = 0;
    this.fall = 0;
    this.reaching = false;
    this.landed = this.tookOff = this.stepped = false;
  }
}
