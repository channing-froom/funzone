# 01 · Architecture

## Stack

| Concern | Choice | Notes |
|---|---|---|
| Build / dev server | Vite 5+ | Fast HMR, `--host` for LAN, HTTPS plugin for phones |
| Language | TypeScript (strict) | Plain JS works too; types help with landmark indices |
| 3D | `three` (r16x/r17x, pin exact) | WebGL renderer, low-poly boxes only |
| Pose | `@mediapipe/tasks-vision` (0.10.x, pin exact) | `PoseLandmarker`, `runningMode: "VIDEO"`, lite model |
| UI | Plain DOM + CSS overlay | No framework needed for iteration 1 |
| Tests | Vitest | Unit tests for gestures, RNG, generator, collision |
| Hosting | Any static host with HTTPS | See 05-mobile-testing.md |

No React. The game is one canvas plus a thin DOM overlay for menus/HUD.

## Folder layout (proposed)

```
street-runner/
├─ index.html
├─ vite.config.ts
├─ package.json
├─ public/
│  ├─ models/pose_landmarker_lite.task     # self-hosted model (~5 MB)
│  └─ wasm/                                # copied from @mediapipe/tasks-vision/wasm
├─ src/
│  ├─ main.ts                 # boot: create App, wire modules
│  ├─ app/
│  │  ├─ App.ts               # state machine: boot → permission → calibrate → ready → play → over
│  │  ├─ ui.ts                # DOM overlay: screens, HUD, toasts
│  │  └─ storage.ts           # best score, settings (localStorage, try/catch)
│  ├─ platform/               # shared across all future games
│  │  ├─ camera.ts            # getUserMedia, video element, device/orientation handling
│  │  ├─ pose/
│  │  │  ├─ PoseProvider.ts   # interface
│  │  │  ├─ MediaPipeProvider.ts
│  │  │  ├─ KeyboardProvider.ts   # dev fallback: emits the same motion events
│  │  │  └─ landmarks.ts      # index constants (NOSE=0, L_SHOULDER=11, ...)
│  │  ├─ motion/
│  │  │  ├─ OneEuro.ts        # filter
│  │  │  ├─ Calibration.ts    # baseline capture + slow drift
│  │  │  ├─ detectors.ts      # jump, duck, lane, handsUp
│  │  │  └─ MotionBus.ts      # typed event emitter
│  │  ├─ rng.ts               # mulberry32 + helpers (int, range, pickWeighted)
│  │  └─ debug/DebugOverlay.ts# skeleton canvas, FPS, inference ms, detector states
│  └─ games/street-runner/
│     ├─ index.ts             # implements GameModule
│     ├─ config.ts            # all tuning numbers in one place
│     ├─ world/Scene.ts       # three.js scene, camera, lights, ground tiles
│     ├─ world/meshes.ts      # obstacle mesh factory (boxes/cylinders, colour by action)
│     ├─ Runner.ts            # lane slide, jump arc, duck squash
│     ├─ Track.ts             # row queue, spawning/recycling meshes, scrolling
│     ├─ generator.ts         # procedural rows (see 04-procgen.md)
│     ├─ collision.ts         # row-vs-runner checks
│     └─ difficulty.ts        # stage curve
└─ test/
   ├─ detectors.test.ts       # replay recorded landmark JSON → expected events
   ├─ generator.test.ts       # fairness invariants over 10k seeds
   └─ fixtures/*.json         # recorded landmark streams
```

`platform/` is the reusable shell. Each future game is a folder under `games/`.

## Data flow

```
camera <video> ──(rAF, ~30 Hz)──► PoseProvider.detect(video, t)
                                       │ landmarks[33] + visibility
                                       ▼
                               OneEuro smoothing (per landmark x/y)
                                       ▼
                     Calibration.normalise() → body-unit coordinates
                                       ▼
                     detectors (jump / duck / lane / handsUp)
                                       ▼
                         MotionBus.emit({type, playerId, t})
                                       ▼
                     GameModule.onMotion(event)  → Runner intent
                                       ▼
            fixed-step update(dt) → Track scroll, collisions, score
                                       ▼
                         three.js render (rAF, 60 Hz)
```

Pose and render are decoupled: render runs every animation frame; pose detection runs only
when `video.currentTime` has advanced (new camera frame), so we never run inference twice on
one frame.

## Contracts

```ts
// platform/pose/PoseProvider.ts
export interface PosePerson { landmarks: { x: number; y: number; z: number; v: number }[] } // normalised 0..1, v = visibility
export interface PoseProvider {
  init(): Promise<void>;
  detect(video: HTMLVideoElement, tMs: number): PosePerson[];   // sync, MediaPipe VIDEO mode is sync
  dispose(): void;
}

// platform/motion/MotionBus.ts
export type MotionEvent =
  | { type: "jump"; player: number; t: number }
  | { type: "duckStart" | "duckEnd"; player: number; t: number }
  | { type: "lane"; player: number; lane: -1 | 0 | 1; t: number }
  | { type: "handsUpHold"; player: number; t: number }          // fired once after 1 s hold
  | { type: "tracking"; player: number; ok: boolean; reason?: "lost" | "tooClose" | "feetHidden" };

// games/GameModule.ts
export interface GameModule {
  manifest: { id: string; gestures: MotionEvent["type"][]; maxPlayers: number };
  init(ctx: { renderer: THREE.WebGLRenderer; seed: number; players: number }): void;
  onMotion(e: MotionEvent): void;
  update(dt: number): void;          // fixed step
  render(alpha: number): void;       // interpolation factor
  isOver(): boolean;
  result(): { score: number; distance: number; coins: number };
  dispose(): void;
}
```

## Performance budget (mid-range phone)

| Item | Budget |
|---|---|
| Pose inference (lite, GPU delegate) | ≤ 25 ms |
| Game update + render | ≤ 8 ms |
| Draw calls | ≤ 60 (instanced obstacles) |
| Renderer pixel ratio | `min(devicePixelRatio, 1.5)` |
| Camera resolution | 640×480 ideal (let the browser pick nearest) |

If inference > 33 ms on a device: drop pose rate to every other frame and rely on the
filter; log it in the debug overlay.
