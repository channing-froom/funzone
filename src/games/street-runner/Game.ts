import type * as THREE from "three";
import type { MotionEvent } from "../../platform/motion/events";
import { lanesOverlapped, hits } from "./collision";
import { CFG, KINDS, type Kind } from "./config";
import { difficultyAt, type Difficulty } from "./difficulty";
import { StreetGenerator, actionOf } from "./generator";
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
  time = 0;
  dist = 0;
  coinCount = 0;
  lives = CFG.lives;
  private slowmo = 0;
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
    this.runner.reset();
    this.time = 0;
    this.dist = 0;
    this.coinCount = 0;
    this.lives = CFG.lives;
    this.slowmo = 0;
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
    return difficultyAt(this.time);
  }

  get speed(): number {
    return this.difficulty.speed * (this.slowmo > 0 ? 0.6 : 1);
  }

  get isOver(): boolean {
    return this.lives <= 0;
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
    const speed = this.difficulty.speed;
    while (this.nextD < this.dist + speed * CFG.lookAheadS + 20) {
      const eta = this.time + (this.nextD - this.dist) / speed;
      const row = this.gen.next(eta);
      const prevD = this.nextD;
      const d = prevD + row.gap;
      this.nextD = d;
      const lane = row.route;
      if (row.rest) {
        // coin arc through the breather
        for (let k = 1; k <= 5; k++) this.addCoin(lane, prevD + (row.gap * k) / 6, 0.8 + Math.sin((k / 6) * Math.PI) * 1.2);
      } else {
        row.slots.forEach((kind, l) => {
          if (!kind) return;
          const obj = this.world.takeObstacle(kind);
          this.obstacles.push({ kind, lane: l, d, obj, hit: false });
        });
        // R8 · coins hint a valid line: in the new route lane once the gap is under way
        for (const k of [0.45, 0.65, 0.85]) this.addCoin(lane, prevD + row.gap * k, 0.9);
        const act = actionOf(row.slots[lane]);
        if (act === "jump") this.addCoin(lane, d, 1.7);
        else if (act === "duck") this.addCoin(lane, d, 0.5);
        else this.addCoin(lane, d, 0.9);
      }
    }
  }

  update(dt: number): void {
    if (!this.running) return;
    this.time += dt;
    if (this.slowmo > 0) this.slowmo -= dt;
    const speed = this.speed;
    this.dist += speed * dt;
    this.runner.update(dt, speed);
    this.fill();

    const r = this.runner;
    const box = { x: r.x, bottom: r.y, top: r.y + r.height };
    const lanes = lanesOverlapped(r.x);

    for (const o of this.obstacles) {
      const z = this.dist - o.d;
      if (o.hit || r.ghost > 0 || !lanes.includes(o.lane)) continue;
      if (hits(o.kind, z, box)) {
        o.hit = true;
        this.lives--;
        r.ghost = CFG.ghostS;
        this.slowmo = 0.5;
        this.world.bump();
        this.onHit?.();
        if (this.lives <= 0) this.running = false;
        break;
      }
    }

    for (const c of this.coins) {
      if (c.taken) continue;
      const z = this.dist - c.d;
      if (Math.abs(z) < 0.6 && lanes.includes(c.lane) && c.y > box.bottom - 0.3 && c.y < box.top + 0.3) {
        c.taken = true;
        c.obj.visible = false;
        this.coinCount++;
        this.onCoin?.();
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
