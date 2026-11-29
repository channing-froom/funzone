import { difficultyAt, type Difficulty } from "./difficulty";

/** Run lengths on offer: 0 = endless, otherwise minutes. */
export const WORKOUT_LENGTHS = [0, 3, 5, 10] as const;
export type WorkoutLength = (typeof WORKOUT_LENGTHS)[number];

export type PhaseKind = "warm" | "hard" | "easy" | "cool" | "done";

export interface Phase {
  kind: PhaseKind;
  /** 1-based interval number (hard and easy phases), and how many intervals there are. */
  index: number;
  count: number;
  /** Seconds left in this phase. */
  left: number;
}

const HARD_S = 40;
const EASY_S = 20;

/** Warm-up and cool-down are a minute each, 30 s in a 3-minute session. */
export function edges(lengthS: number): { warm: number; cool: number } {
  const e = lengthS <= 180 ? 30 : 60;
  return { warm: e, cool: e };
}

/** Where a timed workout is at time t: warm-up, then 40 s hard / 20 s easy intervals, then cool-down. */
export function phaseAt(lengthS: number, t: number): Phase {
  const { warm, cool } = edges(lengthS);
  const mid = lengthS - warm - cool;
  const count = Math.max(1, Math.round(mid / (HARD_S + EASY_S)));
  if (t >= lengthS) return { kind: "done", index: count, count, left: 0 };
  if (t < warm) return { kind: "warm", index: 0, count, left: warm - t };
  if (t >= lengthS - cool) return { kind: "cool", index: count, count, left: lengthS - t };
  const cycle = mid / count; // stretch the intervals to fill the middle exactly
  const hard = cycle * (HARD_S / (HARD_S + EASY_S));
  const u = t - warm, i = Math.min(count - 1, Math.floor(u / cycle)), w = u - i * cycle;
  return w < hard
    ? { kind: "hard", index: i + 1, count, left: hard - w }
    : { kind: "easy", index: i + 1, count, left: cycle - w };
}

/**
 * Street difficulty during a timed workout. Hard intervals climb from Jog to Sprint over
 * the session; easy intervals are slower recovery rows of coins; warm-up and cool-down are
 * one obstacle at a time.
 */
export function workoutDifficulty(lengthS: number, t: number): Difficulty {
  const p = phaseAt(lengthS, t);
  const { warm, cool } = edges(lengthS);
  const k = Math.min(1, Math.max(0, (t - warm) / Math.max(1, lengthS - warm - cool)));
  const base = difficultyAt(30 + k * 170);
  switch (p.kind) {
    case "warm":
      return difficultyAt(Math.min(29, t));
    case "cool":
    case "done":
      return { ...difficultyAt(10), speed: 5.5, density: 0.35 };
    case "hard":
      return base;
    case "easy":
      return { ...base, speed: Math.max(5, base.speed * 0.75), recover: true };
  }
}
