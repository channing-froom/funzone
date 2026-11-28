# 02 · Pose layer

Everything from camera pixels to `MotionEvent`s. Lives in `src/platform/` and is reused by
every future game.

## 1. Camera (`camera.ts`)

```ts
const stream = await navigator.mediaDevices.getUserMedia({
  audio: false,
  video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
});
video.srcObject = stream;
video.setAttribute("playsinline", "");   // REQUIRED on iOS or it goes fullscreen
video.muted = true;
await video.play();
```

- Must be triggered from a user tap (the "Start camera" button) for iOS reliability.
- Requires a secure context (HTTPS or `localhost`). See 05-mobile-testing.md.
- The `<video>` is hidden (or shown tiny for the preview); we never draw it at full size.
- Stop all tracks on pause / `visibilitychange` hidden; restart on resume.
- Request a screen wake lock (`navigator.wakeLock.request("screen")`) during play; ignore failures.
- Handle orientation: show a "turn your device sideways" screen in portrait.

## 2. MediaPipe provider (`MediaPipeProvider.ts`)

```ts
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";

const fileset = await FilesetResolver.forVisionTasks("/wasm");         // self-hosted
const lm = await PoseLandmarker.createFromOptions(fileset, {
  baseOptions: { modelAssetPath: "/models/pose_landmarker_lite.task", delegate: "GPU" },
  runningMode: "VIDEO",
  numPoses: 1,                       // 2 later for multiplayer
  minPoseDetectionConfidence: 0.5,
  minPosePresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
});

// per new camera frame:
const res = lm.detectForVideo(video, performance.now());
// res.landmarks: Array<Array<{x,y,z,visibility}>>  (33 per person, x/y normalised 0..1, y down)
```

- If `delegate: "GPU"` throws, retry with `"CPU"` and flag it in the debug overlay.
- Only call `detectForVideo` when `video.currentTime !== lastVideoTime`.
- Timestamps passed to `detectForVideo` must be strictly increasing.
- Self-host the `.task` model and the `wasm/` folder (copy from
  `node_modules/@mediapipe/tasks-vision/wasm` at build time) so the app does not depend on
  Google's CDN and works on flaky Wi-Fi after first load.
- Warm-up: run one detection on a blank frame during the loading screen (first call compiles
  shaders and can take 1–2 s).

### Landmark indices used

| Name | Index | | Name | Index |
|---|---|---|---|---|
| nose | 0 | | L hip / R hip | 23 / 24 |
| L shoulder / R shoulder | 11 / 12 | | L knee / R knee | 25 / 26 |
| L wrist / R wrist | 15 / 16 | | L ankle / R ankle | 27 / 28 |

## 3. Coordinate clean-up

1. **Mirror**: `x = 1 - x`, so the player's left is screen left.
2. **Square units**: `x *= videoWidth / videoHeight`, so x and y share a scale.
3. **Visibility gate**: landmark with `visibility < 0.5` is "unknown" for this frame; detectors
   that need it hold their previous state.
4. **Smoothing**: One Euro filter per landmark coordinate. Start values:
   `minCutoff = 1.5`, `beta = 0.02`, `dCutoff = 1.0`. Tune with the debug sliders.
   (Low lag on fast moves, steady when still.)

Derived per frame:
- `hipMid = avg(L_hip, R_hip)`, `shoulderMid = avg(L_sh, R_sh)`
- `torso = dist(shoulderMid, hipMid)`, `shoulderW = |L_sh.x - R_sh.x|`

## 4. Calibration (`Calibration.ts`)

Flow on the calibrate screen:

1. **Fit check** – require nose, both shoulders, both hips and both ankles visible for 1 s.
   If ankles missing → "Step back". If `torso` > 0.45 of frame height → "Step back".
   If brightness/visibility low → "Find more light / face the window".
2. **Stand still 3 s** – collect frames where motion is low; take the median of:
   `baseHipY`, `baseShoulderY`, `baseTorso`, `baseShoulderW`, `centreX = hipMid.x`.
3. **Guided moves** (optional in v1, useful for tuning): "step left", "step right", "jump",
   "duck". Record the peak values to auto-scale thresholds per player (e.g. if a player's
   comfortable step is small, lower the lane threshold).
4. **Drift**: while the player is in the centre lane and not jumping/ducking, move baselines
   toward the current value with a slow EMA (`alpha = 0.002` per frame). Handles a player
   who slowly creeps forward or back.

All thresholds below are in **body units** (multiples of `baseTorso` or `baseShoulderW`), so
they work at any distance and height.

## 5. Detectors (`detectors.ts`)

Each detector is a small state machine with enter/exit thresholds (hysteresis) and is pure:
`update(frame, t) → event | null`. That makes them unit-testable from recorded JSON.

### Jump
```
rise   = (baseHipY - hipMid.y) / baseTorso          // + is up
vy     = d(hipMid.y)/dt / baseTorso                 // body units per second, - is up
fire when: rise > 0.12 && vy < -0.8 && !refractory
           (if ankles visible: both ankles rose > 0.06 too)
refractory: 350 ms after fire
```
Fire on the rising edge, not the peak: saves ~80 ms of perceived latency.

### Duck
```
drop = (shoulderMid.y - baseShoulderY) / baseTorso   // + is down
enter when drop > 0.30 for ≥ 100 ms → duckStart
exit  when drop < 0.15                → duckEnd
```
Guard: if a jump fired in the last 400 ms, ignore (landing crouch is not a duck).

### Lane (position)
```
dx = (hipMid.x - centreX) / baseShoulderW
enter Left  at dx < -0.90, leave back to Centre at dx > -0.70
enter Right at dx >  0.90, leave back to Centre at dx <  0.70
emit "lane" only on change
```
Use hips, not shoulders, so leaning to look at the screen does not change lanes.

### Hands up hold
```
both wrists y < nose.y - 0.1·baseTorso, continuous for 1000 ms → handsUpHold (once)
expose progress 0..1 for the UI ring
```

### Tracking health
Emit `tracking { ok:false, reason }` when no person for > 300 ms, ankles hidden > 1 s, or the
player is too close. The game auto-pauses after 2 s of `ok:false`.

## 6. Keyboard provider (dev)

`KeyboardProvider` emits the same `MotionEvent`s: ← → lanes (absolute: hold for side lane,
release to centre, mimicking body position), ↑/Space jump, ↓ hold duck, Enter = handsUpHold.
Lets the whole game be built and tested on a laptop without standing up.

## 7. Record & replay

Debug menu → "Record 30 s" saves `{t, landmarks}` frames (no video) to a JSON download/copy.
These become `test/fixtures/` and let us tune thresholds offline:
`replay(fixture) → events[]` compared with hand-labelled expected events.

## 8. Debug overlay (`DebugOverlay.ts`)

Toggled by a 3-finger tap or `?debug` in the URL:
- small canvas with skeleton + lane boundaries + baseline lines
- FPS (render), pose Hz, inference ms (avg / p95), delegate (GPU/CPU)
- live `rise`, `drop`, `dx` values with threshold markers
- last 10 events with timestamps
- sliders for thresholds and One Euro params (values saved to localStorage)
