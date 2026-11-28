import { describe, expect, it } from "vitest";
import { runnerPose } from "../src/games/street-runner/art/runnerPose";

describe("runnerPose", () => {
  it("swings legs in opposite directions, and each arm against its leg", () => {
    const p = runnerPose({ runPhase: Math.PI / 2, airborne: false, duck: 0 });
    expect(p.legL.swing).toBeCloseTo(-p.legR.swing);
    expect(Math.sign(p.armL.swing)).toBe(-Math.sign(p.legL.swing));
    expect(Math.sign(p.armR.swing)).toBe(-Math.sign(p.legR.swing));
  });

  it("never bends a knee or elbow backwards", () => {
    for (let ph = 0; ph < Math.PI * 2; ph += 0.2) {
      for (const duck of [0, 0.5, 1]) {
        const p = runnerPose({ runPhase: ph, airborne: false, duck });
        for (const l of [p.legL, p.legR, p.armL, p.armR]) expect(l.bend).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("drops the hips and leans in as the duck deepens", () => {
    const up = runnerPose({ runPhase: 0, airborne: false, duck: 0 });
    const half = runnerPose({ runPhase: 0, airborne: false, duck: 0.5 });
    const down = runnerPose({ runPhase: 0, airborne: false, duck: 1 });
    expect(half.hipsDrop).toBeGreaterThan(up.hipsDrop);
    expect(down.hipsDrop).toBeGreaterThan(half.hipsDrop);
    expect(down.lean).toBeGreaterThan(up.lean);
  });

  it("tucks both legs forward in the air, whatever the run phase", () => {
    const a = runnerPose({ runPhase: 0.3, airborne: true, duck: 0 });
    const b = runnerPose({ runPhase: 2.9, airborne: true, duck: 0 });
    expect(a).toEqual(b);
    expect(a.legL.swing).toBeGreaterThan(0);
    expect(a.legR.swing).toBeGreaterThan(0);
  });
});
