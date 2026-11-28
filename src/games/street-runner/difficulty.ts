export interface Difficulty {
  stage: "Warm-up" | "Jog" | "Run" | "Sprint";
  speed: number; // m/s
  reaction: number; // seconds of warning between action rows
  density: number; // chance a lane slot is filled
  singleLane: boolean; // warm-up: max one obstacle per row
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.min(Math.max(k, 0), 1);

/** Difficulty curve over run time in seconds (see docs/plan/04-procgen.md). */
export function difficultyAt(t: number): Difficulty {
  if (t < 30) return { stage: "Warm-up", speed: 6, reaction: 1.1, density: 0.45, singleLane: true };
  if (t < 90) {
    const k = (t - 30) / 60;
    return { stage: "Jog", speed: lerp(6, 9, k), reaction: lerp(1.1, 0.9, k), density: 0.58, singleLane: false };
  }
  if (t < 150) {
    const k = (t - 90) / 60;
    return { stage: "Run", speed: lerp(9, 12, k), reaction: lerp(0.9, 0.75, k), density: 0.68, singleLane: false };
  }
  const k = (t - 150) / 90;
  return { stage: "Sprint", speed: lerp(12, 14, k), reaction: lerp(0.75, 0.65, k), density: 0.76, singleLane: false };
}
