import * as THREE from "three";
import { Camera } from "../platform/camera";
import { DebugOverlay } from "../platform/debug/DebugOverlay";
import { drawSkeleton } from "../platform/debug/skeleton";
import { MotionBus, type MotionEvent } from "../platform/motion/events";
import { KeyboardInput } from "../platform/motion/KeyboardInput";
import { MotionEngine } from "../platform/motion/MotionEngine";
import { TH } from "../platform/motion/thresholds";
import { MediaPipeProvider } from "../platform/pose/MediaPipeProvider";
import { StreetRunnerGame } from "../games/street-runner/Game";
import { ACTION_TIP, CFG, KINDS, type Action, type Kind } from "../games/street-runner/config";
import { RUNNER_IDS, type RunnerId } from "../games/street-runner/World";
import { createRng } from "../platform/rng";
import { blip, isMuted, music, setMuted, sfx, unlockAudio } from "./sound";
import { addSession, loadBest, loadLength, saveBest, saveLength, summarise } from "./storage";
import { coach } from "./coach";
import type { Mission } from "../games/street-runner/missions";
import type { Phase } from "../games/street-runner/workout";

type State = "start" | "loading" | "calibrate" | "ready" | "countdown" | "playing" | "paused" | "over";
const STEP = 1 / 120;
/** A short freeze on impact makes hits land. */
const HIT_STOP_MS = 75;

