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
