import type * as THREE from "three";
import type { MotionEvent } from "../../platform/motion/events";
import { collects, lanesOverlapped, hits } from "./collision";
import { CFG, KINDS, type Action, type Kind, type Power } from "./config";
import { difficultyAt, stageIndex, stageStart, type Difficulty } from "./difficulty";
import { StreetGenerator, actionOf } from "./generator";
import { phaseAt, workoutDifficulty, type Phase } from "./workout";
import { missionMultiplier, pickMissions, type Mission, type MissionCounters } from "./missions";

/** A picked-up token waiting to be charged by exercise before it fires. */
export interface Charge {
  power: Power;
  unit: "s" | "jumps" | "squats";
  need: number;
  have: number;
}
import { createRng } from "../../platform/rng";
import { Runner } from "./Runner";
import { World, type CoinView } from "./World";
import { laneX } from "./config";

/**
 * A rough calorie estimate: about 8 METs of running in place for a 70 kg adult
 * (≈ 9.8 kcal a minute), plus a little for each jump, slide and sidestep.
 */
export function estimateKcal(w: { jumps: number; slides: number; sidesteps: number; activeS: number; reaches?: number; punches?: number }): number {
  return Math.round((w.activeS / 60) * 9.8 + w.jumps * 0.35 + w.slides * 0.3 + w.sidesteps * 0.1 + (w.reaches ?? 0) * 0.1 + (w.punches ?? 0) * 0.1);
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
  /** Already judged for a perfect move as the runner went past. */
  judged: boolean;
}

/** Peak height of a full jump (m). */
const JUMP_PEAK = (CFG.jumpVel * CFG.jumpVel) / (2 * CFG.gravity);
interface CoinItem extends CoinView {
  lane: number;
  d: number;
  y: number;
}

interface RingItem {
  lane: number;
  d: number;
  /** Seconds since it was grabbed (-1 = waiting). */
  takenT: number;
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
  reaches: number;
  punches: number;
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
  perfects: number;
  missions: Mission[];
  multiplier: number;
  /** Timed workout length in seconds (0 = endless). */
  lengthS: number;
  /** Seconds of the run so far. */
  timeS: number;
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
  readonly workout = { jumps: 0, slides: 0, sidesteps: 0, activeS: 0, reaches: 0, punches: 0 };
  private rings: RingItem[] = [];
  /** Running in place: latest steps a minute, when it arrived, and the smoothed speed multiplier. */
  spm = 0;
  private cadenceAt = -10;
  effort = 1;
  private slideCounted = false;
  /** Timed workout length (s); 0 = endless run with lives. */
  lengthS = 0;
  private phaseKey = "";
  /** Perfect moves in a row, all perfect moves, and seconds of double coins left. */
  perfectRun = 0;
  perfects = 0;
  doubleT = 0;
  private tokenSeen = false;
  charge: Charge | null = null;
  missions: Mission[] = [];
  private ringsTaken = 0;
  private cleanFrom = 0;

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
  onPhase?: (phase: Phase) => void;
  onPerfect?: (run: number) => void;
  onDoubleCoins?: () => void;
  onTokenSeen?: (power: Power) => void;
  onRing?: (e: CoinEvent) => void;
  onCharge?: (c: Charge) => void;
  onMission?: (m: Mission, done: number) => void;
  onPunch?: () => void;
  /** A hit that cost no life (warm-up grace or workout mode). */
  onStumble?: (kind: Kind, penalty: number) => void;

  constructor(renderer: THREE.WebGLRenderer) {
    this.world = new World(renderer);
  }

  start(seed: number, lengthS = this.lengthS): void {
    this.clear();
    this.seed = seed;
    this.lengthS = lengthS;
    this.gen = new StreetGenerator(seed, true, lengthS ? (t) => workoutDifficulty(lengthS, t) : difficultyAt);
    this.phaseKey = "";
    this.perfectRun = this.perfects = 0;
    this.doubleT = 0;
    this.slideCounted = false;
    this.tokenSeen = false;
    this.charge = null;
    this.missions = pickMissions(seed, lengthS === 0 ? 1 : lengthS <= 180 ? 0.7 : lengthS <= 300 ? 1 : 1.6);
    this.ringsTaken = 0;
    this.cleanFrom = 0;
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
    Object.assign(this.workout, { jumps: 0, slides: 0, sidesteps: 0, activeS: 0, reaches: 0, punches: 0 });
    this.rings = [];
    this.spm = 0;
    this.cadenceAt = -10;
    this.effort = 1;
    this.nextD = 25; // a short clear run-up
    this.fill();
    this.running = true;
  }