const KIND_NAME: Record<Kind, string> = {
  fence: "a roadworks fence", puddle: "a puddle", bump: "a speed bump", board: "a sign board",
  scaffold: "scaffolding", sign: "a hanging sign", heightbar: "a height barrier",
  car: "a car", barrier: "a barrier", skip: "a skip", crates: "a stack of crates",
};
const HINT: Record<Action, { text: string; glyph: string }> = {
  jump: { text: "JUMP!", glyph: "↑" },
  duck: { text: "SLIDE!", glyph: "↓" },
  dodge: { text: "STEP ASIDE!", glyph: "⇆" },
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Screen flow: start → (camera: loading → calibrate) → ready → countdown → playing ⇄ paused → over. */
export class App {
  private state: State = "start";
  private renderer: THREE.WebGLRenderer;
  private game: StreetRunnerGame;
  private bus = new MotionBus();
  private camera = new Camera();
  private pose = new MediaPipeProvider(1);
  private engine = new MotionEngine(this.bus);
  private keys = new KeyboardInput(this.bus);
  private debug: DebugOverlay;
  private useCamera = false;
  private acc = 0;
  private last = performance.now();
  private countEnd = 0;
  private lostSince: number | null = null;
  private wakeLock: { release(): Promise<void> } | null = null;
  /** Run length in minutes (0 = endless). */
  private minutes = loadLength();
  private best = loadBest(this.minutes);
  /** Power-up hints shown this session (once each). */
  private tokenHints = new Set<string>();
  private preview = $<HTMLCanvasElement>("preview").getContext("2d")!;
  private calibCtx = $<HTMLCanvasElement>("calibCanvas").getContext("2d")!;
  private toastTimer = 0;
  private freezeUntil = 0;
  private lastCount = -1;
  private shownLives = 3;
  private speedCtx = $<HTMLCanvasElement>("speedLines").getContext("2d")!;
  private fxRng = createRng(99);
  private frameTimes: number[] = [];
  private pixelRatio = Math.min(devicePixelRatio, 1.5);
  private countUp: number | null = null;
  /** `?hq` keeps full resolution (for screenshots and fast machines). */
  private fixedQuality = new URLSearchParams(location.search).has("hq");

  constructor() {
    const canvas = $<HTMLCanvasElement>("scene");
    const mobile = matchMedia("(pointer: coarse)").matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.game = new StreetRunnerGame(this.renderer);
    this.bindGameEvents();
    this.debug = new DebugOverlay(this.engine, this.bus, this.camera.video, () => this.pose.delegate);
    document.body.appendChild(this.camera.video);

    this.bus.on((e) => this.onMotion(e));
    this.bindUi();
    this.resize();
    window.addEventListener("resize", () => this.resize());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.state === "playing") this.pause("Paused while the app was in the background.");
    });
    $("bestScore").textContent = String(this.best);
    if (!Camera.supported()) {
      $<HTMLButtonElement>("btnCamera").disabled = true;
      $("camNote").textContent = window.isSecureContext
        ? "This browser can't open the camera. Try Safari or Chrome."
        : "The camera needs a secure (https://) link. Open the forwarded HTTPS URL, or use keys / swipes for now.";
    }
    this.show("start");
    requestAnimationFrame(this.frame);
  }

  // ---------------------------------------------------------------- UI wiring
  private bindUi(): void {
    const on = (id: string, fn: () => void) => $(id).addEventListener("click", () => { unlockAudio(); fn(); });
    on("btnCamera", () => void this.startCamera());
    on("btnKeys", () => {
      this.useCamera = false;
      this.keys.touchEnabled = true;
      this.show("ready");
    });
    on("btnCalibBack", () => this.toMenu());
    on("btnGo", () => this.countdown());
    on("btnRecal", () => this.calibrate());
    on("btnResume", () => this.resume());
    on("btnPauseRecal", () => this.calibrate());
    on("btnQuit", () => this.toMenu());
    on("btnAgain", () => this.countdown(true));
    on("btnSame", () => this.countdown(false));
    on("btnMenu", () => this.toMenu());
    on("pauseBtn", () => this.pause());
    on("muteBtn", () => this.toggleMute());
    on("muteStart", () => this.toggleMute());
    on("coachStart", () => {
      coach.setOn(!coach.on);
      this.syncPickers();
      coach.say("Coach on", { urgent: true });
    });
    document.querySelectorAll<HTMLButtonElement>("[data-runner]").forEach((b) =>
      b.addEventListener("click", () => {
        unlockAudio();
        sfx.click();
        this.game.world.setRunner(b.dataset.runner as RunnerId);
        this.syncPickers();
      }),
    );
    document.querySelectorAll<HTMLButtonElement>("[data-len]").forEach((b) =>
      b.addEventListener("click", () => {
        unlockAudio();
        sfx.click();
        this.minutes = Number(b.dataset.len);
        saveLength(this.minutes);
        this.best = loadBest(this.minutes);
        $("bestScore").textContent = String(this.best);
        this.syncPickers();
      }),
    );
    this.syncPickers();
    $<HTMLInputElement>("noFeet").addEventListener("change", (e) => {
      this.engine.calibrator.allowNoFeet = (e.target as HTMLInputElement).checked;
    });
  }

  private syncPickers(): void {
    const id = this.game.world.runnerId;
    for (const r of RUNNER_IDS) document.querySelector(`[data-runner="${r}"]`)?.setAttribute("aria-checked", String(r === id));
    document.querySelectorAll<HTMLButtonElement>("[data-len]").forEach((b) => b.setAttribute("aria-checked", String(Number(b.dataset.len) === this.minutes)));
    $("lenNote").textContent = this.minutes
      ? `A ${this.minutes}-minute workout: warm-up, 40 s hard / 20 s easy intervals, cool-down. Hits cost points, not lives.`
      : "Run until you've lost three lives. Hits in the first 30 s are free.";
    $("coachStart").textContent = coach.on ? "Coach on" : "Coach off";
    $("coachStart").setAttribute("aria-pressed", String(coach.on));
    $("coachStart").hidden = !coach.supported;
    const m = isMuted();
    $("muteStart").textContent = m ? "Sound off" : "Sound on";
    $("muteBtn").textContent = m ? "×" : "♪";
    $("muteBtn").setAttribute("aria-pressed", String(m));
  }

  private toggleMute(): void {
    setMuted(!isMuted());
    this.syncPickers();
  }

  /** Sound, screen effects and HUD reactions to what happens in the run. */
  private bindGameEvents(): void {
    const g = this.game;
    g.onHit = () => {
      sfx.hit();
      navigator.vibrate?.(120);
      this.freezeUntil = performance.now() + HIT_STOP_MS;
      const v = $("vignette");
      v.classList.remove("on");
      void v.offsetWidth;
      v.classList.add("on");
    };
    g.onCoin = (e) => {
      sfx.coin(e.combo);
      if (e.screen) this.flyCoin(e.screen);
    };
    g.onLifeUp = () => { sfx.lifeUp(); this.toast("Extra life!", 1400); };
    g.onJump = () => sfx.jump();
    g.onLand = () => sfx.land();
    g.onStep = () => sfx.step();
    g.onLaneChange = () => sfx.whoosh();
    g.onStage = (stage, i) => {
      sfx.stage();
      music.level = Math.min(3, i);
      this.showBanner(stage.toUpperCase());
    };
    g.onPower = (p) => {
      sfx.power(p);
      coach.say(p === "boost" ? "Boost! Go go go!" : "Smash! Punch through!", { urgent: true });
      navigator.vibrate?.([40, 30, 40]);
      if (p === "boost") music.fast = true;
      this.showBanner(p === "boost" ? "BOOST!" : "SMASH!", p);
    };
    g.onPowerEnd = () => { sfx.powerEnd(); music.fast = false; };
    g.onSmash = () => { sfx.smash(); navigator.vibrate?.(30); };
    g.onHint = (a) => this.showHint(a, HINT[a].text, HINT[a].glyph);
    g.onTokenSeen = (p) => {
      if (this.tokenHints.has(p)) return;
      this.tokenHints.add(p);
      this.showHint(p, p === "boost" ? "GRAB IT: BOOST" : "GRAB IT: SMASH", p === "boost" ? "»" : "✸");
    };
    g.onPhase = (p) => this.onPhase(p);
    g.onRing = (e) => {
      sfx.ring();
      if (e.screen) for (let i = 0; i < 3; i++) window.setTimeout(() => this.flyCoin(e.screen!), i * 70);
    };
    g.onPunch = () => sfx.punch();
    g.onCharge = (c) => {
      sfx.power(c.power);
      const how = c.unit === "s" ? "high knees" : c.unit === "jumps" ? `${c.need} jumps` : `${c.need} squats`;
      this.showHint(c.power, c.unit === "s" ? "HIGH KNEES!" : c.unit === "jumps" ? `${c.need} JUMPS!` : `${c.need} SQUATS!`, c.power === "boost" ? "»" : "✸");
      coach.say(`${c.power === "boost" ? "Boost" : "Smash"} token! Charge it with ${how}.`, { urgent: true });
    };
    g.onMission = (m, done) => {
      sfx.newBest();
      this.toast(`Mission done: ${m.text} · score ×${(1 + done * 0.5).toFixed(1)}`, 2200);
      coach.say("Mission complete!", { gapS: 1 });
    };
    g.onPerfect = (run) => {
      sfx.perfect(run);
      const el = $("perfect");
      el.hidden = true;
      void el.offsetWidth;
      el.innerHTML = run > 1 ? `Perfect!<small>×${run}</small>` : "Perfect!";
      el.hidden = false;
      clearTimeout(this.perfectTimer);
      this.perfectTimer = window.setTimeout(() => (el.hidden = true), 800);
    };
    g.onDoubleCoins = () => { sfx.lifeUp(); this.showBanner("DOUBLE COINS!", "double"); };
    g.onStumble = (_k, penalty) => this.toast(penalty ? `Stumble: −${penalty}` : "Free hit in the warm-up", 1300);
  }

  private perfectTimer = 0;
  private halfSaid = false;
  private lowEffortS = 0;

  private renderMissions(id: string, list: Mission[], progress: boolean): void {
    const cnt = this.game.counters();
    $(id).innerHTML = list
      .map((m) => `<li class="${m.done ? "done" : ""}">${m.text}${progress && !m.done ? `<span>${Math.min(cnt[m.key], m.target)}/${m.target}</span>` : ""}</li>`)
      .join("");
  }

  /** Spoken nudges while running: halfway through a workout, and "knees up" when the pace drops in a hard interval. */
  private coachTick(dt: number): void {
    const g = this.game, ph = g.phase;
    if (ph && !this.halfSaid && g.time >= g.lengthS / 2) {
      this.halfSaid = true;
      coach.say("Halfway there!");
    }
    const hard = ph ? ph.kind === "hard" : g.stageIndex >= 1;
    this.lowEffortS = g.cadenceLive && hard && g.spm < 90 ? this.lowEffortS + dt : 0;
    if (this.lowEffortS > 5) {
      this.lowEffortS = -10; // then wait a while before nagging again
      coach.say("Knees up! Keep running!");
    }
  }

  /** The coloured call-out near the top: action hints and power-up hints. */
  private showHint(cls: string, text: string, glyph: string): void {
    sfx.hint();
    const h = $("hint");
    h.className = `hint ${cls}`;
    $("hintText").textContent = text;
    $("hintIcon").textContent = glyph;
    h.hidden = true;
    void h.offsetWidth;
    h.hidden = false;
    window.setTimeout(() => (h.hidden = true), 1850);
  }

  /** Timed workout: announce each phase and set the music to match. */
  private onPhase(p: Phase): void {
    if (p.kind === "done") return;
    const levels = { warm: 0, hard: Math.min(3, 1 + Math.floor((p.index - 1) / Math.max(1, p.count / 3))), easy: 1, cool: 0 };
    music.level = levels[p.kind];
    if (p.kind === "warm") return; // the countdown already said go
    sfx.stage();
    coach.say(
      p.kind === "hard"
        ? p.index === p.count ? "Last one. Give it everything!" : p.index === 1 ? "Go hard! Knees up!" : "Go hard!"
        : p.kind === "easy" ? "Recover. Breathe and keep moving." : "Cool down. Nice and easy.",
      { urgent: true },
    );
    const text = p.kind === "hard" ? (p.index === p.count ? "LAST ONE!" : "GO HARD!") : p.kind === "easy" ? "RECOVER" : "COOL-DOWN";
    this.showBanner(text, p.kind);
  }

  /** Big word across the middle of the screen (stage names, power-ups). */
  private showBanner(text: string, cls = ""): void {
    const b = $("banner");
    b.hidden = true;
    void b.offsetWidth;
    b.className = `banner ${cls}`;
    b.textContent = text;
    b.hidden = false;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => (b.hidden = true), 1650);
  }
  private bannerTimer = 0;

  /** A coin flies from where it was picked up to the HUD counter. */
  private flyCoin(from: { x: number; y: number }): void {
    const target = $("hudCoins").getBoundingClientRect();
    const el = document.createElement("i");
    el.className = "fly-coin";
    el.style.left = `${from.x}px`;
    el.style.top = `${from.y}px`;
    $("flyLayer").appendChild(el);
    requestAnimationFrame(() => {
      el.style.transform = `translate(${target.left + target.width / 2 - from.x}px, ${target.top + target.height / 2 - from.y}px) scale(0.7)`;
      el.style.opacity = "0.4";
    });
    window.setTimeout(() => {
      el.remove();
      const st = $("hudCoinStat");
      st.classList.remove("bump");
      void st.offsetWidth;
      st.classList.add("bump");
    }, 450);
  }

  private show(s: State): void {
    this.state = s;
    const w = this.game.world;
    if (s === "start" || s === "ready" || s === "calibrate" || s === "loading") w.setMode("menu");
    else if (s === "countdown") w.setMode("countdown");
    else if (s === "playing") w.setMode("play");
    else if (s === "over") w.setMode("over");
    const map: Record<string, State[]> = {
      sStart: ["start"], sLoading: ["loading"], sCalib: ["calibrate"], sReady: ["ready"],
      sCount: ["countdown"], sPause: ["paused"], sOver: ["over"],
    };
    for (const [id, states] of Object.entries(map)) $(id).hidden = !states.includes(s);
    $("hud").hidden = !["countdown", "playing", "paused"].includes(s);
    $("trackDot").hidden = !this.useCamera;
    $<HTMLCanvasElement>("preview").hidden = !this.useCamera;
    $<HTMLButtonElement>("btnRecal").hidden = !this.useCamera;
    $<HTMLButtonElement>("btnPauseRecal").hidden = !this.useCamera;
    $("readyCam").hidden = !this.useCamera;
    $("readyKeys").hidden = this.useCamera;
    $("readyMsg").textContent = this.useCamera
      ? "Raise both hands above your head and hold to start."
      : "On a phone: swipe to move, jump and slide; tap with two fingers to start or pause.";
  }

  private toast(msg: string, ms = 1800): void {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (t.hidden = true), ms);
  }

  private resize(): void {
    this.game.world.resize(window.innerWidth, window.innerHeight);
  }

  // ---------------------------------------------------------------- flow
  private async startCamera(): Promise<void> {
    this.useCamera = true;
    this.keys.touchEnabled = false;
    this.show("loading");
    try {
      $("loadingMsg").textContent = "Starting camera…";
      await this.camera.start();
      $("loadingMsg").textContent = "Loading body tracking…";
      await this.pose.init();
      this.calibrate();
    } catch (err) {
      console.error(err);
      this.camera.stop();
      this.useCamera = false;
      this.show("start");
      const name = (err as Error).name;
      $("camNote").textContent =
        name === "NotAllowedError"
          ? "Camera permission was refused. Allow the camera for this site in your browser settings and try again."
          : `Couldn't start the camera or body tracking (${(err as Error).message}). You can still play with keys / swipes.`;
    }
  }

  private calibrate(): void {
    if (!this.useCamera) return this.show("ready");
    this.game.running = false;
    this.engine.startCalibration();
    this.show("calibrate");
  }

  private countdown(newSeed = true): void {
    const seed = newSeed || !this.game.seed ? Math.floor(Math.random() * 1e9) : this.game.seed;
    this.game.start(seed, this.minutes * 60);
    this.halfSaid = false;
    this.lowEffortS = 0;
    this.renderMissions("countMissions", this.game.missions, false);
    $("hud").classList.toggle("timed", this.minutes > 0);
    this.game.world.resetRun();
    this.game.running = false;
    this.shownLives = this.game.lives;
    this.lastCount = -1;
    music.level = 0;
    this.keys.resetLane();
    this.engine.detectors?.resetLane();
    this.countEnd = performance.now() + 3000;
    this.show("countdown");
    void this.requestWakeLock();
  }

  private pause(msg = "Raise both hands to carry on."): void {
    if (this.state !== "playing") return;
    this.renderMissions("pauseMissions", this.game.missions, true);
    this.game.running = false;
    music.duck(true);
    $("pauseMsg").textContent = msg;
    this.show("paused");
  }

  private resume(): void {
    if (this.state !== "paused") return;
    this.countEnd = performance.now() + 2000;
    this.lastCount = -1;
    this.show("countdown");
  }

  private toMenu(): void {
    this.game.running = false;
    coach.stop();
    music.stop();
    this.camera.stop();
    this.pose.dispose();
    this.pose = new MediaPipeProvider(1);
    this.useCamera = false;
    this.keys.touchEnabled = false;
    void this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
    $("bestScore").textContent = String(this.best);
    this.show("start");
  }

  private gameOver(): void {
    const s = this.game.stats();
    const isBest = s.score > this.best;
    if (isBest) {
      this.best = s.score;
      saveBest(s.score, this.minutes);
    }
    $("rTitle").textContent = s.lengthS ? "Workout complete!" : "Run over";
    this.renderMissions("rMissions", s.missions, false);
    const wk = summarise(addSession({ activeS: Math.round(s.workout.activeS), kcal: s.workout.kcal, score: s.score, minutes: this.minutes }));
    const mins = Math.round(wk.activeS / 60);
    $("rWeek").textContent = wk.sessions
      ? `This week: ${wk.sessions} workout${wk.sessions > 1 ? "s" : ""}, ${mins} min, ≈ ${wk.kcal} kcal${wk.streak > 1 ? ` · ${wk.streak}-day streak` : ""}`
      : "";
    coach.say(s.lengthS ? "Workout complete. Great job!" : "Nice run!", { urgent: true });
    const rb = $("rBest");
    rb.textContent = "";
    rb.className = "note";
    const hit = this.game.lastHit;
    const w = s.workout;
    $("wJumps").textContent = String(w.jumps);
    $("wSlides").textContent = String(w.slides);
    $("wSteps").textContent = String(w.sidesteps);
    $("wReach").textContent = String(w.reaches);
    $("wTime").textContent = `${Math.floor(w.activeS / 60)}:${String(Math.floor(w.activeS % 60)).padStart(2, "0")}`;
    $("wKcal").textContent = String(w.kcal);
    $("rTip").textContent = s.lengthS
      ? s.perfects ? `${s.perfects} perfect move${s.perfects > 1 ? "s" : ""}. Nice work.` : "Nice work."
      : hit ? `Hit ${KIND_NAME[hit]}. ${ACTION_TIP[KINDS[hit].action]}.` : "";
    // count the results up
    const t0 = performance.now(), dur = 900;
    const fields: [string, number, string][] = [["rDist", s.distance, " m"], ["rCoins", s.coins, ""], ["rScore", s.score, ""]];
    if (this.countUp !== null) cancelAnimationFrame(this.countUp);
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      for (const [id, v, unit] of fields) {
        $(id).textContent = `${Math.round(v * e).toLocaleString()}${unit}`;
        $(id).classList.toggle("counting", k < 1);
      }
      if (k < 1) this.countUp = requestAnimationFrame(tick);
      else {
        this.countUp = null;
        if (isBest && s.score > 0) {
          rb.textContent = "New best score!";
          rb.className = "note new";
          sfx.newBest();
        } else rb.textContent = `Best: ${this.best}`;
      }
    };
    tick();
    music.stop();
    sfx.gameOver();
    this.show("over");
  }

  private async requestWakeLock(): Promise<void> {
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock;
      if (wl && !this.wakeLock) this.wakeLock = await wl.request("screen");
    } catch {
      /* not granted: fine */
    }
  }

  // ---------------------------------------------------------------- input
  private onMotion(e: MotionEvent): void {
    if (e.type === "handsUpHold") {
      if (this.state === "ready") this.countdown();
      else if (this.state === "playing") this.pause();
      else if (this.state === "paused") this.resume();
      else if (this.state === "over") this.countdown(true);
      return;
    }
    if (e.type === "tracking") {
      if (!e.ok) this.lostSince = e.t;
      else {
        this.lostSince = null;
        if (e.reason === "feetHidden" && this.state === "playing") this.toast("Step back a little so your feet are in view");
      }
      return;
    }
    if (this.state === "playing" || this.state === "countdown") {
      this.game.onMotion(e);
      if (e.type === "duckStart" && this.state === "playing") sfx.slide();
    }
  }

  // ---------------------------------------------------------------- loop
  private frame = (now: number): void => {
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;

    // pose: only on a new camera frame
    if (this.useCamera && this.camera.hasNewFrame()) {
      const t0 = performance.now();
      const persons = this.pose.detect(this.camera.video, now);
      this.debug.pose(performance.now() - t0);
      this.engine.process(persons, this.camera.aspect, now);
    }
    this.updateScreens(now);

    if (this.state === "playing") {
      this.trackPerformance(dt);
      if (now < this.freezeUntil) this.acc = 0;
      else this.acc += dt;
      while (this.acc >= STEP) {
        this.game.update(STEP);
        this.acc -= STEP;
      }
      this.coachTick(dt);
      if (this.game.isOver) this.gameOver();
      if (this.useCamera && this.lostSince !== null && now - this.lostSince > 2000) {
        this.lostSince = null;
        this.pause("We lost sight of you. Step back into view, then raise both hands.");
      }
    } else {
      this.acc = 0;
    }
    this.game.render(now < this.freezeUntil ? 0 : dt);
    this.updateHud();
    this.drawSpeedLines();
    this.debug.frame();
    this.debug.draw({ state: this.state, speed: this.game.speed.toFixed(1), seed: this.game.seed });
    requestAnimationFrame(this.frame);
  };

  private updateScreens(now: number): void {
    if (this.state === "calibrate") {
      const st = this.engine.calibrator.status;
      $("calibMsg").textContent = st.message;
      $("calibBar").style.width = `${st.progress * 100}%`;
      drawSkeleton(this.calibCtx, this.engine.points, this.engine.aspect, { bg: "#0f1720", color: st.ok ? "#5cc48a" : "#ffffff" });
      if (this.engine.calibrated) {
        blip(880, 0.12, "triangle", 0.06);
        this.show("ready");
      }
    }
    if (this.state === "ready") {
      const p = this.engine.detectors?.debug.handsUp ?? 0;
      $("ringFill").style.strokeDashoffset = String(276.5 * (1 - p));
    }
    if (this.state === "countdown") {
      const left = Math.ceil((this.countEnd - now) / 1000);
      if (left !== this.lastCount) {
        this.lastCount = left;
        const el = $("countNum");
        el.textContent = left > 0 ? String(left) : "GO";
        el.classList.remove("pop");
        void el.offsetWidth;
        el.classList.add("pop");
        sfx.beep(left <= 0);
      }
      if (now >= this.countEnd) {
        this.game.running = true;
        music.start();
        music.duck(false);
        this.show("playing");
      }
    }
  }

  private updateHud(): void {
    if ($("hud").hidden) return;
    const s = this.game.stats();
    $("hudDist").textContent = `${s.distance.toLocaleString()} m`;
    $("hudCoins").textContent = String(s.coins);
    $("hudScore").textContent = s.score.toLocaleString();
    const ph = this.game.phase;
    if (ph) {
      const label = { warm: "Warm-up", hard: `Hard ${ph.index}/${ph.count}`, easy: "Recover", cool: "Cool-down", done: "Done" }[ph.kind];
      const left = Math.max(0, Math.ceil(s.lengthS - s.timeS));
      $("hudStage").textContent = `${label} · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    } else $("hudStage").textContent = s.stage;
    $("hudCoinStat").classList.toggle("double", this.game.doubleT > 0);
    const mult = $("hudMult");
    mult.hidden = s.multiplier <= 1;
    if (!mult.hidden) mult.textContent = `×${s.multiplier.toFixed(1)}`;
    const eff = $("hudEffort");
    eff.hidden = !this.game.cadenceLive;
    if (!eff.hidden) eff.style.setProperty("--e", ((this.game.effort - CFG.effortMin) / (CFG.effortMax - CFG.effortMin)).toFixed(2));
    if (s.lives !== this.shownLives || !$("hudLives").children.length) {
      const changed = s.lives < this.shownLives ? s.lives : s.lives > this.shownLives ? s.lives - 1 : -1;
      const cls = s.lives < this.shownLives ? "lost" : "gain";
      $("hudLives").innerHTML = Array.from({ length: 3 }, (_, i) => `<i class="${i < s.lives ? "on" : ""} ${i === changed ? cls : ""}"></i>`).join("");
      this.shownLives = s.lives;
    }
    const g = this.game, pw = $("hudPower");
    const ch = g.charge;
    if (ch && !g.power) {
      pw.className = `power charging ${ch.power}`;
      $("hudPowerIcon").textContent = ch.power === "boost" ? "»" : "✸";
      const left = ch.need - ch.have;
      $("hudPowerName").textContent = ch.unit === "s" ? `High knees ${Math.ceil(left)} s` : `${Math.ceil(left)} ${ch.unit === "jumps" ? (left > 1 ? "jumps" : "jump") : left > 1 ? "squats" : "squat"}`;
      pw.style.setProperty("--k", (ch.have / ch.need).toFixed(3));
      pw.hidden = false;
    } else if (g.power) {
      if (pw.hidden || !pw.classList.contains(g.power) || pw.classList.contains("charging")) {
        pw.className = `power ${g.power}`;
        $("hudPowerIcon").textContent = g.power === "boost" ? "»" : "✸";
        $("hudPowerName").textContent = g.power === "boost" ? "Boost" : "Smash";
        pw.hidden = false;
      }
      const k = g.powerTotal > 0 ? g.powerLeft / g.powerTotal : 0;
      pw.style.setProperty("--k", k.toFixed(3));
      pw.classList.toggle("low", g.powerLeft < 2);
    } else if (!pw.hidden) pw.hidden = true;
    const dots = $("laneDots").children;
    for (let i = 0; i < 3; i++) dots[i].classList.toggle("on", this.game.runner.lane === i - 1);
    if (this.useCamera) {
      drawSkeleton(this.preview, this.engine.points, this.engine.aspect, {
        calib: this.engine.detectors?.calib,
        laneEnter: TH.laneMode === "position" ? TH.laneEnter : undefined,
        bg: "rgba(15,23,32,0.75)",
      });
      const dot = $("trackDot");
      dot.className = `dot ${this.engine.body ? (this.engine.body.anklesVisible ? "good" : "warn") : "bad"}`;
    }
  }

  /** White streaks at the screen edges once the run gets fast. */
  private drawSpeedLines(): void {
    const c = this.speedCtx, el = c.canvas;
    const w = el.clientWidth, h = el.clientHeight;
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
    c.clearRect(0, 0, w, h);
    if (this.state !== "playing" || this.game.runner.falling) return;
    const k = Math.max(0, Math.min(1, (this.game.speed - 9) / 4));
    if (k <= 0) return;
    const cx = w / 2, cy = h * 0.42, rng = this.fxRng;
    c.strokeStyle = `rgba(255,255,255,${0.35 * k})`;
    c.lineCap = "round";
    for (let i = 0; i < 18; i++) {
      const a = rng.next() * Math.PI * 2;
      const r0 = Math.max(w, h) * (0.42 + rng.next() * 0.2);
      const len = (40 + rng.next() * 80) * k;
      const dx = Math.cos(a), dy = Math.sin(a) * 0.75;
      c.lineWidth = 1 + rng.next() * 2;
      c.beginPath();
      c.moveTo(cx + dx * r0, cy + dy * r0);
      c.lineTo(cx + dx * (r0 + len), cy + dy * (r0 + len));
      c.stroke();
    }
  }

  /** Drop the render resolution a step at a time if frames run long (pose tracking shares the GPU). */
  private trackPerformance(dt: number): void {
    if (this.fixedQuality) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 90) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    if (avg > 0.022 && this.pixelRatio > 0.75) {
      this.pixelRatio = Math.max(0.75, this.pixelRatio - 0.25);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.resize();
    }
  }
}
