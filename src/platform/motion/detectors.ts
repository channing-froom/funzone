import type { Body } from "./body";
import type { Calib } from "./Calibration";
import type { Lane, MotionEvent } from "./events";
import { TH, type Thresholds } from "./thresholds";

/** Live values for the debug overlay. */
export interface DetectorDebug {
  rise: number;
  vy: number;
  drop: number;
  dx: number;
  lane: Lane;
  ducking: boolean;
  handsUp: number; // 0..1 hold progress
}

/**
 * Pure state machines that turn per-frame body measurements into motion events.
 * Each threshold has enter/exit values (hysteresis) so standing near a boundary
 * does not flicker.
 */
export class Detectors {
  lane: Lane = 0;
  ducking = false;
  private lastJump = -Infinity;
  private prevHipY: number | null = null;
  private prevT = 0;
  private duckSince: number | null = null;
  private handsSince: number | null = null;
  private handsFired = false;
  private lostSince: number | null = null;
  private trackingOk = true;
  private feetOk = true;
  debug: DetectorDebug = { rise: 0, vy: 0, drop: 0, dx: 0, lane: 0, ducking: false, handsUp: 0 };

  constructor(public calib: Calib, public th: Thresholds = TH) {}

  update(body: Body | null, t: number): MotionEvent[] {
    const out: MotionEvent[] = [];
    const c = this.calib;
    const th = this.th;

    if (!body) {
      this.lostSince ??= t;
      if (this.trackingOk && t - this.lostSince > th.lostMs) {
        this.trackingOk = false;
        out.push({ type: "tracking", ok: false, reason: "lost", t });
      }
      this.prevHipY = null;
      return out;
    }
    this.lostSince = null;
    if (!this.trackingOk) {
      this.trackingOk = true;
      out.push({ type: "tracking", ok: true, t });
    }
    if (body.anklesVisible !== this.feetOk) {
      this.feetOk = body.anklesVisible;
      if (!this.feetOk) out.push({ type: "tracking", ok: true, reason: "feetHidden", t });
    }

    // --- jump -------------------------------------------------------------
    const rise = (c.hipY - body.hipY) / c.torso;
    let vy = 0;
    if (this.prevHipY !== null && t > this.prevT) {
      vy = ((this.prevHipY - body.hipY) / c.torso) / ((t - this.prevT) / 1000);
    }
    this.prevHipY = body.hipY;
    this.prevT = t;
    const anklesUp = !body.anklesVisible || (c.ankleY - body.ankleY) / c.torso > th.ankleRise;
    if (rise > th.jumpRise && vy > th.jumpVel && anklesUp && !this.ducking && t - this.lastJump > th.jumpRefractoryMs) {
      this.lastJump = t;
      out.push({ type: "jump", t });
    }

    // --- duck -------------------------------------------------------------
    const drop = (body.shY - c.shY) / c.torso;
    const recentJump = t - this.lastJump < th.duckAfterJumpMs;
    if (!this.ducking) {
      if (drop > th.duckEnter && !recentJump) {
        this.duckSince ??= t;
        if (t - this.duckSince >= th.duckHoldMs) {
          this.ducking = true;
          out.push({ type: "duckStart", t });
        }
      } else {
        this.duckSince = null;
      }
    } else if (drop < th.duckExit) {
      this.ducking = false;
      this.duckSince = null;
      out.push({ type: "duckEnd", t });
    }

    // --- lane (absolute position) ------------------------------------------
    const dx = (body.hipX - c.centreX) / c.shoulderW;
    let lane = this.lane;
    if (lane === 0) {
      if (dx < -th.laneEnter) lane = -1;
      else if (dx > th.laneEnter) lane = 1;
    } else if (lane === -1) {
      if (dx > th.laneEnter) lane = 1;
      else if (dx > -th.laneExit) lane = 0;
    } else {
      if (dx < -th.laneEnter) lane = -1;
      else if (dx < th.laneExit) lane = 0;
    }
    if (lane !== this.lane) {
      this.lane = lane;
      out.push({ type: "lane", lane, t });
    }

    // --- both hands up hold ------------------------------------------------
    const handsUp =
      body.wristsVisible &&
      body.lWristY < body.noseY - 0.1 * c.torso &&
      body.rWristY < body.noseY - 0.1 * c.torso;
    let handsProgress = 0;
    if (handsUp) {
      this.handsSince ??= t;
      handsProgress = Math.min((t - this.handsSince) / th.handsUpMs, 1);
      if (handsProgress >= 1 && !this.handsFired) {
        this.handsFired = true;
        out.push({ type: "handsUpHold", t });
      }
    } else {
      this.handsSince = null;
      this.handsFired = false;
    }

    // --- slow baseline drift while standing normally -----------------------
    if (lane === 0 && !this.ducking && Math.abs(rise) < 0.06 && Math.abs(drop) < 0.06) {
      const a = th.driftAlpha;
      c.hipY += (body.hipY - c.hipY) * a;
      c.shY += (body.shY - c.shY) * a;
      if (body.anklesVisible) c.ankleY += (body.ankleY - c.ankleY) * a;
    }

    this.debug = { rise, vy, drop, dx, lane, ducking: this.ducking, handsUp: handsProgress };
    return out;
  }
}