  private clear(): void {
    this.obstacles.forEach((o) => this.world.freeObstacle(o.obj));
    this.obstacles = [];
    this.coins = [];
    this.rings = [];
  }

  onMotion(e: MotionEvent): void {
    switch (e.type) {
      case "jump": this.runner.jump(); break;
      case "duckStart": this.runner.duck(true); break;
      case "duckEnd": this.runner.duck(false); break;
      case "lane": this.runner.setLane(e.lane); break;
      case "cadence": this.spm = e.spm; this.cadenceAt = this.time; break;
      case "reachStart": this.runner.reaching = true; break;
      case "reachEnd": this.runner.reaching = false; break;
      case "punch": this.punch(); break;
    }
  }

  /** True while running-in-place data is coming in (camera play with knees in view). */
  get cadenceLive(): boolean {
    return this.time - this.cadenceAt < 1.5;
  }

  /** A punch: counts as a move, and while Smash is on it breaks the next obstacle in your lane. */
  private punch(): void {
    if (!this.running || this.runner.falling) return;
    this.workout.punches++;
    this.onPunch?.();
    if (this.power !== "smash") return;
    const lanes = lanesOverlapped(this.runner.x);
    let best: ObstacleItem | null = null;
    for (const o of this.obstacles) {
      const ahead = o.d - this.dist;
      if (o.hit || !lanes.includes(o.lane) || ahead < -0.5 || ahead > CFG.punchReach) continue;
      if (!best || o.d < best.d) best = o;
    }
    if (!best) return;
    best.hit = true;
    best.knockT = 0;
    best.dir = best.lane === 0 ? -1 : best.lane === 2 ? 1 : this.smashed % 2 ? 1 : -1;
    this.smashed++;
    this.bonus += CFG.smashBonus;
    this.world.smashFx(laneX(best.lane - 1), KINDS[best.kind].action);
    this.onSmash?.(best.kind);
  }

  get difficulty(): Difficulty {
    return this.lengthS ? workoutDifficulty(this.lengthS, this.pace) : difficultyAt(this.pace);
  }

  /** Where a timed workout is (null in an endless run). */
  get phase(): Phase | null {
    return this.lengthS ? phaseAt(this.lengthS, this.time) : null;
  }

  get speed(): number {
    return this.curSpeed;
  }

  get stageIndex(): number {
    return this.stage;
  }

  get isOver(): boolean {
    if (this.lengthS) return this.time >= this.lengthS;
    return this.lives <= 0 && !this.runner.falling;
  }

  stats(): RunStats {
    const d = this.difficulty;
    return {
      distance: Math.floor(this.dist),
      coins: this.coinCount,
      lives: this.lives,
      score: Math.max(0, Math.floor((Math.floor(this.dist + this.bonus) + this.coinCount * CFG.coinValue) * this.multiplier)),
      stage: d.stage,
      speed: this.speed,
      seed: this.seed,
      smashed: this.smashed,
      perfects: this.perfects,
      missions: this.missions.map((m) => ({ ...m })),
      multiplier: this.multiplier,
      lengthS: this.lengthS,
      timeS: this.time,
      workout: { ...this.workout, kcal: estimateKcal(this.workout) },
    };
  }

  /** Score multiplier from missions done this run. */
  get multiplier(): number {
    return missionMultiplier(this.missions.filter((m) => m.done).length);
  }

  /** How far each mission has got. */
  counters(): MissionCounters {
    const w = this.workout;
    return {
      jumps: w.jumps, slides: w.slides, sidesteps: w.sidesteps, rings: this.ringsTaken,
      perfects: this.perfects, coins: this.coinCount, smashed: this.smashed, clean: Math.floor(this.dist - this.cleanFrom),
    };
  }

  /** A token on the street: extends a running power, otherwise it has to be charged with exercise first. */
  private pickToken(p: Power): void {
    if (this.power) return this.startPower(p);
    if (this.charge) return; // already charging one
    this.charge = p === "boost"
      ? this.cadenceLive ? { power: p, unit: "s", need: 6, have: 0 } : { power: p, unit: "jumps", need: 4, have: 0 }
      : { power: p, unit: "squats", need: 4, have: 0 };
    this.world.powerFx(this.runner.x, p);
    this.onCharge?.(this.charge);
  }

