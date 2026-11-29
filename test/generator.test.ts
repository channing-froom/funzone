import { describe, expect, it } from "vitest";
import { CFG } from "../src/games/street-runner/config";
import { difficultyAt } from "../src/games/street-runner/difficulty";
import { StreetGenerator, actionOf, type Row } from "../src/games/street-runner/generator";

/** Simulate a 4-minute run's worth of rows using the same eta estimate the game uses. */
function run(seed: number, seconds = 240): { rows: Row[]; times: number[] } {
  const gen = new StreetGenerator(seed);
  const rows: Row[] = [];
  const times: number[] = [];
  let t = 0;
  while (t < seconds) {
    const r = gen.next(t);
    t += r.gap / difficultyAt(t).speed;
    rows.push(r);
    times.push(t);
  }
  return { rows, times };
}

describe("StreetGenerator", () => {
  it("is deterministic for a seed (R1)", () => {
    expect(JSON.stringify(run(42).rows)).toBe(JSON.stringify(run(42).rows));
    expect(JSON.stringify(run(42).rows)).not.toBe(JSON.stringify(run(43).rows));
  });

  it("keeps every fairness invariant across 1,000 seeds", () => {
    const fails: string[] = [];
    const check = (ok: boolean, msg: string) => { if (!ok && fails.length < 10) fails.push(msg); };
    for (let seed = 1; seed <= 1000; seed++) {
      const { rows } = run(seed);
      let prevRoute = 1;
      let streakAct: string | null = null;
      let streak = 0;
      let t = 0;
      rows.forEach((row, i) => {
        const d = difficultyAt(t);
        const where = `seed ${seed} row ${i}`;
        check(!row.slots.every((s) => actionOf(s) === "dodge"), `${where}: all lanes blocked (R2)`);
        check(Math.abs(row.route - prevRoute) <= 1, `${where}: route jumps two lanes (R3)`);
        check(actionOf(row.slots[row.route]) !== "dodge", `${where}: route is blocked (R3)`);
        check(row.gap + 1e-9 >= Math.max(CFG.rowLen, d.speed * d.reaction), `${where}: gap too short (R4)`);
        const act = actionOf(row.slots[row.route]);
        if (row.set) { streakAct = null; streak = 0; } // set pieces repeat an action on purpose
        else if (act && act === streakAct) streak++;
        else { streakAct = act; streak = act ? 1 : 0; }
        check(streak <= CFG.maxStreak, `${where}: streak of ${streak} (R5)`);
        if (d.singleLane) check(row.slots.filter(Boolean).length <= 1, `${where}: warm-up row has 2+ obstacles`);
        prevRoute = row.route;
        t += row.gap / d.speed;
      });
    }
    expect(fails).toEqual([]);
  }, 60_000);

  it("inserts rest rows (R6) and gives each lane its own personality", () => {
    const { rows } = run(7, 600);
    expect(rows.some((r) => r.rest)).toBe(true);
    const counts = [0, 1, 2].map(() => ({ jump: 0, duck: 0, dodge: 0 }));
    for (const r of rows) r.slots.forEach((s, l) => { const a = actionOf(s); if (a) counts[l][a]++; });
    expect(counts[0].duck).toBeGreaterThan(counts[0].dodge);
    expect(counts[1].dodge).toBeGreaterThan(counts[1].duck);
    expect(counts[2].jump).toBeGreaterThan(counts[2].dodge);
  });

  it("opens with one jump, one duck and one dodge, straight ahead", () => {
    const gen = new StreetGenerator(5);
    const acts = [0, 1, 2].map(() => {
      const r = gen.next(0);
      return actionOf(r.slots[1]);
    });
    expect(acts).toEqual(["jump", "duck", "dodge"]);
    expect(gen.inTutorial).toBe(false);
  });

  it("never puts three dodge obstacles in a row in one lane during warm-up", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const gen = new StreetGenerator(seed);
      const run = [0, 0, 0];
      let t = 0;
      while (t < 30) {
        const r = gen.next(t);
        r.slots.forEach((k, l) => (run[l] = actionOf(k) === "dodge" ? run[l] + 1 : 0));
        expect(Math.max(...run)).toBeLessThanOrEqual(2);
        t += r.gap / difficultyAt(t).speed;
      }
    }
  });
});
