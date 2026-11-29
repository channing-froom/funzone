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
  /** Step mode: where the hips last came to rest, and when the last step fired. */
  private anchorX: number | null = null;
  private lastStep = -Infinity;
  private prevHipX: number | null = null;
  private trackingOk = true;
  /** High knees: which knee is up (0 none), recent step times, and when cadence was last sent. */
  private kneeUp: -1 | 0 | 1 = 0;
  private steps: number[] = [];
  private lastCadence = -Infinity;
  private reaching = false;
  private prevWristZ: [number, number] | null = null;
  private lastPunch = -Infinity;
  private feetOk = true;
  debug: DetectorDebug = { rise: 0, vy: 0, drop: 0, dx: 0, lane: 0, ducking: false, handsUp: 0 };

  constructor(public calib: Calib, public th: Thresholds = TH) {}

  /** Back to the centre lane (new run); the next step is measured from where the player stands. */
  resetLane(): void {
    this.lane = 0;
    this.anchorX = null;
    this.lastStep = -Infinity;
  }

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
      this.prevHipX = null;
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
    const dt = this.prevHipY !== null && t > this.prevT ? (t - this.prevT) / 1000 : 0;
    let vy = 0;
    if (this.prevHipY !== null && t > this.prevT) {
      vy = ((this.prevHipY - body.hipY) / c.torso) / ((t - this.prevT) / 1000);
    }
    this.prevHipY = body.hipY;
    this.prevT = t;
    // both feet must leave the floor (one foot up is a running step, not a jump)
    const lowAnkle = Math.max(body.lAnkleY ?? body.ankleY, body.rAnkleY ?? body.ankleY);
    const anklesUp = !body.anklesVisible || (c.ankleY - lowAnkle) / c.torso > th.ankleRise;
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

    // --- lane ---------------------------------------------------------------
    const dx = (body.hipX - c.centreX) / c.shoulderW;
    let lane = this.lane;
    if (th.laneMode === "step") {
      // A sidestep moves one lane and latches. After a step, wait until the player has
      // settled, then measure the next step from where they now stand.
      const vx = this.prevHipX !== null && dt > 0 ? Math.abs(body.hipX - this.prevHipX) / c.shoulderW / dt : 0;
      this.anchorX ??= body.hipX;
      const settling = t - this.lastStep < th.laneSettleMs && vx > 0.6;
      if (t - this.lastStep < 150 || settling) {
        this.anchorX = body.hipX;
      } else {
        const move = (body.hipX - this.anchorX) / c.shoulderW;
        if (Math.abs(move) > th.laneStep) {
          const dir = move > 0 ? 1 : -1;
          lane = Math.max(-1, Math.min(1, lane + dir)) as Lane;
          this.lastStep = t;
          this.anchorX = body.hipX;
        } else if (vx < 0.15) {
          // standing still: slowly follow small drifts so they never add up to a step
          this.anchorX += (body.hipX - this.anchorX) * 0.02;
        }
      }
    } else if (lane === 0) {
      if (dx < -th.laneEnter) lane = -1;
      else if (dx > th.laneEnter) lane = 1;
    } else if (lane === -1) {
      if (dx > th.laneEnter) lane = 1;
      else if (dx > -th.laneExit) lane = 0;
    } else {
      if (dx < -th.laneEnter) lane = -1;
      else if (dx < th.laneExit) lane = 0;
    }
    this.prevHipX = body.hipX;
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

    // --- high knees: count alternating knee lifts --------------------------
    if (body.kneesVisible && body.lKneeY !== undefined && body.rKneeY !== undefined) {
      const diff = (body.rKneeY - body.lKneeY) / c.torso; // > 0: left knee higher
      if (this.kneeUp === 0) {
        if (Math.abs(diff) > th.kneeLift && !this.ducking) {
          this.kneeUp = diff > 0 ? -1 : 1;
          this.steps.push(t);
        }
      } else if (Math.abs(diff) < th.kneeDrop || Math.sign(diff) === this.kneeUp) {
        this.kneeUp = 0;
      }
    }
    while (this.steps.length && t - this.steps[0] > th.cadenceWindowMs) this.steps.shift();
    if (body.kneesVisible && t - this.lastCadence >= 250) {
      this.lastCadence = t;
      out.push({ type: "cadence", spm: (this.steps.length * 60000) / th.cadenceWindowMs, t });
    }

    // --- reach: one hand up (both up and held is the pause gesture) --------
    const up = (y: number) => y < body.noseY - th.reachAbove * c.torso;
    const reach = body.wristsVisible && (up(body.lWristY) || up(body.rWristY));
    if (reach !== this.reaching) {
      this.reaching = reach;
      out.push({ type: reach ? "reachStart" : "reachEnd", t });
    }

    // --- punch: a wrist driven quickly toward the camera at chest height --
    if (body.wristsVisible && body.lWristZ !== undefined && body.rWristZ !== undefined && body.shZ !== undefined) {
      const z: [number, number] = [body.lWristZ, body.rWristZ];
      const ys = [body.lWristY, body.rWristY];
      if (this.prevWristZ && dt > 0 && t - this.lastPunch > th.punchRefractoryMs) {
        for (let i = 0; i < 2; i++) {
          const speed = (this.prevWristZ[i] - z[i]) / c.torso / dt;
          const ahead = (body.shZ - z[i]) / c.torso;
          const chest = ys[i] > body.noseY && ys[i] < body.hipY;
          if (speed > th.punchSpeed && ahead > th.punchReach && chest) {
            this.lastPunch = t;
            out.push({ type: "punch", t });
            break;
          }
        }
      }
      this.prevWristZ = z;
    }

    // --- slow baseline drift while standing normally -----------------------
    if ((th.laneMode === "step" || lane === 0) && !this.ducking && Math.abs(rise) < 0.06 && Math.abs(drop) < 0.06) {
      const a = th.driftAlpha;
      c.hipY += (body.hipY - c.hipY) * a;
      c.shY += (body.shY - c.shY) * a;
      if (body.anklesVisible) c.ankleY += (body.ankleY - c.ankleY) * a;
    }

    this.debug = { rise, vy, drop, dx, lane, ducking: this.ducking, handsUp: handsProgress };
    return out;
  }
}
