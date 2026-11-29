import { describe, expect, it } from "vitest";
import type { Body } from "../src/platform/motion/body";
import { Calibrator } from "../src/platform/motion/Calibration";
import { Detectors } from "../src/platform/motion/detectors";
import { TH } from "../src/platform/motion/thresholds";
import type { MotionEvent } from "../src/platform/motion/events";

const base: Body = {
  t: 0, hipX: 0.66, hipY: 0.55, shY: 0.3, noseY: 0.2, lWristY: 0.55, rWristY: 0.55,
  ankleY: 0.92, anklesVisible: true, wristsVisible: true, torso: 0.25, shoulderW: 0.12,
};
const at = (t: number, over: Partial<Body> = {}): Body => ({ ...base, ...over, t });

function calibrated(th = TH): Detectors {
  const c = new Calibrator();
  for (let t = 0; t <= 2600; t += 33) c.update(at(t), t);
  expect(c.result).not.toBeNull();
  return new Detectors({ ...c.result! }, th);
}

/** Frames that glide the hips from x0 to x1 over ms, then hold still for holdMs. */
function glide(t0: number, x0: number, x1: number, ms: number, holdMs = 600): Body[] {
  const out: Body[] = [];
  for (let t = 0; t <= ms; t += 33) out.push(at(t0 + t, { hipX: x0 + (x1 - x0) * (t / ms) }));
  for (let t = ms + 33; t <= ms + holdMs; t += 33) out.push(at(t0 + t, { hipX: x1 }));
  return out;
}

function play(d: Detectors, frames: Body[]): MotionEvent[] {
  return frames.flatMap((b) => d.update(b, b.t));
}

describe("Calibrator", () => {
  it("asks the player to step back when feet are hidden", () => {
    const c = new Calibrator();
    c.update(at(0, { anklesVisible: false }), 0);
    expect(c.status.message).toMatch(/feet/);
  });
  it("restarts when the player moves", () => {
    const c = new Calibrator();
    c.update(at(0), 0);
    c.update(at(1000, { hipX: 0.9 }), 1000);
    expect(c.status.progress).toBe(0);
  });
});

