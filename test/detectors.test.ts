import { describe, expect, it } from "vitest";
import type { Body } from "../src/platform/motion/body";
import { Calibrator } from "../src/platform/motion/Calibration";
import { Detectors } from "../src/platform/motion/detectors";
import type { MotionEvent } from "../src/platform/motion/events";

const base: Body = {
  t: 0, hipX: 0.66, hipY: 0.55, shY: 0.3, noseY: 0.2, lWristY: 0.55, rWristY: 0.55,
  ankleY: 0.92, anklesVisible: true, wristsVisible: true, torso: 0.25, shoulderW: 0.12,
};
const at = (t: number, over: Partial<Body> = {}): Body => ({ ...base, ...over, t });

function calibrated(): Detectors {
  const c = new Calibrator();
  for (let t = 0; t <= 2600; t += 33) c.update(at(t), t);
  expect(c.result).not.toBeNull();
  return new Detectors({ ...c.result! });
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

  it("maps sidesteps to lanes with hysteresis", () => {
    const d = calibrated();
    const w = base.shoulderW;
    const ev = play(d, [
      at(3000, { hipX: base.hipX - 1.0 * w }),
      at(3033, { hipX: base.hipX - 0.8 * w }), // inside hysteresis: stay left
      at(3066, { hipX: base.hipX }),
      at(3100, { hipX: base.hipX + 1.0 * w }),
    ]).filter((e) => e.type === "lane");
    expect(ev.map((e) => (e as { lane: number }).lane)).toEqual([-1, 0, 1]);
  });

  it("fires hands-up once after a one-second hold", () => {
    const d = calibrated();
    const frames = Array.from({ length: 45 }, (_, i) => at(3000 + i * 33, { lWristY: 0.1, rWristY: 0.1 }));
    expect(play(d, frames).filter((e) => e.type === "handsUpHold").length).toBe(1);
  });
});
