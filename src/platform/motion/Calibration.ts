import type { Body } from "./body";

export interface Calib {
  hipY: number;
  shY: number;
  ankleY: number;
  torso: number;
  shoulderW: number;
  centreX: number;
}

export interface CalibStatus {
  progress: number; // 0..1
  message: string;
  ok: boolean;
}

const HOLD_MS = 2500;
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

/** Collects a still, fully visible standing pose and turns it into baselines. */
export class Calibrator {
  private samples: Body[] = [];
  private start = 0;
  result: Calib | null = null;
  status: CalibStatus = { progress: 0, message: "Step into view", ok: false };
  /** Allow calibration without visible feet (small rooms). */
  allowNoFeet = false;

  reset(): void {
    this.samples = [];
    this.result = null;
    this.status = { progress: 0, message: "Step into view", ok: false };
  }

  private fail(message: string): CalibStatus {
    this.samples = [];
    this.status = { progress: 0, message, ok: false };
    return this.status;
  }

  update(body: Body | null, t: number): CalibStatus {
    if (this.result) return this.status;
    if (!body) return this.fail("We can't see you yet. Stand in the middle of the picture.");
    if (body.torso > 0.4) return this.fail("Step back a little.");
    if (!body.anklesVisible && !this.allowNoFeet) return this.fail("Step back until your feet are in view.");
    if (this.samples.length) {
      const first = this.samples[0];
      const moved = Math.abs(body.hipX - first.hipX) + Math.abs(body.hipY - first.hipY);
      if (moved > 0.25 * first.torso) return this.fail("Stand still with your arms by your sides.");
    } else {
      this.start = t;
    }
    this.samples.push(body);
    const progress = Math.min((t - this.start) / HOLD_MS, 1);
    this.status = { progress, message: "Hold still…", ok: true };
    if (progress >= 1) {
      const s = this.samples;
      this.result = {
        hipY: median(s.map((b) => b.hipY)),
        shY: median(s.map((b) => b.shY)),
        ankleY: median(s.map((b) => b.ankleY)),
        torso: median(s.map((b) => b.torso)),
        shoulderW: median(s.map((b) => b.shoulderW)),
        centreX: median(s.map((b) => b.hipX)),
      };
      this.status = { progress: 1, message: "Calibrated", ok: true };
    }
    return this.status;
  }
}