describe("Detectors", () => {
  it("stays silent while standing still", () => {
    const d = calibrated();
    const frames = Array.from({ length: 300 }, (_, i) => at(3000 + i * 33));
    expect(play(d, frames)).toEqual([]);
  });

  it("fires one jump for a hop", () => {
    const d = calibrated();
    const frames: Body[] = [];
    // rise 0.08 over 200ms then fall back
    for (let i = 0; i <= 20; i++) {
      const t = 3000 + i * 33;
      const k = Math.sin(Math.min(i / 12, 1) * Math.PI);
      frames.push(at(t, { hipY: base.hipY - 0.06 * k, shY: base.shY - 0.06 * k, ankleY: base.ankleY - 0.05 * k }));
    }
    const ev = play(d, frames).filter((e) => e.type === "jump");
    expect(ev.length).toBe(1);
  });

  it("detects duck start and end", () => {
    const d = calibrated();
    const frames: Body[] = [];
    for (let i = 0; i < 20; i++) frames.push(at(3000 + i * 33, { shY: base.shY + 0.1, noseY: base.noseY + 0.1 }));
    for (let i = 20; i < 30; i++) frames.push(at(3000 + i * 33));
    const types = play(d, frames).map((e) => e.type);
    expect(types).toContain("duckStart");
    expect(types).toContain("duckEnd");
    expect(types).not.toContain("jump");
  });

  it("position mode maps where you stand to lanes, with hysteresis", () => {
    const d = calibrated({ ...TH, laneMode: "position" });
    const w = base.shoulderW;
    const ev = play(d, [
      at(3000, { hipX: base.hipX - 1.0 * w }),
      at(3033, { hipX: base.hipX - 0.8 * w }), // inside hysteresis: stay left
      at(3066, { hipX: base.hipX }),
      at(3100, { hipX: base.hipX + 1.0 * w }),
    ]).filter((e) => e.type === "lane");
    expect(ev.map((e) => (e as { lane: number }).lane)).toEqual([-1, 0, 1]);
  });

  it("step mode latches: one sidestep moves one lane and it stays", () => {
    const d = calibrated();
    const w = base.shoulderW;
    const x0 = base.hipX;
    const lanes = (frames: Body[]) =>
      play(d, frames).filter((e) => e.type === "lane").map((e) => (e as { lane: number }).lane);
    // step left and stay there: one event, lane -1
    expect(lanes(glide(3000, x0, x0 - 1.2 * w, 250))).toEqual([-1]);
    // standing still in the new spot keeps the lane
    expect(lanes(glide(4000, x0 - 1.2 * w, x0 - 1.2 * w, 33, 1500))).toEqual([]);
    // step back right: centre lane; another step right: right lane
    expect(lanes(glide(6000, x0 - 1.2 * w, x0, 250))).toEqual([0]);
    expect(lanes(glide(7000, x0, x0 + 1.2 * w, 250))).toEqual([1]);
    // a further step right is clamped at the edge
    expect(lanes(glide(8000, x0 + 1.2 * w, x0 + 2.4 * w, 250))).toEqual([]);
  });

  it("fires hands-up once after a one-second hold", () => {
    const d = calibrated();
    const frames = Array.from({ length: 45 }, (_, i) => at(3000 + i * 33, { lWristY: 0.1, rWristY: 0.1 }));
    expect(play(d, frames).filter((e) => e.type === "handsUpHold").length).toBe(1);
  });

  it("counts high knees as cadence and never as a jump", () => {
    const d = calibrated();
    const frames: Body[] = [];
    // 3 steps a second (180 spm) for 4 s: knees alternate, the lifted foot leaves the floor
    for (let i = 0; i < 120; i++) {
      const t = 3000 + i * 33;
      const ph = Math.sin((t / 1000) * Math.PI * 3);
      const l = Math.max(0, ph), r = Math.max(0, -ph);
      frames.push(at(t, {
        kneesVisible: true, lKneeY: 0.74 - 0.09 * l, rKneeY: 0.74 - 0.09 * r,
        lAnkleY: 0.92 - 0.1 * l, rAnkleY: 0.92 - 0.1 * r, ankleY: 0.92 - 0.05 * (l + r),
        hipY: base.hipY - 0.01 * (l + r),
      }));
    }
    const ev = play(d, frames);
    expect(ev.some((e) => e.type === "jump")).toBe(false);
    const cad = ev.filter((e): e is Extract<MotionEvent, { type: "cadence" }> => e.type === "cadence");
    expect(cad.length).toBeGreaterThan(5);
    expect(cad[cad.length - 1].spm).toBeGreaterThan(140);
  });

  it("reaching up with one hand starts and ends a reach, without the pause gesture", () => {
    const d = calibrated();
    const frames: Body[] = [];
    for (let i = 0; i < 20; i++) frames.push(at(3000 + i * 33, { rWristY: base.noseY - 0.1 }));
    for (let i = 20; i < 30; i++) frames.push(at(3000 + i * 33));
    const types = play(d, frames).map((e) => e.type);
    expect(types).toContain("reachStart");
    expect(types).toContain("reachEnd");
    expect(types).not.toContain("handsUpHold");
  });

  it("fires a punch when a wrist drives toward the camera at chest height", () => {
    const d = calibrated();
    const frames: Body[] = [];
    for (let i = 0; i < 10; i++) {
      const k = Math.min(1, i / 4);
      frames.push(at(3000 + i * 33, { shZ: 0, lWristZ: 0, rWristZ: -0.15 * k, rWristY: 0.38 }));
    }
    expect(play(d, frames).filter((e) => e.type === "punch").length).toBe(1);
  });
});
