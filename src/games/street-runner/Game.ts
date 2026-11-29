import type * as THREE from "three";
import type { MotionEvent } from "../../platform/motion/events";
import { collects, lanesOverlapped, hits } from "./collision";
import { CFG, KINDS, type Action, type Kind, type Power } from "./config";
import { difficultyAt, stageIndex, stageStart, type Difficulty } from "./difficulty";
import { StreetGenerator, actionOf } from "./generator";
import { createRng } from "../../platform/rng";
import { Runner } from "./Runner";
import { World, type CoinView } from "./World";
import { laneX } from "./config";

/**
 * A rough calorie estimate: about 8 METs of running in place for a 70 kg adult
 * (≈ 9.8 kcal a minute), plus a little for each jump, slide and sidestep.
 */
export function estimateKcal(w: { jumps: number; slides: number; sidesteps: number; activeS: number }): number {
  return Math.round((w.activeS / 60) * 9.8 + w.jumps * 0.35 + w.slides * 0.3 + w.sidesteps * 0.1);
}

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

interface TokenItem {
  power: Power;
  lane: number;
  d: number;
  /** Seconds since it was picked up (-1 = waiting on the street). */
  takenT: number;
}

/** Body movement over one run, for the workout summary. */
export interface WorkoutStats {
  jumps: number;
  slides: number;
  sidesteps: number;
  /** Seconds spent running (not counting time knocked down). */
  activeS: number;
  /** A rough estimate for an adult; shown with a "≈". */
  kcal: number;
}

export interface RunStats {
  distance: number;
  coins: number;
  lives: number;
  score: number;
  stage: Difficulty["stage"];
  speed: number;
  seed: number;
  smashed: number;
  workout: WorkoutStats;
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
  private token: TokenItem | null = null;
  private nextPowerD = CFG.powerFirstM;
  /** The power-up running now, its seconds left and its full length (for the HUD ring). */
  power: Power | null = null;
  powerLeft = 0;
  powerTotal = 0;
  /** Rows the boost turns into coin lines are those reached before this distance. */
  private boostToD = -1;
  /** Score on top of distance + coins: boost doubles both, smashes add a bonus each. */
  private bonus = 0;
  smashed = 0;
  private wasDucking = false;
  readonly workout = { jumps: 0, slides: 0, sidesteps: 0, activeS: 0 };

