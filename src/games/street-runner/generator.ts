import { createRng, type Rng } from "../../platform/rng";
import { CFG, KINDS, POOLS, type Action, type Kind } from "./config";
import { difficultyAt, type Difficulty } from "./difficulty";

export type LaneIdx = 0 | 1 | 2;

export interface Row {
  slots: [Kind | null, Kind | null, Kind | null];
  /** The lane of one guaranteed-valid route through this row (R3/R8). */
  route: LaneIdx;
  /** Metres from the previous row to this one. */
  gap: number;
  rest: boolean;
  /** Part of a hand-made set piece (squat tunnel, jump run, zigzag). */
  set?: SetPiece;
}

export type SetPiece = "tunnel" | "jumps" | "zigzag";

/** Time in the air for a full jump. */
const JUMP_AIR_S = (2 * CFG.jumpVel) / CFG.gravity;

export const actionOf = (k: Kind | null): Action | null => (k ? KINDS[k].action : null);

/**
 * Builds the street one row at a time from a seed (R1). The checks after the random
 * fill can only make a row easier, never harder.
 */
export class StreetGenerator {
  private rng: Rng;
  private lastRoute: LaneIdx = 1;
  private lastRouteAction: Action | null = null;
  private streak = 0;
  private sinceRest = 0;
  private restAt: number;
  /** Rows in a row that each lane has held a dodge obstacle (warm-up keeps this to two). */
  private dodgeRun = [0, 0, 0];
  /** Scripted opening: one of each action, straight ahead of where the run starts. */
  private script: { slots: Row["slots"]; route: LaneIdx }[];
  /** Rows of a set piece still to hand out. */
  private queued: Row[] = [];
  private sinceSet = 0;
  private setAt: number;
  /** Stats for debugging and tests. */
  readonly fixes = { allBlocked: 0, unreachable: 0, streak: 0, rest: 0, carRun: 0, sets: 0 };

  constructor(
    readonly seed: number,
    tutorial = true,
    private diff: (t: number) => Difficulty = difficultyAt,
  ) {
    this.rng = createRng(seed);
    this.restAt = this.rng.range(8, 12);
    this.setAt = this.rng.range(10, 16);
    this.script = tutorial
      ? [
          { slots: [null, "fence", null], route: 1 },
          { slots: [null, "sign", null], route: 1 },
          { slots: [null, "barrier", null], route: 2 },
        ]
      : [];
  }

  /** True while the scripted opening rows are still being handed out. */
  get inTutorial(): boolean {
    return this.script.length > 0;
  }

