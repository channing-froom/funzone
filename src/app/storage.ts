const KEY = "funzone.streetRunner.best";
const LEN_KEY = "funzone.streetRunner.length";

/** Best score per mode: endless (0) or a timed workout length in minutes. */
const keyFor = (minutes: number) => (minutes ? `${KEY}.${minutes}min` : KEY);

export function loadBest(minutes = 0): number {
  try {
    return Number(localStorage.getItem(keyFor(minutes))) || 0;
  } catch {
    return 0;
  }
}

export function saveBest(score: number, minutes = 0): void {
  try {
    localStorage.setItem(keyFor(minutes), String(score));
  } catch {
    /* storage unavailable: ignore */
  }
}

/** The last run length picked on the start screen (minutes, 0 = endless). */
export function loadLength(): number {
  try {
    return Number(localStorage.getItem(LEN_KEY)) || 0;
  } catch {
    return 0;
  }
}

export function saveLength(minutes: number): void {
  try {
    localStorage.setItem(LEN_KEY, String(minutes));
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------- workout history */

const HIST_KEY = "funzone.streetRunner.history";

export interface Session {
  /** Local date, YYYY-MM-DD. */
  day: string;
  activeS: number;
  kcal: number;
  score: number;
  minutes: number;
}

const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function loadHistory(): Session[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIST_KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Keep the last 120 sessions. Runs under 20 s of activity don't count. */
export function addSession(s: Omit<Session, "day">, now = new Date()): Session[] {
  const list = loadHistory();
  if (s.activeS >= 20) list.push({ ...s, day: dayOf(now) });
  const kept = list.slice(-120);
  try { localStorage.setItem(HIST_KEY, JSON.stringify(kept)); } catch { /* ignore */ }
  return kept;
}

export interface WeekSummary {
  sessions: number;
  activeS: number;
  kcal: number;
  /** Days in a row, up to today (or yesterday), with at least one session. */
  streak: number;
}

export function summarise(list: Session[], now = new Date()): WeekSummary {
  const days = new Set(list.map((s) => s.day));
  const weekAgo = new Date(now);
  weekAgo.setDate(now.getDate() - 6);
  const from = dayOf(weekAgo);
  const week = list.filter((s) => s.day >= from);
  let streak = 0;
  const d = new Date(now);
  if (!days.has(dayOf(d))) d.setDate(d.getDate() - 1); // today not done yet: count up to yesterday
  while (days.has(dayOf(d))) { streak++; d.setDate(d.getDate() - 1); }
  return {
    sessions: week.length,
    activeS: week.reduce((a, s) => a + s.activeS, 0),
    kcal: week.reduce((a, s) => a + s.kcal, 0),
    streak,
  };
}
