# Funzone

A collection of camera-driven motion mini-games for phones and tablets. Prop the device up,
step back, and the front camera reads your body: jump, duck and sidestep to play. All body
tracking runs on the device; camera frames are never stored or sent anywhere.

**Game 01 · Street Runner** (working title): an endless three-lane street. Yellow obstacles are
low (jump), teal ones are high (duck), red ones fill the lane (step into another lane). Each lane
has its own obstacle mix, and every run is a new procedurally generated street.

Stack: Vite + TypeScript + Three.js + MediaPipe Pose Landmarker (`@mediapipe/tasks-vision`).

## Run it

```bash
npm install        # also copies the MediaPipe wasm and downloads the pose model into public/
npm run dev        # Vite on port 5173, listening on all interfaces
```

Open http://localhost:5173 on the computer. Use **Play with keys / swipes** to try the game
without a camera:

| Action | Keyboard | Phone (touch mode) |
|---|---|---|
| Change lane | tap ← / → (one lane per tap, it stays) | swipe left / right |
| Jump | ↑, W or Space | swipe up |
| Duck | hold ↓ or S | swipe down |
| Start / pause | Enter or P | two-finger tap |
| Debug panel | `` ` `` (backtick) | three-finger tap |

## Test on your phone with VS Code port forwarding

The camera only works on **HTTPS** (or `localhost`), so the phone needs the forwarded HTTPS URL.

1. Run `npm run dev` in the VS Code terminal.
2. Open the **Ports** panel (View → Open View → Ports). Port 5173 is usually forwarded
   automatically; if not, click **Forward a Port** and enter `5173`.
3. Right-click the port → **Port Visibility → Public** (otherwise the phone must sign in to
   GitHub to open it).
4. Copy the forwarded address (`https://xxxx-5173.<region>.devtunnels.ms`) and open it on the
   phone. Add `?debug` to the end to see FPS, inference time and live detector values.
5. Tap **Play with camera**, allow the camera, turn the phone sideways, stand it up at about
   waist height and step back 2 to 3 m.

`vite.config.ts` already sets `server.host: true` and `allowedHosts: true`, so Vite accepts the
tunnel host name. If hot reload doesn't reconnect through the tunnel, just refresh the page.

Other ways to get HTTPS on a phone (Cloudflare tunnel, local certificate, static hosting) are in
[docs/plan/05-mobile-testing.md](docs/plan/05-mobile-testing.md), together with a 12-step
phone test script.

## How a camera session works

1. **Calibrate**: stand in the middle with arms by your sides for 2.5 s. The game records your
   standing hip and shoulder height, torso length and centre position. If your feet don't fit
   in the picture, tick "Small room".
2. **Ready**: raise both hands above your head and hold for one second to start.
3. **Play**: take a sidestep left or right to move one lane; you stay in that lane until you
   step again. Hop to jump, squat or bend to duck. Both hands up again pauses.
4. Running into something knocks you down and your speed drops back to the start of the
   current stage, then builds up again with time and coins. Coins above head height need a
   jump. Three hits and the run ends; every 50 coins wins back a lost life.
   Score = metres + 10 × coins, plus power-up bonuses.
5. **Power-ups** float over the open lane every 320 m or so (the first after 160 m).
   Blue **Boost** runs 10 s at 1.6× speed: you smash through anything, the street ahead turns
   into a coin line, and metres and coins count double. Violet **Smash** lasts 8 s: run into
   anything to knock it away for +25. A second token while one is running makes it last longer.
6. **Game over** shows your workout: jumps, slides, sidesteps, active time and a rough kcal
   estimate (about 8 METs for a 70 kg adult).

**Run length**: pick Endless (three lives; hits in the first 30 s are free) or a 3, 5 or 10 minute
workout on the start screen. A workout runs a warm-up, 40 s hard / 20 s easy intervals (the easy
ones are slower coin rows) and a cool-down; hits cost 50 points and a stumble instead of a life.
Clear a jump near the top of the arc, or start a slide just in time, for a **Perfect** (+5); five
in a row double your coins for 10 s. Set pieces mix things up: scaffolding tunnels (stay low),
runs of four fences (keep jumping) and zigzags through barriers (quick sidesteps).

