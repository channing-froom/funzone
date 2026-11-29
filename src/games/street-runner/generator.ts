import { createRng, type Rng } from "../../platform/rng";
import { CFG, KINDS, POOLS, type Action, type Kind } from "./config";
import { difficultyAt } from "./difficulty";

export type LaneIdx = 0 | 1 | 2;

export interface Row {
  slots: [Kind | null, Kind | null, Kind | null];
  /** The lane of one guaranteed-valid route through this row (R3/R8). */
  route: LaneIdx;
  /** Metres from the previous row to this one. */
  gap: number;
  rest: boolean;
}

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
  /** Stats for debugging and tests. */
  readonly fixes = { allBlocked: 0, unreachable: 0, streak: 0, rest: 0, carRun: 0 };

  constructor(readonly seed: number, tutorial = true) {
    this.rng = createRng(seed);
    this.restAt = this.rng.range(8, 12);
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
    const d = difficultyAt(t);
    const rng = this.rng;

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

    // R6 · breather rows
    if (this.sinceRest >= this.restAt) {
      this.sinceRest = 0;
      this.restAt = rng.range(8, 12);
      this.fixes.rest++;
      this.lastRouteAction = null;
      this.streak = 0;
      return { slots: [null, null, null], route: this.lastRoute, gap: d.speed * d.reaction + CFG.rowLen * 2, rest: true };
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
}