  /** @param t estimated run time (s) at which the runner will reach this row */
  next(t: number): Row {
    const d = this.diff(t);
    const rng = this.rng;

    const queued = this.queued.shift();
    if (queued) return queued;

    // the opening teaches the three colours one at a time, with plenty of room
    const scripted = this.script.shift();
    if (scripted) {
      const act = actionOf(scripted.slots[scripted.route]);
      const gap = Math.max(CFG.rowLen, d.speed * d.reaction) * 2;
      this.streak = act ? 1 : 0;
      this.lastRouteAction = act;
      this.lastRoute = scripted.route;
      this.dodgeRun = scripted.slots.map((k, l) => (actionOf(k) === "dodge" ? this.dodgeRun[l] + 1 : 0));
      return { slots: [...scripted.slots] as Row["slots"], route: scripted.route, gap, rest: false };
    }

    // R6 · breather rows (and every row of a workout's recovery interval)
    if (d.recover || this.sinceRest >= this.restAt) {
      this.sinceRest = 0;
      this.restAt = rng.range(8, 12);
      this.fixes.rest++;
      this.lastRouteAction = null;
      this.streak = 0;
      return { slots: [null, null, null], route: this.lastRoute, gap: d.speed * d.reaction + CFG.rowLen * 2, rest: true };
    }

    // a hand-made set piece every so often once the warm-up is over
    if (!d.singleLane && ++this.sinceSet >= this.setAt) {
      this.sinceSet = 0;
      this.setAt = rng.range(12, 20);
      this.fixes.sets++;
      this.queued = this.setPiece(d);
      return this.queued.shift()!;
    }

    const slots = ([0, 1, 2] as LaneIdx[]).map((l) =>
      rng.next() < d.density ? rng.pickWeighted(POOLS[l]) : null,
    ) as Row["slots"];

    // an action row always has something in it
    if (slots.every((s) => s === null)) {
      const l = rng.int(3) as LaneIdx;
      slots[l] = rng.pickWeighted(POOLS[l]);
    }

    // warm-up: one obstacle at a time
    if (d.singleLane) {
      const filled = [0, 1, 2].filter((l) => slots[l]);
      const keep = filled[rng.int(filled.length)];
      for (const l of filled) if (l !== keep) slots[l] = null;
    }

    // warm-up: no lane gets more than two dodge obstacles in a row (no column of cars)
    if (d.singleLane) {
      for (const l of [0, 1, 2] as LaneIdx[]) {
        if (actionOf(slots[l]) === "dodge" && this.dodgeRun[l] >= 2) {
          const calmer = POOLS[l].filter(([k]) => KINDS[k].action !== "dodge");
          slots[l] = rng.pickWeighted(calmer);
          this.fixes.carRun++;
        }
      }
    }

    // R2 · never block all three lanes
    if (slots.every((s) => actionOf(s) === "dodge")) {
      slots[rng.int(3)] = null;
      this.fixes.allBlocked++;
    }

    // R3 · the route must be reachable with at most one lane change
    const passable = (l: number) => actionOf(slots[l]) !== "dodge";
    let reachable = ([0, 1, 2] as LaneIdx[]).filter((l) => passable(l) && Math.abs(l - this.lastRoute) <= 1);
    if (reachable.length === 0) {
      slots[this.lastRoute] = null;
      reachable = [this.lastRoute];
      this.fixes.unreachable++;
    }

    // prefer empty lanes, then staying put
    reachable.sort(
      (a, b) =>
        (slots[a] ? 1 : 0) - (slots[b] ? 1 : 0) ||
        Math.abs(a - this.lastRoute) - Math.abs(b - this.lastRoute),
    );
    let route = reachable[0];

    // R5 · no more than three of the same body action in a row along the route
    let act = actionOf(slots[route]);
    if (act && act === this.lastRouteAction && this.streak >= CFG.maxStreak) {
      slots[route] = null;
      act = null;
      this.fixes.streak++;
    }

    // R4 · spacing grows with speed; R5 · standing up from a duck takes time
    let gap = Math.max(CFG.rowLen, d.speed * d.reaction);
    if (this.lastRouteAction === "duck" && act === "jump") gap += d.speed * 0.3;
    // a long jump needs room to land before the next row
    if (this.lastRouteAction === "jump") gap = Math.max(gap, d.speed * (JUMP_AIR_S + 0.35));
    if (route !== this.lastRoute) gap = Math.max(gap, d.speed * 0.7);

    if (act) {
      this.streak = act === this.lastRouteAction ? this.streak + 1 : 1;
      this.lastRouteAction = act;
    } else {
      this.streak = 0;
      this.lastRouteAction = null;
    }
    this.lastRoute = route;
    this.dodgeRun = slots.map((k, l) => (actionOf(k) === "dodge" ? this.dodgeRun[l] + 1 : 0));
    this.sinceRest++;
    return { slots, route, gap, rest: false };
  }

  /**
   * Set pieces, all starting from the current route lane so they stay reachable:
   * - tunnel: four rows of scaffolding in one lane, barriers either side (stay low: a wall-sit);
   * - jumps: four roadworks fences in a row, barriers either side (repeated jumps);
   * - zigzag: one open lane per row, moving across the street (quick sidesteps).
   */
  private setPiece(d: Difficulty): Row[] {
    const rng = this.rng;
    const kind: SetPiece = (["tunnel", "jumps", "zigzag"] as const)[rng.int(3)];
    const L = this.lastRoute;
    // 10% spare: the street speeds up a little while a set piece is queued
    const base = Math.max(CFG.rowLen, d.speed * d.reaction) * 1.1;
    const lead = Math.max(base, d.speed * 1.4); // time to line up before it starts
    const rows: Row[] = [];
    const wall = (open: LaneIdx, k: Kind | null): Row["slots"] =>
      [0, 1, 2].map((l) => (l === open ? k : "barrier")) as Row["slots"];
    if (kind === "tunnel" || kind === "jumps") {
      const k: Kind = kind === "tunnel" ? "scaffold" : "fence";
      const gap = kind === "jumps" ? Math.max(base, d.speed * (JUMP_AIR_S + 0.35)) : base;
      for (let i = 0; i < 4; i++) rows.push({ slots: wall(L, k), route: L, gap: i ? gap : lead, rest: false, set: kind });
      this.lastRouteAction = actionOf(k);
      this.lastRoute = L;
    } else {
      let lane = L, dir = L === 2 ? -1 : L === 0 ? 1 : rng.next() < 0.5 ? -1 : 1;
      const gap = Math.max(base, d.speed * 0.8);
      for (let i = 0; i < 4; i++) {
        if (i) {
          if (lane + dir < 0 || lane + dir > 2) dir = -dir;
          lane = (lane + dir) as LaneIdx;
        }
        rows.push({ slots: wall(lane, null), route: lane, gap: i ? gap : lead, rest: false, set: kind });
      }
      this.lastRouteAction = null;
      this.lastRoute = lane;
    }
    // a landing strip after it
    this.streak = 0;
    this.dodgeRun = [0, 0, 0];
    return rows;
  }
}
