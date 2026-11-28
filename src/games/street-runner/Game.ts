import type * as THREE from "three";
import type { MotionEvent } from "../../platform/motion/events";
import { collects, lanesOverlapped, hits } from "./collision";
import { CFG, KINDS, type Action, type Kind } from "./config";
import { difficultyAt, stageIndex, stageStart, type Difficulty } from "./difficulty";
import { StreetGenerator, actionOf } from "./generator";
import { createRng } from "../../platform/rng";
import { Runner } from "./Runner";
import { World, type CoinView } from "./World";

interface ObstacleItem {
  kind: Kind;
  lane: number;
  d: number;
  obj: THREE.Object3D;
  hit: boolean;
  /** Seconds since it was knocked aside (-1 = standing). */
  knockT: number;
  /** Which way it tumbles: -1 toward the shops, +1 toward the park. */
  dir: number;
}
interface CoinItem extends CoinView {
  lane: number;
  d: number;
  y: number;
}

export interface RunStats {
  distance: number;
  coins: number;
  lives: number;
  score: number;
  stage: Difficulty["stage"];
  speed: number;
  seed: number;
}

export interface CoinEvent {
  combo: number;
  /** Where the coin was on screen, in CSS pixels (null if off screen). */
  screen: { x: number; y: number } | null;
}

/** Street Runner gameplay: owns the run, the track items and the rules. */
export class StreetRunnerGame {
  readonly world: World;
  readonly runner = new Runner();
  private gen!: StreetGenerator;
  private obstacles: ObstacleItem[] = [];
  private coins: CoinItem[] = [];
  private nextD = 0;
  /** Wall-clock run time (animations). */
  time = 0;
  /**
   * Seconds into the speed ramp. Grows with time and with every coin, and drops back to
   * the start of the current stage when you run into something.
   */
  pace = 0;
  private curSpeed = 0;
  dist = 0;
  coinCount = 0;
  lives = CFG.lives;
  seed = 0;
  running = false;
  /** The obstacle that took the last life, for the game-over tip. */
  lastHit: Kind | null = null;
  private combo = 0;
  private lastCoinT = -10;
  private stage = 0;
  private hinted = new Set<Action>();
  private lastLane = 0;

  onHit?: (kind: Kind) => void;
  onCoin?: (e: CoinEvent) => void;
  onLifeUp?: () => void;
  onJump?: () => void;
  onLand?: () => void;
  onStep?: () => void;
  onLaneChange?: () => void;
  onStage?: (stage: Difficulty["stage"], index: number) => void;
  onHint?: (action: Action) => void;

  constructor(renderer: THREE.WebGLRenderer) {
    this.world = new World(renderer);
  }

  start(seed: number): void {
    this.clear();
    this.seed = seed;
    this.gen = new StreetGenerator(seed);
    const rng = createRng(seed ^ 0x5eed);
    this.coinRng = () => rng.next();
    this.runner.reset();
    this.time = 0;
    this.pace = 0;
    this.curSpeed = difficultyAt(0).speed;
    this.dist = 0;
    this.coinCount = 0;
    this.lives = CFG.lives;
    this.lastHit = null;
    this.combo = 0;
    this.lastCoinT = -10;
    this.stage = 0;
    this.hinted.clear();
    this.lastLane = 0;
    this.nextD = 25; // a short clear run-up
    this.fill();
    this.running = true;
  }

  private clear(): void {
    this.obstacles.forEach((o) => this.world.freeObstacle(o.obj));
    this.obstacles = [];
    this.coins = [];
  }

  onMotion(e: MotionEvent): void {
    switch (e.type) {
      case "jump": this.runner.jump(); break;
      case "duckStart": this.runner.duck(true); break;
      case "duckEnd": this.runner.duck(false); break;
      case "lane": this.runner.setLane(e.lane); break;
    }
  }

  get difficulty(): Difficulty {
    return difficultyAt(this.pace);
  }

  get speed(): number {
    return this.curSpeed;
  }

  get stageIndex(): number {
    return this.stage;
  }

  get isOver(): boolean {
    return this.lives <= 0 && !this.runner.falling;
  }

  stats(): RunStats {
    const d = this.difficulty;
    return {
      distance: Math.floor(this.dist),
      coins: this.coinCount,
      lives: this.lives,
      score: Math.floor(this.dist) + this.coinCount * CFG.coinValue,
      stage: d.stage,
      speed: this.speed,
      seed: this.seed,
    };
  }

  private addCoin(lane: number, d: number, y: number): void {
    this.coins.push({ lane, d, y, taken: false, takenT: -1 });
  }

  /** Generate rows until the street reaches lookAheadS seconds ahead. */
  private fill(): void {
    const speed = Math.max(this.difficulty.speed, 1);
    while (this.nextD < this.dist + speed * CFG.lookAheadS + 20) {
      const eta = this.pace + (this.nextD - this.dist) / speed;
      const row = this.gen.next(eta);
      const prevD = this.nextD;
      const d = prevD + row.gap;
      this.nextD = d;
      const route = row.route;
      if (row.rest) {
        // a short, spaced-out trail through the breather
        for (const k of [0.3, 0.55, 0.8]) this.addCoin(route, prevD + row.gap * k, CFG.coinGroundY);
        continue;
      }
      row.slots.forEach((kind, l) => {
        if (!kind) return;
        const obj = this.world.takeObstacle(kind);
        this.obstacles.push({ kind, lane: l, d, obj, hit: false, knockT: -1, dir: l === 0 ? -1 : 1 });
      });
      // R8 · coins hint at the route, and are placed so the right move is what earns them
      this.coinsForRow(row.slots, route, prevD, d);
    }
  }

