/** All detector thresholds, in body units (multiples of calibrated torso / shoulder width). */
export const TH = {
  jumpRise: 0.12, // hips above baseline, × torso
  jumpVel: 0.8, // upward hip speed, × torso per second
  ankleRise: 0.06, // both ankles above baseline, × torso (only if feet visible)
  jumpRefractoryMs: 350,
  duckEnter: 0.3, // shoulders below baseline, × torso
  duckExit: 0.15,
  duckHoldMs: 100,
  duckAfterJumpMs: 400,
  /**
   * "step": a sidestep moves you one lane and you stay there until you step again
   * (works in small rooms). "position": your lane follows where you stand.
   */
  laneMode: "step" as "step" | "position",
  laneStep: 0.8, // step mode: hip travel from the last resting spot, × shoulder width
  laneSettleMs: 450, // step mode: wait this long (or until still) before the next step counts
  laneEnter: 0.9, // position mode: hip offset from centre, × shoulder width
  laneExit: 0.7,
  handsUpMs: 1000,
  kneeLift: 0.2, // high knees: one knee above the other, × torso
  kneeDrop: 0.08, // ...and back down before the next step counts
  cadenceWindowMs: 3000,
  reachAbove: 0.1, // a wrist this far above the nose, × torso
  punchSpeed: 2.5, // wrist moving toward the camera, × torso per second
  punchReach: 0.35, // wrist ahead of the shoulders, × torso
  punchRefractoryMs: 350,
  lostMs: 300,
  driftAlpha: 0.002,
};
export type Thresholds = typeof TH;
