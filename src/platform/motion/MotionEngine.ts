import { LM } from "../pose/landmarks";
import type { PosePerson } from "../pose/PoseProvider";
import { measure, toSquare, type Body, type Pt } from "./body";
import { Calibrator } from "./Calibration";
import { Detectors } from "./detectors";
import type { MotionBus } from "./events";
import { OneEuro } from "./OneEuro";

const USED = Object.values(LM);

/** Camera landmarks → smoothing → calibration → detectors → MotionBus. */
export class MotionEngine {
  readonly calibrator = new Calibrator();
  detectors: Detectors | null = null;
  calibrating = false;
  /** Latest smoothed, mirrored points (square units) for drawing. */
  points: Pt[] | null = null;
  body: Body | null = null;
  aspect = 4 / 3;
  private fx = new Map<number, OneEuro>();
  private fy = new Map<number, OneEuro>();

  constructor(private bus: MotionBus) {
    for (const i of USED) {
      this.fx.set(i, new OneEuro());
      this.fy.set(i, new OneEuro());
    }
  }

  get calibrated(): boolean {
    return !!this.detectors;
  }

  startCalibration(): void {
    this.calibrator.reset();
    this.detectors = null;
    this.calibrating = true;
  }

  process(persons: PosePerson[], aspect: number, t: number): void {
    this.aspect = aspect;
    const p = persons[0];
    if (!p) {
      this.points = null;
      this.body = null;
      this.fx.forEach((f) => f.reset());
      this.fy.forEach((f) => f.reset());
    } else {
      const pts = toSquare(p.landmarks, aspect);
      for (const i of USED) {
        const pt = pts[i];
        if (!pt) continue;
        pt.x = this.fx.get(i)!.filter(pt.x, t);
        pt.y = this.fy.get(i)!.filter(pt.y, t);
      }
      this.points = pts;
      this.body = measure(pts, t);
    }

    if (this.calibrating) {
      const s = this.calibrator.update(this.body, t);
      if (s.progress >= 1 && this.calibrator.result) {
        this.calibrating = false;
        this.detectors = new Detectors({ ...this.calibrator.result });
      }
      return;
    }
    if (this.detectors) {
      for (const e of this.detectors.update(this.body, t)) this.bus.emit(e);
    }
  }
}
