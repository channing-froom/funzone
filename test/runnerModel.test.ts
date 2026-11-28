import { describe, expect, it } from "vitest";
import { DODGE_TURN, RUNNERS, SLIDE_ROLL, buildRunner, poseRunner } from "../src/games/street-runner/art/runnerModel";

describe("runner model motions", () => {
  const rig = buildRunner(RUNNERS.kip);

  it("builds both runners", () => {
    expect(rig.root.children.length).toBeGreaterThan(0);
    expect(buildRunner(RUNNERS.juno).root.children.length).toBeGreaterThan(0);
  });

  it("leans forward while sprinting", () => {
    poseRunner(rig, { runPhase: 1 });
    expect(rig.body.rotation.x).toBeGreaterThan(0.3);
  });

  it("keeps the forward lean through a jump", () => {
    poseRunner(rig, { runPhase: 1, air: 1, lift: 1 });
    expect(rig.body.rotation.x).toBeGreaterThan(0.3);
    poseRunner(rig, { runPhase: 1, air: 1, lift: -1 });
    expect(rig.body.rotation.x).toBeGreaterThan(0);
  });

  it("rolls about a quarter turn onto the hip in a full slide", () => {
    poseRunner(rig, { runPhase: 1, slide: 1 });
    expect(rig.body.rotation.z).toBeCloseTo(SLIDE_ROLL, 5);
    expect(rig.body.rotation.x).toBeCloseTo(0, 5);
  });

  it("turns side-on toward the lane change, and not while sliding", () => {
    poseRunner(rig, { runPhase: 1, dodge: 1 });
    expect(rig.body.rotation.y).toBeCloseTo(DODGE_TURN, 5);
    poseRunner(rig, { runPhase: 1, dodge: -1 });
    expect(rig.body.rotation.y).toBeCloseTo(-DODGE_TURN, 5);
    poseRunner(rig, { runPhase: 1, dodge: 1, slide: 1 });
    expect(rig.body.rotation.y).toBeCloseTo(0, 5);
  });
});
