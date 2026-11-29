import { describe, expect, it } from "vitest";
import { summarise, type Session } from "../src/app/storage";
import { pickMissions, missionMultiplier } from "../src/games/street-runner/missions";

const s = (day: string): Session => ({ day, activeS: 120, kcal: 20, score: 500, minutes: 3 });

describe("workout history", () => {
  it("sums the last 7 days and counts the streak up to today", () => {
    const now = new Date(2026, 10, 29, 12);
    const sum = summarise([s("2026-11-20"), s("2026-11-27"), s("2026-11-28"), s("2026-11-29"), s("2026-11-29")], now);
    expect(sum.sessions).toBe(4);
    expect(sum.kcal).toBe(80);
    expect(sum.streak).toBe(3);
  });

  it("keeps yesterday's streak alive before today's session", () => {
    const sum = summarise([s("2026-11-27"), s("2026-11-28")], new Date(2026, 10, 29, 8));
    expect(sum.streak).toBe(2);
  });
});

describe("missions", () => {
  it("picks three different missions, the same for the same seed", () => {
    const a = pickMissions(42), b = pickMissions(42);
    expect(a).toEqual(b);
    expect(new Set(a.map((m) => m.key)).size).toBe(3);
    expect(missionMultiplier(3)).toBe(2.5);
  });
});
