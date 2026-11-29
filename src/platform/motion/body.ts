import { LM } from "../pose/landmarks";
import type { Landmark } from "../pose/PoseProvider";

/**
 * Body measurements for one frame, in "square" units: x is mirrored (player's left is
 * screen left) and scaled by the video aspect so x and y share a scale. y grows downward.
 */
export interface Body {
  t: number;
  hipX: number;
  hipY: number;
  shY: number;
  noseY: number;
  lWristY: number;
  rWristY: number;
  ankleY: number;
  anklesVisible: boolean;
  wristsVisible: boolean;
  torso: number;
  shoulderW: number;
  /** Per-leg and per-arm detail for high knees, reaching and punching (optional so tests can leave them out). */
  lAnkleY?: number;
  rAnkleY?: number;
  lKneeY?: number;
  rKneeY?: number;
  kneesVisible?: boolean;
  /** Depth (MediaPipe z, smaller = nearer the camera), in the same units as x. */
  lWristZ?: number;
  rWristZ?: number;
  shZ?: number;
}

export interface Pt { x: number; y: number; z: number; v: number }

const VIS = 0.5;

/** Mirror + aspect-correct the raw landmarks. */
export function toSquare(lms: Landmark[], aspect: number): Pt[] {
  return lms.map((p) => ({ x: (1 - p.x) * aspect, y: p.y, z: (p.z ?? 0) * aspect, v: p.v }));
}

export function measure(pts: Pt[], t: number): Body | null {
  const core = [LM.NOSE, LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP];
  if (core.some((i) => !pts[i] || pts[i].v < VIS)) return null;
  const ls = pts[LM.L_SHOULDER], rs = pts[LM.R_SHOULDER];
  const lh = pts[LM.L_HIP], rh = pts[LM.R_HIP];
  const la = pts[LM.L_ANKLE], ra = pts[LM.R_ANKLE];
  const lw = pts[LM.L_WRIST], rw = pts[LM.R_WRIST];
  const lk = pts[LM.L_KNEE], rk = pts[LM.R_KNEE];
  const shX = (ls.x + rs.x) / 2, shY = (ls.y + rs.y) / 2;
  const hipX = (lh.x + rh.x) / 2, hipY = (lh.y + rh.y) / 2;
  return {
    t,
    hipX,
    hipY,
    shY,
    noseY: pts[LM.NOSE].y,
    lWristY: lw.y,
    rWristY: rw.y,
    ankleY: (la.y + ra.y) / 2,
    anklesVisible: la.v >= VIS && ra.v >= VIS,
    wristsVisible: lw.v >= VIS && rw.v >= VIS,
    torso: Math.hypot(shX - hipX, shY - hipY),
    shoulderW: Math.abs(ls.x - rs.x),
    lAnkleY: la.y,
    rAnkleY: ra.y,
    lKneeY: lk.y,
    rKneeY: rk.y,
    kneesVisible: lk.v >= VIS && rk.v >= VIS,
    lWristZ: lw.z,
    rWristZ: rw.z,
    shZ: (ls.z + rs.z) / 2,
  };
}
