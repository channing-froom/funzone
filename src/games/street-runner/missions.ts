import { createRng } from "../../platform/rng";

/** What a mission counts; the game keeps these numbers up to date. */
export interface MissionCounters {
  jumps: number;
  slides: number;
  sidesteps: number;
  rings: number;
  perfects: number;
  coins: number;
  smashed: number;
  /** Metres since the last hit. */
  clean: number;
}

export interface Mission {
  key: keyof MissionCounters;
  target: number;
  text: string;
  done: boolean;
}

const LIST: { key: keyof MissionCounters; target: number; text: (n: number) => string }[] = [
  { key: "jumps", target: 15, text: (n) => `Jump ${n} times` },
  { key: "slides", target: 10, text: (n) => `Slide ${n} times` },
  { key: "sidesteps", target: 25, text: (n) => `Sidestep ${n} times` },
  { key: "rings", target: 5, text: (n) => `Grab ${n} rings` },
  { key: "perfects", target: 8, text: (n) => `${n} perfect moves` },
  { key: "coins", target: 60, text: (n) => `Collect ${n} coins` },
  { key: "smashed", target: 4, text: (n) => `Smash ${n} obstacles` },
  { key: "clean", target: 400, text: (n) => `Run ${n} m without a hit` },
];

/** Three different missions for a run, picked from the seed (same street, same missions). */
export function pickMissions(seed: number, scale = 1): Mission[] {
  const rng = createRng(seed ^ 0x3155);
  const pool = LIST.slice();
  const out: Mission[] = [];
  while (out.length < 3) {
    const m = pool.splice(rng.int(pool.length), 1)[0];
    const target = Math.max(1, Math.round((m.target * scale) / (m.target >= 25 ? 5 : 1)) * (m.target >= 25 ? 5 : 1));
    out.push({ key: m.key, target, text: m.text(target), done: false });
  }
  return out;
}

/** Score multiplier for missions done: ×1, ×1.5, ×2, ×2.5. */
export const missionMultiplier = (done: number) => 1 + done * 0.5;
