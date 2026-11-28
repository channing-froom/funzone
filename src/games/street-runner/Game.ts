import type * as THREE from "three";
import type { MotionEvent } from "../../platform/motion/events";
import { collects, lanesOverlapped, hits } from "./collision";
import { CFG, KINDS, type Kind } from "./config";
import { difficultyAt, type Difficulty } from "./difficulty";
import { StreetGenerator, actionOf } from "./generator";
import { createRng } from "../../platform/rng";
import { Runner } from "./Runner";
import { World } from "./World";

interface ObstacleItem { kind: Kind; lane: number; d: number; obj: THREE.Object3D; hit: boolean }
interface CoinItem { lane: number; d: number; y: number; obj: THREE.Object3D; taken: boolean }

export interface RunStats {
  distance: number;
  coins: number;
  lives: number;
  score: number;
  stage: Difficulty["stage"];
  speed: number;
  seed: number;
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
   * zero when you run into something, so the run starts slow again after each fall.
   */
  pace = 0;
  private curSpeed = 0;
  dist = 0;
  coinCount = 0;
  lives = CFG.lives;
  seed = 0;
  running = false;
  onHit?: () => void;
  onCoin?: () => void;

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
    this.nextD = 25; // a short clear run-up
    this.fill();
    this.running = true;
  }

  private clear(): void {
    this.obstacles.forEach((o) => this.world.freeObstacle(o.obj));
    this.coins.forEach((c) => this.world.freeCoin(c.obj));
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
    const obj = this.world.takeCoin();
    this.coins.push({ lane, d, y, obj, taken: false });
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
        this.obstacles.push({ kind, lane: l, d, obj, hit: false });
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

    const box = { x: r.x, bottom: r.y, top: r.y + r.height };
    const lanes = lanesOverlapped(r.x);

    if (!r.falling && r.ghost <= 0) {
      for (const o of this.obstacles) {
        if (o.hit || !lanes.includes(o.lane)) continue;
        if (hits(o.kind, this.dist - o.d, box)) {
          o.hit = true;
          this.lives--;
          r.knockDown();
          this.curSpeed = -5; // bounce back off it before going down
          this.pace = 0; // back to the starting speed
          this.world.bump();
          this.onHit?.();
          break;
        }
      }
    }
    if (this.lives <= 0 && !r.falling) this.running = false;

    if (!r.falling) {
      for (const c of this.coins) {
        if (c.taken || !lanes.includes(c.lane)) continue;
        if (collects(c.y, c.d, this.dist, box)) {
          c.taken = true;
          c.obj.visible = false;
          this.coinCount++;
          this.pace += CFG.coinPace;
          this.onCoin?.();
        }
      }
    }

    // recycle what is behind the camera
    const behind = this.dist - 12;
    this.obstacles = this.obstacles.filter((o) => {
      if (o.d - KINDS[o.kind].depth < behind) { this.world.freeObstacle(o.obj); return false; }
      return true;
    });
    this.coins = this.coins.filter((c) => {
      if (c.d < behind) { this.world.freeCoin(c.obj); return false; }
      return true;
    });
  }

  render(dt: number): void {
    for (const o of this.obstacles) this.world.place(o.obj, o.lane - 1, o.d, this.dist);
    for (const c of this.coins) {
      this.world.place(c.obj, c.lane - 1, c.d, this.dist, c.y);
      c.obj.rotation.y = this.time * 3 + c.d;
    }
    this.world.update(dt, this.dist, this.runner, this.time);
    this.world.render();
  }
}
