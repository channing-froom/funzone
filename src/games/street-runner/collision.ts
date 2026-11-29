import { CFG, KINDS, laneX, type Kind } from "./config";

export interface RunnerBox {
  x: number;
  bottom: number;
  top: number;
}

/** Lanes the runner's body overlaps (two while sliding between lanes). */
export function lanesOverlapped(x: number): number[] {
  const reach = CFG.runnerHalfW + CFG.obstacleHalfW;
  return [0, 1, 2].filter((l) => Math.abs(x - laneX(l - 1)) < reach);
}

/** True if a slot obstacle at world z (runner at z=0) hits the runner. */
export function hits(kind: Kind, z: number, r: RunnerBox): boolean {
  const spec = KINDS[kind];
  if (Math.abs(z) > spec.depth / 2 + 0.15) return false;
  const f = CFG.forgive;
  return r.bottom < spec.y1 - f && r.top > spec.y0 + f;
}

/**
 * Coins are collected only when their centre is inside the runner's body height, so a
 * coin floating above head height needs a jump and a coin under scaffolding needs a duck.
 */
export function collects(coinY: number, coinD: number, dist: number, r: RunnerBox): boolean {
  return Math.abs(dist - coinD) < 0.6 && coinY > r.bottom - 0.1 && coinY < r.top + 0.1;
}