  onHit?: (kind: Kind) => void;
  onCoin?: (e: CoinEvent) => void;
  onLifeUp?: () => void;
  onJump?: () => void;
  onLand?: () => void;
  onStep?: () => void;
  onLaneChange?: () => void;
  onStage?: (stage: Difficulty["stage"], index: number) => void;
  onHint?: (action: Action) => void;
  onPower?: (power: Power) => void;
  onPowerEnd?: (power: Power) => void;
  onSmash?: (kind: Kind) => void;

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
    this.token = null;
    this.nextPowerD = CFG.powerFirstM;
    this.power = null;
    this.powerLeft = this.powerTotal = 0;
    this.boostToD = -1;
    this.bonus = 0;
    this.smashed = 0;
    this.wasDucking = false;
    Object.assign(this.workout, { jumps: 0, slides: 0, sidesteps: 0, activeS: 0 });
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
      score: Math.floor(this.dist + this.bonus) + this.coinCount * CFG.coinValue,
      stage: d.stage,
      speed: this.speed,
      seed: this.seed,
      smashed: this.smashed,
      workout: { ...this.workout, kcal: estimateKcal(this.workout) },
    };
  }

  /** The boost speed multiplier right now: full for most of it, easing back over the last 2 s. */
  private get boostMul(): number {
    if (this.power !== "boost") return 1;
    const k = Math.min(1, this.powerLeft / 2);
    return 1 + (CFG.boostMul - 1) * k;
  }

  private startPower(p: Power): void {
    if (this.power) {
      // a second token while powered up stretches the one you have
      const add = this.power === "boost" ? CFG.boostS : CFG.smashS;
      this.powerLeft += add;
      this.powerTotal = this.powerLeft;
    } else {
      this.power = p;
      this.powerLeft = this.powerTotal = p === "boost" ? CFG.boostS : CFG.smashS;
    }
    if (this.power === "boost") this.boostToD = this.dist + this.difficulty.speed * CFG.boostMul * (this.powerLeft - 1);
    this.world.powerFx(this.runner.x, this.power);
    this.onPower?.(this.power);
  }

  private endPower(): void {
    const p = this.power!;
    this.power = null;
    this.powerLeft = this.powerTotal = 0;
    this.boostToD = -1;
    // a moment of cover to get your bearings after the rush
    if (p === "boost") this.runner.ghost = Math.max(this.runner.ghost, 1);
    this.onPowerEnd?.(p);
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
      // boosting: the street ahead turns into a coin river along the route
      if (this.boostToD > 0 && d < this.boostToD) {
        for (const k of [0.25, 0.5, 0.75, 1]) this.addCoin(route, prevD + row.gap * k, CFG.coinGroundY);
        continue;
      }
      // power-up tokens sit on the open route lane, never in the tutorial
      if (!this.token && d >= this.nextPowerD && !this.gen.inTutorial && !row.slots[route]) {
        const power: Power = this.coinRng() < 0.5 ? "boost" : "smash";
        this.token = { power, lane: route, d, takenT: -1 };
        this.nextPowerD = d + CFG.powerEveryM;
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
    const target = r.falling ? 0 : this.difficulty.speed * this.boostMul;
    const rate = r.falling ? 9 : 2.5;
    this.curSpeed += (target - this.curSpeed) * Math.min(dt * rate, 1);
    const speed = this.curSpeed;
    this.dist += speed * dt;
    if (this.power === "boost") this.bonus += speed * dt; // distance counts double
    r.update(dt, speed);
    if (!r.falling) this.workout.activeS += dt;
    if (r.ducking && !this.wasDucking) this.workout.slides++;
    this.wasDucking = r.ducking;
    if (this.power) {
      this.powerLeft -= dt;
      if (this.powerLeft <= 0) this.endPower();
    }
    this.fill();

    // body events for sound and effects
    if (r.tookOff) { r.tookOff = false; this.workout.jumps++; this.onJump?.(); }
    if (r.landed) { r.landed = false; this.world.landFx(r.x); this.onLand?.(); }
    if (r.stepped) { r.stepped = false; this.onStep?.(); }
    if (r.lane !== this.lastLane) { this.lastLane = r.lane; if (!r.falling) { this.workout.sidesteps++; this.onLaneChange?.(); } }

    const stage = stageIndex(this.pace);
    if (stage !== this.stage) {
      if (stage > this.stage) this.onStage?.(this.difficulty.stage, stage);
      this.stage = stage;
    }

    const box = { x: r.x, bottom: r.y, top: r.y + r.height };
    const lanes = lanesOverlapped(r.x);

    if (!r.falling && (r.ghost <= 0 || this.power)) {
      for (const o of this.obstacles) {
        if (o.hit || !lanes.includes(o.lane)) continue;
        if (this.power && hits(o.kind, this.dist - o.d, box)) {
          // powered up: anything in your lane goes flying, and you keep running
          o.hit = true;
          o.knockT = 0;
          o.dir = r.x < laneX(o.lane - 1) ? 1 : -1;
          if (o.lane === 1 && Math.abs(r.x - laneX(0)) < 0.3) o.dir = this.smashed % 2 ? 1 : -1;
          this.smashed++;
          this.bonus += CFG.smashBonus;
          this.world.smashFx(laneX(o.lane - 1), KINDS[o.kind].action);
          this.onSmash?.(o.kind);
          continue;
        }
        if (r.ghost > 0) continue;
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
          if (this.power === "boost") this.bonus += CFG.coinValue; // coins count double too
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

    const tk = this.token;
    if (tk) {
      if (tk.takenT >= 0) tk.takenT += dt;
      else if (!r.falling && lanes.includes(tk.lane) && Math.abs(this.dist - tk.d) < 0.8) {
        tk.takenT = 0;
        this.startPower(tk.power);
      }
      if (tk.takenT > 0.4 || tk.d < this.dist - 12) this.token = null;
    }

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
    const tk = this.token;
    this.world.drawToken(tk ? tk.power : null, tk ? tk.lane - 1 : 0, tk ? tk.d : 0, this.dist, this.time, tk ? tk.takenT : -1);
    this.world.power = this.power;
    this.world.powerLeft = this.powerTotal > 0 ? this.powerLeft / this.powerTotal : 0;
    this.world.update(dt, this.dist, this.runner, this.time, this.curSpeed, this.stage);
    this.world.render();
  }
}