  /** Coins for one row: arcs over jumps, a coin under ducks, the odd ground coin. */
  private coinsForRow(slots: (Kind | null)[], route: number, prevD: number, d: number): void {
    const rng = this.coinRng;
    slots.forEach((kind, l) => {
      const act = actionOf(kind);
      if (act === "jump" && (l === route || rng() < 0.4)) {
        // above head height: only a jump collects these
        this.addCoin(l, d - 1.8, CFG.coinJumpY - 0.3);
        this.addCoin(l, d, CFG.coinJumpY);
        this.addCoin(l, d + 1.8, CFG.coinJumpY - 0.3);
      } else if (act === "duck" && l === route) {
        this.addCoin(l, d, CFG.coinDuckY);
      }
    });
    if (!slots[route] && rng() < 0.5) this.addCoin(route, d, CFG.coinGroundY);
    if (d - prevD > 9 && rng() < 0.6) this.addCoin(route, (prevD + d) / 2, CFG.coinGroundY);
  }

  /** Coin decoration randomness; seeded from the run so the same seed gives the same street. */
  private coinRng = (): number => 0;

  update(dt: number): void {
    if (!this.running) return;
    this.time += dt;
    const r = this.runner;
    if (!r.falling) this.pace += dt;
    // ease toward the target speed: a sharp stop when you go down, a quick pick-up after
    const target = r.falling ? 0 : this.difficulty.speed;
    const rate = r.falling ? 9 : 2.5;
    this.curSpeed += (target - this.curSpeed) * Math.min(dt * rate, 1);
    const speed = this.curSpeed;
    this.dist += speed * dt;
    r.update(dt, speed);
    this.fill();

    // body events for sound and effects
    if (r.tookOff) { r.tookOff = false; this.onJump?.(); }
    if (r.landed) { r.landed = false; this.world.landFx(r.x); this.onLand?.(); }
    if (r.stepped) { r.stepped = false; this.onStep?.(); }
    if (r.lane !== this.lastLane) { this.lastLane = r.lane; if (!r.falling) this.onLaneChange?.(); }

    const stage = stageIndex(this.pace);
    if (stage !== this.stage) {
      if (stage > this.stage) this.onStage?.(this.difficulty.stage, stage);
      this.stage = stage;
    }

    const box = { x: r.x, bottom: r.y, top: r.y + r.height };
    const lanes = lanesOverlapped(r.x);

    if (!r.falling && r.ghost <= 0) {
      for (const o of this.obstacles) {
        if (o.hit || !lanes.includes(o.lane)) continue;
        if (hits(o.kind, this.dist - o.d, box)) {
          o.hit = true;
          o.knockT = 0;
          this.lives--;
          this.lastHit = o.kind;
          r.knockDown();
          this.curSpeed = -5; // bounce back off it before going down
          this.pace = stageStart(this.pace); // back to the start of this stage
          this.combo = 0;
          this.world.hitFx(r.x, KINDS[o.kind].action);
          this.onHit?.(o.kind);
          break;
        }
      }
    }
    if (this.lives <= 0 && !r.falling) this.running = false;

    // first sight of each colour: tell the player what to do
    for (const o of this.obstacles) {
      const act = KINDS[o.kind].action;
      const ahead = o.d - this.dist;
      if (!o.hit && !this.hinted.has(act) && ahead < CFG.hintAtM && ahead > 3) {
        this.hinted.add(act);
        this.onHint?.(act);
      }
    }

    for (const o of this.obstacles) if (o.knockT >= 0) o.knockT += dt;

    if (!r.falling) {
      for (const c of this.coins) {
        if (c.taken || !lanes.includes(c.lane)) continue;
        if (collects(c.y, c.d, this.dist, box)) {
          c.taken = true;
          c.takenT = 0;
          this.coinCount++;
          this.pace += CFG.coinPace;
          this.combo = this.time - this.lastCoinT < CFG.comboS ? this.combo + 1 : 1;
          this.lastCoinT = this.time;
          this.world.coinFx(c.lane - 1, c.d - this.dist, c.y);
          this.onCoin?.({ combo: this.combo, screen: this.world.toScreen(c.lane - 1, c.d - this.dist, c.y) });
          if (this.coinCount % CFG.coinsPerLife === 0 && this.lives < CFG.lives) {
            this.lives++;
            this.onLifeUp?.();
          }
        }
      }
    }
    for (const c of this.coins) if (c.takenT >= 0) c.takenT += dt;

    // recycle what is behind the camera
    const behind = this.dist - 12;
    this.obstacles = this.obstacles.filter((o) => {
      const gone = o.d - KINDS[o.kind].depth < behind || o.knockT > 1.2;
      if (gone) this.world.freeObstacle(o.obj);
      return !gone;
    });
    this.coins = this.coins.filter((c) => c.d >= behind && c.takenT < 0.4);
  }

  render(dt: number): void {
    for (const o of this.obstacles) {
      this.world.place(o.obj, o.lane - 1, o.d, this.dist);
      if (o.knockT >= 0) this.world.knock(o.obj, o.knockT, o.dir);
    }
    this.world.drawCoins(this.coins, this.dist, this.time);
    this.world.update(dt, this.dist, this.runner, this.time, this.curSpeed, this.stage);
    this.world.render();
  }
}