  private chargeBy(unit: Charge["unit"], n: number): void {
    const c = this.charge;
    if (!c || c.unit !== unit) return;
    c.have = Math.min(c.need, c.have + n);
    if (c.have >= c.need) {
      this.charge = null;
      this.startPower(c.power);
    }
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
        this.obstacles.push({ kind, lane: l, d, obj, hit: false, knockT: -1, dir: l === 0 ? -1 : 1, judged: false });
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
    if (!slots[route] && !this.difficulty.singleLane && rng() < 0.3) this.rings.push({ lane: route, d, takenT: -1 });
    else if (!slots[route] && rng() < 0.5) this.addCoin(route, d, CFG.coinGroundY);
    if (d - prevD > 9 && rng() < 0.6) this.addCoin(route, (prevD + d) / 2, CFG.coinGroundY);
  }

  /** Coin decoration randomness; seeded from the run so the same seed gives the same street. */
  private coinRng = (): number => 0;

  update(dt: number): void {
    if (!this.running) return;
    this.time += dt;
    const r = this.runner;
    // a timed workout runs on the clock; an endless run's ramp pauses while you're down
    if (this.lengthS || !r.falling) this.pace += dt;
    // ease toward the target speed: a sharp stop when you go down, a quick pick-up after
    // running in place sets the pace when the camera can see your knees
    const effortTarget = this.cadenceLive
      ? CFG.effortMin + (CFG.effortMax - CFG.effortMin) * Math.min(1, Math.max(0, (this.spm - CFG.cadenceLow) / (CFG.cadenceHigh - CFG.cadenceLow)))
      : 1;
    this.effort += (effortTarget - this.effort) * Math.min(1, dt * 1.5);
    const target = r.falling ? 0 : this.difficulty.speed * this.boostMul * this.effort;
    const rate = r.falling ? 9 : 2.5;
    this.curSpeed += (target - this.curSpeed) * Math.min(dt * rate, 1);
    const speed = this.curSpeed;
    this.dist += speed * dt;
    if (this.power === "boost") this.bonus += speed * dt; // distance counts double
    r.update(dt, speed);
    if (!r.falling) this.workout.activeS += dt;
    // a slide counts once it has lasted half a second (a quick bob is not a squat)
    if (r.ducking && r.duckAge >= 0.5 && !this.slideCounted) { this.slideCounted = true; this.workout.slides++; this.chargeBy("squats", 1); }
    if (this.cadenceLive && this.spm >= 120) this.chargeBy("s", dt);
    if (!r.ducking) this.slideCounted = false;
    if (this.doubleT > 0) this.doubleT = Math.max(0, this.doubleT - dt);
    if (this.power) {
      this.powerLeft -= dt;
      if (this.powerLeft <= 0) this.endPower();
    }
    this.fill();

    // body events for sound and effects
    if (r.tookOff) { r.tookOff = false; this.workout.jumps++; this.chargeBy("jumps", 1); this.onJump?.(); }
    if (r.landed) { r.landed = false; this.world.landFx(r.x); this.onLand?.(); }
    if (r.stepped) { r.stepped = false; this.onStep?.(); }
    if (r.lane !== this.lastLane) { this.lastLane = r.lane; if (!r.falling) { this.workout.sidesteps++; this.onLaneChange?.(); } }

    if (this.lengthS) {
      const p = phaseAt(this.lengthS, this.time);
      const key = `${p.kind}${p.index}`;
      if (key !== this.phaseKey) {
        this.phaseKey = key;
        this.stage = p.kind === "hard" ? Math.min(3, 1 + Math.floor((p.index - 1) / Math.max(1, p.count / 3))) : p.kind === "easy" ? 1 : 0;
        this.onPhase?.(p);
      }
      if (p.kind === "done") { this.running = false; return; }
    } else {
      const stage = stageIndex(this.pace);
      if (stage !== this.stage) {
        if (stage > this.stage) this.onStage?.(this.difficulty.stage, stage);
        this.stage = stage;
      }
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
          this.lastHit = o.kind;
          r.knockDown();
          this.curSpeed = -5; // bounce back off it before going down
          this.combo = 0;
          this.perfectRun = 0;
          this.cleanFrom = this.dist;
          if (this.lengthS) {
            // timed workout: no lives, a stumble and some points instead
            this.bonus -= CFG.stumblePenalty;
            this.onStumble?.(o.kind, CFG.stumblePenalty);
          } else if (this.pace < CFG.graceS) {
            // the first half minute is for learning: you go down but keep your lives
            this.onStumble?.(o.kind, 0);
          } else {
            this.lives--;
            this.pace = stageStart(this.pace); // back to the start of this stage
          }
          this.world.hitFx(r.x, KINDS[o.kind].action);
          this.onHit?.(o.kind);
          break;
        }
      }
    }
    if (this.lives <= 0 && !r.falling) this.running = false;

    // perfect moves: over a jump near the top of the arc, or into a slide just in time
    for (const o of this.obstacles) {
      if (o.judged || o.hit || this.dist < o.d) continue;
      o.judged = true;
      const act = KINDS[o.kind].action;
      if (act === "dodge" || !lanes.includes(o.lane) || r.falling) continue;
      const perfect = act === "jump" ? r.y > JUMP_PEAK * 0.72 : r.ducking && r.duckAge < 0.6;
      if (!perfect) { this.perfectRun = 0; continue; }
      this.perfectRun++;
      this.perfects++;
      this.bonus += CFG.perfectBonus;
      this.onPerfect?.(this.perfectRun);
      if (this.perfectRun % 5 === 0) {
        this.doubleT = CFG.doubleCoinsS;
        this.onDoubleCoins?.();
      }
    }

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
          if (this.power === "boost" || this.doubleT > 0) this.bonus += CFG.coinValue; // coins count double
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

    // overhead rings: reach up (or jump) to grab them
    for (const g of this.rings) {
      if (g.takenT >= 0) { g.takenT += dt; continue; }
      if (r.falling || !lanes.includes(g.lane) || Math.abs(this.dist - g.d) > 0.7) continue;
      if (!r.reaching && r.y + r.height < CFG.ringY - 0.25) continue;
      g.takenT = 0;
      if (r.reaching) this.workout.reaches++;
      this.ringsTaken++;
      this.coinCount += CFG.ringCoins;
      if (this.power === "boost" || this.doubleT > 0) this.bonus += CFG.coinValue * CFG.ringCoins;
      this.world.coinFx(g.lane - 1, g.d - this.dist, CFG.ringY);
      this.onRing?.({ combo: 1, screen: this.world.toScreen(g.lane - 1, g.d - this.dist, CFG.ringY) });
      const before = this.coinCount - CFG.ringCoins;
      if (Math.floor(this.coinCount / CFG.coinsPerLife) > Math.floor(before / CFG.coinsPerLife) && this.lives < CFG.lives && !this.lengthS) {
        this.lives++;
        this.onLifeUp?.();
      }
    }
    this.rings = this.rings.filter((g) => g.d >= this.dist - 12 && g.takenT < 0.4);

    // missions
    const cnt = this.counters();
    for (const m of this.missions) {
      if (m.done || cnt[m.key] < m.target) continue;
      m.done = true;
      this.onMission?.(m, this.missions.filter((x) => x.done).length);
    }

    const tk = this.token;
    if (tk && !this.tokenSeen && tk.takenT < 0 && tk.d - this.dist < 30) {
      this.tokenSeen = true;
      this.onTokenSeen?.(tk.power);
    }
    if (tk) {
      if (tk.takenT >= 0) tk.takenT += dt;
      else if (!r.falling && lanes.includes(tk.lane) && Math.abs(this.dist - tk.d) < 0.8) {
        tk.takenT = 0;
        this.pickToken(tk.power);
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
    this.world.drawRings(this.rings, this.dist, this.time);
    const tk = this.token;
    this.world.drawToken(tk ? tk.power : null, tk ? tk.lane - 1 : 0, tk ? tk.d : 0, this.dist, this.time, tk ? tk.takenT : -1);
    this.world.power = this.power;
    this.world.powerLeft = this.powerTotal > 0 ? this.powerLeft / this.powerTotal : 0;
    this.world.update(dt, this.dist, this.runner, this.time, this.curSpeed, this.stage);
    this.world.render();
  }
}