**Run in place** with the camera on and the street follows your effort: high knees (about 160
steps a minute) push you past the stage's normal pace, standing still eases you down to 0.8×. A
small bar in the top pill shows it. **Gold rings** float above head height: raise a hand to grab
one (worth 3 coins). With keys, hold E to reach and press F to punch (a tap on touch screens).

**Power-up tokens charge with exercise** before they fire: Boost needs 6 s of high knees (or 4
jumps without the camera seeing your knees), Smash needs 4 squats (slides of half a second or
more). Each run has **three missions** (from the seed, so "Same street again" keeps them); each
one done raises the score multiplier by 0.5. A **voice coach** (browser speech, follows the sound
setting, can be switched off on the start screen) calls the intervals, power-ups and missions,
and says "Knees up!" when your pace drops in a hard stretch. The game-over card shows this
week's workouts, minutes, kcal and your day streak (kept on the device).

Jumps are long and floaty (about a second in the air) and a slide always lasts at least 0.9 s,
so a clean move clears anything. Obstacles are things you'd find on a street: roadworks fences,
puddles, speed bumps and sign boards (yellow, jump); scaffolding, hanging signs and height
barriers (teal, duck); cars, barriers, skips and crates (red, step aside).

The first three obstacles are always one yellow, one teal and one red, with an on-screen hint
the first time each colour appears. Pick Kip or Juno on the start screen. Add `?hq` to the URL
to keep full resolution (the game otherwise lowers it if frames run slow).

All thresholds are in body units (multiples of your torso length / shoulder width), so they work
for any height and distance. Tune them in `src/platform/motion/thresholds.ts`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server (LAN + tunnel friendly) |
| `npm test` | Vitest: generator fairness over 1,000 seeds, detector and calibration tests |
| `npm run typecheck` | TypeScript, no emit |
| `npm run build` | Typecheck + production build to `dist/` |
| `npm run preview` | Serve the production build on port 4173 |
| `npm run setup:assets` | Re-copy wasm / re-download the pose model |

## Project layout

```
src/
  main.ts                      entry
  app/                         screens, state machine, HUD, sound, best score
  platform/                    shared by every game in the collection
    camera.ts                  front camera (getUserMedia)
    pose/                      PoseProvider interface + MediaPipe implementation
    motion/                    One Euro smoothing, calibration, detectors, keyboard/touch fallback
    debug/                     debug panel and skeleton drawing
    rng.ts                     seeded RNG (mulberry32) + daily seed
  games/street-runner/         Game 01
    config.ts                  obstacle kinds, lane pools, tuning values
    difficulty.ts              speed / reaction / density curve
    generator.ts               procedural rows with fairness rules R1–R6, R8
    Runner.ts  collision.ts    movement and hit checks
    World.ts                   Three.js scene (grey-box meshes, pooled)
    Game.ts                    run state, scoring, track items
test/                          Vitest specs
docs/plan/                     planning scratch pads (architecture, pose layer, procgen, testing, tools)
docs/artifacts/                platform concept and Game 01 spec pages (open in a browser)
.claude/skills/                three.js skills for Claude Code (from CloudAI-X/threejs-skills, MIT)
```

## Tools for the art pass

- **three.js skills** for Claude Code are installed in `.claude/skills/` so code follows the
  current three.js API.
- **glTF-Transform** is a dev dependency. Optimise any GLB before adding it:
  `npx gltf-transform optimize in.glb public/models/out.glb --compress meshopt`
- **Blender MCP** needs Blender running on your own computer; see
  [docs/blender-mcp.md](docs/blender-mcp.md).
- Research and the recommended asset pipeline: [docs/plan/07-3d-animation-tools.md](docs/plan/07-3d-animation-tools.md).
