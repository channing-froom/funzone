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
  laneEnter: 0.9, // hip offset from centre, × shoulder width
  laneExit: 0.7,
  handsUpMs: 1000,
  lostMs: 300,
  driftAlpha: 0.002,
};
export type Thresholds = typeof TH;
