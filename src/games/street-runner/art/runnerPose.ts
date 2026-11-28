/**
 * Procedural runner pose, independent of any mesh. Angles are in radians and
 * use plain meanings (forward swing is positive, a bend is positive), so each
 * character rig converts them to its own bone axes.
 */
export interface PoseInput {
  /** Run cycle phase in radians. */
  runPhase: number;
  airborne: boolean;
  /** 0 standing, 1 fully ducked. */
  duck: number;
}

export interface LimbPose {
  /** Swing at the hip or shoulder; forward is positive. */
  swing: number;
  /** Knee or elbow bend; always positive. */
  bend: number;
}

export interface RunnerPose {
  /** How far the hips drop, as a fraction of leg length (0..1). */
  hipsDrop: number;
  /** Forward lean of the spine. */
  lean: number;
  legL: LimbPose;
  legR: LimbPose;
  armL: LimbPose;
  armR: LimbPose;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: LimbPose, b: LimbPose, t: number): LimbPose => ({ swing: lerp(a.swing, b.swing, t), bend: lerp(a.bend, b.bend, t) });

const DUCK: RunnerPose = {
  hipsDrop: 0.5,
  lean: 0.85,
  legL: { swing: 1.4, bend: 2.0 },
  legR: { swing: 1.25, bend: 1.95 },
  armL: { swing: 1.0, bend: 1.4 },
  armR: { swing: 1.0, bend: 1.4 },
};

export function runnerPose(input: PoseInput): RunnerPose {
  const s = Math.sin(input.runPhase);
  const c = Math.cos(input.runPhase);
  const base: RunnerPose = input.airborne
    ? {
        hipsDrop: 0,
        lean: 0.05,
        legL: { swing: 1.1, bend: 1.6 },
        legR: { swing: 0.5, bend: 1.1 },
        armL: { swing: 1.2, bend: 0.5 },
        armR: { swing: 1.2, bend: 0.5 },
      }
    : {
        hipsDrop: 0.03 - Math.abs(c) * 0.05,
        lean: 0.17,
        legL: { swing: s * 0.85, bend: 0.3 + 1.15 * Math.max(0, c) },
        legR: { swing: -s * 0.85, bend: 0.3 + 1.15 * Math.max(0, -c) },
        armL: { swing: -s * 0.95, bend: 1.35 },
        armR: { swing: s * 0.95, bend: 1.35 },
      };
  const d = Math.min(1, Math.max(0, input.duck));
  if (d === 0) return base;
  return {
    hipsDrop: lerp(base.hipsDrop, DUCK.hipsDrop, d),
    lean: lerp(base.lean, DUCK.lean, d),
    legL: mix(base.legL, DUCK.legL, d),
    legR: mix(base.legR, DUCK.legR, d),
    armL: mix(base.armL, DUCK.armL, d),
    armR: mix(base.armR, DUCK.armR, d),
  };
}
