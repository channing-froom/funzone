/**
 * Procedural runner pose, independent of any mesh. Angles are in radians and
 * use plain meanings (forward swing is positive, a bend is positive), so each
 * character rig converts them to its own bone axes.
 */
export interface PoseInput {
  /** Run cycle phase in radians. */
  runPhase: number;
  airborne: boolean;
  /** 0 upright, 1 fully into the feet-first slide (the player ducks, the runner slides). */
  slide: number;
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
  /** Backward tilt of the whole body at the hips; used by the slide. */
  pitchBack: number;
  /** Forward lean of the spine. */
  lean: number;
  legL: LimbPose;
  legR: LimbPose;
  armL: LimbPose;
  armR: LimbPose;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: LimbPose, b: LimbPose, t: number): LimbPose => ({ swing: lerp(a.swing, b.swing, t), bend: lerp(a.bend, b.bend, t) });

/** Feet-first slide: hips low and tilted back, lead leg straight, trailing knee up, one hand skimming behind. */
const SLIDE: RunnerPose = {
  hipsDrop: 0.7,
  pitchBack: 0.9,
  lean: 0.4,
  legL: { swing: 0.55, bend: 0.12 },
  legR: { swing: 1.2, bend: 2.35 },
  armL: { swing: 0.7, bend: 1.1 },
  armR: { swing: -1.0, bend: 0.15 },
};

export function runnerPose(input: PoseInput): RunnerPose {
  const s = Math.sin(input.runPhase);
  const c = Math.cos(input.runPhase);
  const base: RunnerPose = input.airborne
    ? {
        hipsDrop: 0,
        pitchBack: 0,
        lean: 0.05,
        legL: { swing: 1.1, bend: 1.6 },
        legR: { swing: 0.5, bend: 1.1 },
        armL: { swing: 1.2, bend: 0.5 },
        armR: { swing: 1.2, bend: 0.5 },
      }
    : {
        hipsDrop: 0.03 - Math.abs(c) * 0.05,
        pitchBack: 0,
        lean: 0.17,
        legL: { swing: s * 0.85, bend: 0.3 + 1.15 * Math.max(0, c) },
        legR: { swing: -s * 0.85, bend: 0.3 + 1.15 * Math.max(0, -c) },
        armL: { swing: -s * 0.95, bend: 1.35 },
        armR: { swing: s * 0.95, bend: 1.35 },
      };
  const d = Math.min(1, Math.max(0, input.slide));
  if (d === 0) return base;
  return {
    hipsDrop: lerp(base.hipsDrop, SLIDE.hipsDrop, d),
    pitchBack: lerp(base.pitchBack, SLIDE.pitchBack, d),
    lean: lerp(base.lean, SLIDE.lean, d),
    legL: mix(base.legL, SLIDE.legL, d),
    legR: mix(base.legR, SLIDE.legR, d),
    armL: mix(base.armL, SLIDE.armL, d),
    armR: mix(base.armR, SLIDE.armR, d),
  };
}
