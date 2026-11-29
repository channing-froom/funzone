import type { Lane } from "../../platform/motion/events";

export type Action = "jump" | "duck" | "dodge";
export type Kind =
  | "fence" | "puddle" | "bump" | "board"
  | "scaffold" | "sign" | "heightbar"
  | "car" | "barrier" | "skip" | "crates";

export interface KindSpec {
  action: Action;
  /** Vertical hit volume in metres. */
  y0: number;
  y1: number;
  /** Depth along the street in metres. */
  depth: number;
}

export const KINDS: Record<Kind, KindSpec> = {
  fence: { action: "jump", y0: 0, y1: 0.6, depth: 0.4 },
  puddle: { action: "jump", y0: 0, y1: 0.25, depth: 1.4 },
  bump: { action: "jump", y0: 0, y1: 0.45, depth: 0.8 },
  board: { action: "jump", y0: 0, y1: 0.7, depth: 0.5 },
  scaffold: { action: "duck", y0: 1.1, y1: 2.6, depth: 1.0 },
  sign: { action: "duck", y0: 1.1, y1: 2.0, depth: 0.3 },
  heightbar: { action: "duck", y0: 1.1, y1: 2.5, depth: 0.4 },
  car: { action: "dodge", y0: 0, y1: 3, depth: 3.2 },
  barrier: { action: "dodge", y0: 0, y1: 3, depth: 0.6 },
  skip: { action: "dodge", y0: 0, y1: 3, depth: 1.8 },
  crates: { action: "dodge", y0: 0, y1: 3, depth: 1.2 },
};

/** Lane index 0..2 → pool of [kind, weight]. Each lane has its own personality. */
export const POOLS: readonly (readonly (readonly [Kind, number])[])[] = [
  // left · shopfront pavement (duck-heavy)
  [["scaffold", 22], ["sign", 18], ["board", 20], ["crates", 10]],
  // centre · the road (dodge-heavy)
  [["car", 22], ["barrier", 15], ["bump", 20], ["sign", 5]],
  // right · park edge (jump-heavy)
  [["fence", 25], ["puddle", 20], ["heightbar", 15], ["skip", 10]],
];

export const LANE_X = 2.6; // metres between lane centres
export const laneX = (l: Lane | number) => l * LANE_X;

export const CFG = {
  rowLen: 4, // minimum metres between rows
  lookAheadS: 6, // generate this many seconds of street ahead
  /** A long, floaty jump (about 1 s in the air, 1.9 m high) so obstacles are easy to clear. */
  jumpVel: 7.6,
  gravity: 15,
  jumpBufferMs: 120,
  /** A slide always lasts at least this long, even if you stand up straight away. */
  duckMinS: 0.9,
  laneSlideS: 0.18,
  runnerHeight: 1.8,
  duckHeight: 0.9,
  runnerHalfW: 0.35,
  obstacleHalfW: 0.8,
  forgive: 0.15,
  ghostS: 1.0, // blinking, no-collision time after getting back up
  fallS: 1.4, // knocked down → lying → back on your feet
  coinPace: 0.35, // each coin adds this many seconds to the speed ramp
  /** Coin heights: ground coins anyone running collects; jump coins need you in the air. */
  coinGroundY: 0.6,
  coinJumpY: 2.35,
  coinDuckY: 0.45,
  lives: 3,
  coinValue: 10,
  maxStreak: 3,
  /** Collecting this many coins in one run gives back a lost life. */
  coinsPerLife: 50,
  /** Coins taken within this many seconds of each other count as a combo. */
  comboS: 1.2,
  /** Hints appear when an obstacle of a not-yet-seen colour is this close (m). */
  hintAtM: 16,
  /** Power-up tokens: earliest distance, minimum spacing (m), and how long each lasts (s). */
  powerFirstM: 160,
  powerEveryM: 320,
  boostS: 10,
  boostMul: 1.6,
  smashS: 8,
  smashBonus: 25,
  tokenY: 1.0,
  /** Endless runs: hits in the first this-many seconds cost no life. */
  graceS: 30,
  /** Timed workouts: a hit costs this many points instead of a life. */
  stumblePenalty: 50,
  /** Points for a perfect jump or slide; five in a row double coins for this long. */
  perfectBonus: 5,
  doubleCoinsS: 10,
  /** Overhead rings: height, and how many coins one is worth. */
  ringY: 2.3,
  ringCoins: 3,
  /**
   * Running in place (camera play): steps a minute → speed multiplier. Standing still
   * eases you down, high knees push you past the stage's normal pace.
   */
  cadenceLow: 40,
  cadenceHigh: 160,
  effortMin: 0.8,
  effortMax: 1.15,
  /** Smash: a punch breaks the next obstacle in your lane this far ahead (m). */
  punchReach: 12,
};

export type Power = "boost" | "smash";

/** What to tell the player when an obstacle of each action ends their run. */
export const ACTION_TIP: Record<Action, string> = {
  jump: "Jump over yellow",
  duck: "Duck under teal",
  dodge: "Step aside on red",
};
