export type Lane = -1 | 0 | 1;

export type MotionEvent =
  | { type: "jump"; t: number }
  | { type: "duckStart"; t: number }
  | { type: "duckEnd"; t: number }
  | { type: "lane"; lane: Lane; t: number }
  | { type: "handsUpHold"; t: number }
  /** Running in place: steps per minute over the last few seconds (camera only). */
  | { type: "cadence"; spm: number; t: number }
  /** A hand raised above the head (one is enough), and lowered again. */
  | { type: "reachStart"; t: number }
  | { type: "reachEnd"; t: number }
  /** A quick punch toward the screen. */
  | { type: "punch"; t: number }
  | { type: "tracking"; ok: boolean; reason?: "lost" | "feetHidden"; t: number };

type Listener = (e: MotionEvent) => void;

/** Tiny typed event emitter shared by camera and keyboard input. */
export class MotionBus {
  private listeners = new Set<Listener>();
  readonly log: MotionEvent[] = [];

  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(e: MotionEvent): void {
    this.log.push(e);
    if (this.log.length > 12) this.log.shift();
    this.listeners.forEach((fn) => fn(e));
  }
}
