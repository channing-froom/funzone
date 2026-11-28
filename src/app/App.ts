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
import { blip, unlockAudio } from "./sound";
import { loadBest, saveBest } from "./storage";

type State = "start" | "loading" | "calibrate" | "ready" | "countdown" | "playing" | "paused" | "over";
const STEP = 1 / 120;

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
  private best = loadBest();
  private preview = $<HTMLCanvasElement>("preview").getContext("2d")!;
  private calibCtx = $<HTMLCanvasElement>("calibCanvas").getContext("2d")!;
  private toastTimer = 0;

  constructor() {
    const canvas = $<HTMLCanvasElement>("scene");
    const mobile = matchMedia("(pointer: coarse)").matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.game = new StreetRunnerGame(this.renderer);
    this.game.onHit = () => { blip(110, 0.25, "sawtooth", 0.08); navigator.vibrate?.(120); };
    this.game.onCoin = () => blip(1320, 0.05, "square", 0.03);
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
    $<HTMLInputElement>("noFeet").addEventListener("change", (e) => {
      this.engine.calibrator.allowNoFeet = (e.target as HTMLInputElement).checked;
    });
  }

  private show(s: State): void {
    this.state = s;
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
    $("readyMsg").textContent = this.useCamera
      ? "Raise both hands above your head and hold to start."
      : "Keys: ← → to change lane, ↑ or Space to jump, ↓ to duck, Enter to start/pause. Phone: swipe, and tap with two fingers to start/pause.";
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
    this.game.start(seed);
    this.game.running = false;
    this.keys.resetLane();
    this.engine.detectors?.resetLane();
    this.countEnd = performance.now() + 3000;
    this.show("countdown");
    void this.requestWakeLock();
  }

  private pause(msg = "Raise both hands to carry on."): void {
    if (this.state !== "playing") return;
    this.game.running = false;
    $("pauseMsg").textContent = msg;
    this.show("paused");
  }

  private resume(): void {
    if (this.state !== "paused") return;
    this.countEnd = performance.now() + 2000;
    this.show("countdown");
  }

  private toMenu(): void {
    this.game.running = false;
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
    $("rDist").textContent = `${s.distance} m`;
    $("rCoins").textContent = String(s.coins);
    $("rScore").textContent = String(s.score);
    if (s.score > this.best) {
      this.best = s.score;
      saveBest(s.score);
      $("rBest").textContent = "New best score!";
    } else {
      $("rBest").textContent = `Best: ${this.best}`;
    }
    blip(220, 0.4, "triangle", 0.08);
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
      if (e.type === "jump" && this.state === "playing") blip(660, 0.06, "square", 0.03);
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
      this.acc += dt;
      while (this.acc >= STEP) {
        this.game.update(STEP);
        this.acc -= STEP;
      }
      if (this.game.isOver) this.gameOver();
      if (this.useCamera && this.lostSince !== null && now - this.lostSince > 2000) {
        this.lostSince = null;
        this.pause("We lost sight of you. Step back into view, then raise both hands.");
      }
    } else {
      this.acc = 0;
    }
    this.game.render(dt);
    this.updateHud();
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
      $("countNum").textContent = left > 0 ? String(left) : "GO";
      if (now >= this.countEnd) {
        this.game.running = true;
        this.show("playing");
      }
    }
  }

  private updateHud(): void {
    if ($("hud").hidden) return;
    const s = this.game.stats();
    $("hudDist").textContent = `${s.distance.toLocaleString()} m`;
    $("hudCoins").textContent = String(s.coins);
    $("hudStage").textContent = s.stage;
    $("hudLives").innerHTML = Array.from({ length: 3 }, (_, i) => `<i class="${i < s.lives ? "on" : ""}"></i>`).join("");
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
}
