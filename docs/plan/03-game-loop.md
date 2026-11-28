# 03 · Game loop and scene

## App state machine (`App.ts`)

```
BOOT ──► PERMISSION ──► LOADING ──► CALIBRATE ──► READY ──► COUNTDOWN ──► PLAYING ──► GAME_OVER
            │ denied        (model,       ▲            (hands up      3-2-1          │   │
            ▼               warm-up)      │             to start)                    │   ▼
        HELP SCREEN                       └──────── "Recalibrate" ◄──────────────────┘ PAUSED
```

- PERMISSION: one big "Start camera" button (user gesture required on iOS).
- PAUSED is entered by `handsUpHold`, tracking lost > 2 s, tab hidden, or a tap on pause.
- GAME_OVER shows distance, coins, best, and "hands up to run again" (same seed or new).

## Loop

```ts
const STEP = 1 / 120;             // fixed simulation step (s)
let acc = 0, last = performance.now();

function frame(now: number) {
  const dt = Math.min((now - last) / 1000, 0.1); last = now;
  pose.tick(now);                 // runs inference only if a new video frame exists → MotionBus
  acc += dt;
  while (acc >= STEP) { game.update(STEP); acc -= STEP; }
  game.render(acc / STEP);        // interpolate visuals
  debug.draw();
  requestAnimationFrame(frame);
}
```

Motion events are queued and drained at the start of `update`, so input handling is
deterministic. Use `renderer.setAnimationLoop(frame)` if preferred.

## Coordinate system

- Runner stays at `z = 0`; the world moves toward the camera (+z). Simpler than moving the
  runner and avoids float drift on long runs.
- Lanes at `x = -2, 0, +2` (lane width 2 m).
- Ground at `y = 0`. Runner capsule height 1.8 m.
- Rows are spaced along -z; `rowZ = baseZ - i * ROW_LEN` with `ROW_LEN = 4 m`.

## Scene (`world/Scene.ts`)

Keep it cheap:
- `PerspectiveCamera(60°)` at `(0, 3.2, 6)` looking at `(0, 1, -10)`; slight follow on lane x
  (lerp 30% of runner x) so lane changes feel big.
- `HemisphereLight` + one `DirectionalLight`, **no shadows**. Fake shadow = dark transparent
  circle under the runner.
- Fog (`scene.fog = new Fog(skyColour, 30, 90)`) hides spawn pop-in.
- Ground: a pool of ~25 road tiles (plane 6×4 m) recycled as they pass the camera, with lane
  dash meshes on top. Pavement strips and box "buildings" either side, also recycled.
- Materials: `MeshLambertMaterial` with flat colours. Colour code matches the spec:
  jump = yellow, duck = teal, dodge = red, coin = gold.
- `renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))`, `antialias: false` on phones.

## Obstacles (`world/meshes.ts`)

One `InstancedMesh` per obstacle kind (max ~40 instances each) so draw calls stay tiny.

| Kind | Action | Shape (grey-box) | Hit volume (y range) |
|---|---|---|---|
| hurdle / hedge | jump | 1.6×0.5×0.3 box | 0 – 0.6 m |
| puddle | jump | flat blue disc | 0 – 0.2 m (long in z) |
| speed bump | jump | half-cylinder | 0 – 0.4 m |
| sandwich board | jump | 0.8×0.7 A-frame | 0 – 0.7 m |
| awning | duck | 1.8×0.4 slab on posts at 1.2 m | 1.1 – 2.0 m |
| hanging sign | duck | 1.0×0.5 box at 1.2 m | 1.1 – 1.8 m |
| branch | duck | cylinder at 1.2 m + green spheres | 1.1 – 2.0 m |
| car / skip / barrier / crates | dodge | 1.7×1.4×3 box | 0 – 3 m (cannot be cleared) |
| coin | pickup | gold torus, spinning | 0.3 – 1.3 m |

## Runner (`Runner.ts`)

State: `lane (-1|0|1)`, `x`, `y`, `vy`, `ducking`, `ghostUntil`.

- **Lane**: target x = lane × 2; slide with critically-damped spring, ~0.18 s.
- **Jump**: on `jump` event, if grounded → `vy = 6.0`, gravity `-22 m/s²` → ~0.55 s airtime,
  peak ~0.8 m. Allow a 100 ms "buffer": a jump event that arrives slightly before landing is
  kept and fires on touchdown.
- **Duck**: `duckStart` → ducking; scale runner y to 0.5 (hit top at 0.9 m). `duckEnd` releases,
  but hold for at least 0.4 s so a quick bob clears one obstacle.
- **Body**: grey-box = capsule body + sphere head; squash/stretch on jump and land for feel.

## Collision (`collision.ts`)

Row-based, not physics:
- Each update, find the row whose z overlaps `[-0.5, +0.5]` around the runner.
- For the slot in the runner's **current lane** (use x within ±0.8 of a lane centre; between
  lanes counts both lanes it overlaps), compare runner vertical span to obstacle hit volume:
  - jump-type: hit if `runnerBottom < obstacleTop - forgive`
  - duck-type: hit if `runnerTop > obstacleBottom + forgive`
  - dodge-type: always hit
- `forgive = 0.1 m` (≈ 80 ms at warm-up speed).
- On hit: lose a life, 1.0 s ghost (blink, no collisions), brief slow-mo to 60% speed for 0.5 s,
  camera shake.
- Coins: collected if same lane and vertical overlap.

## Speed and scoring

- `speed(t)` from `difficulty.ts` (6 → 14 m/s, see 04-procgen.md).
- `distance += speed * dt`; score = `floor(distance) + coins * 10`.
- Best score stored in localStorage (wrapped in try/catch).

## HUD (DOM overlay)

- Top left: distance, coins, lives (3 hearts).
- Top centre: lane indicator (3 dots, current highlighted) – useful feedback that the camera
  sees the sidestep.
- Top right: 120×90 skeleton preview with lane boundaries + tracking dot (green/amber/red).
- Centre toasts: "Step back", "Tracking lost – paused", hands-up ring progress.

## Audio (minimal v1)

WebAudio blips for jump, coin, hit; started after the first tap. Optional for the first phone test.
