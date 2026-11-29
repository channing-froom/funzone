import { describe, expect, it } from "vitest";
import { phaseAt, workoutDifficulty } from "../src/games/street-runner/workout";
import { StreetGenerator } from "../src/games/street-runner/generator";

describe("timed workout plan", () => {
  it.each([180, 300, 600])("%i s: warm-up, alternating intervals, cool-down, then done", (len) => {
    const kinds: string[] = [];
    for (let t = 0; t < len + 1; t += 1) {
      const k = phaseAt(len, t).kind;
      if (kinds[kinds.length - 1] !== k) kinds.push(k);
    }
    expect(kinds[0]).toBe("warm");
    expect(kinds.slice(-2)).toEqual(["cool", "done"]);
    const mid = kinds.slice(1, -2);
    mid.forEach((k, i) => expect(k).toBe(i % 2 ? "easy" : "hard"));
    expect(mid.length).toBeGreaterThanOrEqual(2);
  });

  it("recovery intervals are slower than hard ones and hand out only coin rows", () => {
    const len = 300;
    let t = 0;
    while (phaseAt(len, t).kind !== "hard") t++;
    const hard = workoutDifficulty(len, t);
    while (phaseAt(len, t).kind !== "easy") t++;
    const easy = workoutDifficulty(len, t);
    expect(easy.speed).toBeLessThan(hard.speed);
    expect(easy.recover).toBe(true);
    const gen = new StreetGenerator(3, false, () => easy);
    for (let i = 0; i < 5; i++) expect(gen.next(0).rest).toBe(true);
  });

  it("the street includes set pieces once the warm-up is over", () => {
    const gen = new StreetGenerator(11);
    const sets = new Set<string>();
    let t = 0;
    for (let i = 0; i < 400; i++) {
      const r = gen.next(t);
      if (r.set) sets.add(r.set);
      t += 0.8;
    }
    expect([...sets].sort()).toEqual(["jumps", "tunnel", "zigzag"]);
  });
});
