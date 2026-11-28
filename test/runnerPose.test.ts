import { describe, expect, it } from "vitest";
import { runnerPose } from "../src/games/street-runner/art/runnerPose";

describe("runnerPose", () => {
  it("swings legs in opposite directions, and each arm against its leg", () => {
    const p = runnerPose({ runPhase: Math.PI / 2, airborne: false, slide: 0 });
    expect(p.legL.swing).toBeCloseTo(-p.legR.swing);
    expect(Math.sign(p.armL.swing)).toBe(-Math.sign(p.legL.swing));
    expect(Math.sign(p.armR.swing)).toBe(-Math.sign(p.legR.swing));
  });

  it("never bends a knee or elbow backwards", () => {
    for (let ph = 0; ph < Math.PI * 2; ph += 0.2) {
      for (const slide of [0, 0.5, 1]) {
        const p = runnerPose({ runPhase: ph, airborne: false, slide });
        for (const l of [p.legL, p.legR, p.armL, p.armR]) expect(l.bend).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("drops the hips and tilts back as the slide deepens", () => {
    const up = runnerPose({ runPhase: 0, airborne: false, slide: 0 });
    const half = runnerPose({ runPhase: 0, airborne: false, slide: 0.5 });
    const down = runnerPose({ runPhase: 0, airborne: false, slide: 1 });
    expect(half.hipsDrop).toBeGreaterThan(up.hipsDrop);
    expect(down.hipsDrop).toBeGreaterThan(half.hipsDrop);
    expect(down.pitchBack).toBeGreaterThan(half.pitchBack);
    expect(up.pitchBack).toBe(0);
    // lead leg stays nearly straight while the trailing knee folds
    expect(down.legL.bend).toBeLessThan(0.3);
    expect(down.legR.bend).toBeGreaterThan(2);
  });

  it("tucks both legs forward in the air, whatever the run phase", () => {
    const a = runnerPose({ runPhase: 0.3, airborne: true, slide: 0 });
    const b = runnerPose({ runPhase: 2.9, airborne: true, slide: 0 });
    expect(a).toEqual(b);
    expect(a.legL.swing).toBeGreaterThan(0);
    expect(a.legR.swing).toBeGreaterThan(0);
  });
});
