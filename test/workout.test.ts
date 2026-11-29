import { describe, expect, it } from "vitest";
import { CFG, KINDS, type Kind } from "../src/games/street-runner/config";
import { hits } from "../src/games/street-runner/collision";
import { Runner } from "../src/games/street-runner/Runner";
import { estimateKcal } from "../src/games/street-runner/Game";

const STEP = 1 / 120;

describe("longer jumps and slides", () => {
  it("a jump stays up about a second and clears every jump obstacle at top speed", () => {
    const r = new Runner();
    r.jump();
    let t = 0, peak = 0;
    const heights: number[] = [];
    do {
      r.update(STEP, 14);
      t += STEP;
      peak = Math.max(peak, r.y);
      heights.push(r.y);
    } while (r.y > 0 || t < 0.05);
    expect(t).toBeGreaterThan(0.95);
    expect(peak).toBeGreaterThan(1.8);
    // jump timed so the runner leaves the ground 0.3 s before reaching the obstacle
    const speed = 14;
    for (const kind of Object.keys(KINDS) as Kind[]) {
      if (KINDS[kind].action !== "jump") continue;
      const startZ = -0.3 * speed;
      const hit = heights.some((y, i) => hits(kind, startZ + i * STEP * speed, { x: 0, bottom: y, top: y + CFG.runnerHeight }));
      expect(hit, kind).toBe(false);
    }
  });

  it("a quick slide still holds for the minimum time, and jumping cancels it", () => {
    const r = new Runner();
    r.duck(true);
    r.duck(false);
    for (let t = 0; t < CFG.duckMinS - 0.05; t += STEP) r.update(STEP, 10);
    expect(r.ducking).toBe(true);
    r.jump();
    r.update(STEP, 10);
    expect(r.ducking).toBe(false);
    expect(r.vy).toBeGreaterThan(0);
  });

  it("a slide passes under every duck obstacle", () => {
    for (const kind of Object.keys(KINDS) as Kind[]) {
      if (KINDS[kind].action !== "duck") continue;
      expect(hits(kind, 0, { x: 0, bottom: 0, top: CFG.duckHeight }), kind).toBe(false);
      expect(hits(kind, 0, { x: 0, bottom: 0, top: CFG.runnerHeight }), kind).toBe(true);
    }
  });
});

describe("workout estimate", () => {
  it("grows with active time and movement", () => {
    const idle = estimateKcal({ jumps: 0, slides: 0, sidesteps: 0, activeS: 0 });
    const run = estimateKcal({ jumps: 40, slides: 30, sidesteps: 60, activeS: 180 });
    expect(idle).toBe(0);
    expect(run).toBeGreaterThan(30);
    expect(run).toBeLessThan(60);
  });
});
