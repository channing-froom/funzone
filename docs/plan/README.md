# Street Runner – browser build plan (iteration 1)

Working title. Collection name: `COLLECTION_NAME` (TBD).

Goal of iteration 1: a phone or tablet opens a URL in the browser, grants camera access,
calibrates one player, and plays an endless three-lane runner controlled by jump / duck /
sidestep. Graphics are grey-box simple. Everything runs on the device.

Design references (published artifacts):
- Platform concept: https://claude.ai/artifact/2wQ6dTUfgekjFMpZ14MK2t
- Game 01 spec: https://claude.ai/artifact/ME5FaYJZKdwG3k994Grymh

## Scratch pads

| File | What it covers |
|---|---|
| [01-architecture.md](01-architecture.md) | Stack, folder layout, data flow, module contracts |
| [02-pose-layer.md](02-pose-layer.md) | Camera, MediaPipe Pose Landmarker, smoothing, calibration, gesture detection |
| [03-game-loop.md](03-game-loop.md) | Game states, fixed-step loop, Three.js scene, runner physics, collisions |
| [04-procgen.md](04-procgen.md) | Seeded RNG, row generator, fairness rules, difficulty curve |
| [05-mobile-testing.md](05-mobile-testing.md) | Serving over HTTPS, getting it on a phone, debugging, first test script |
| [06-milestones.md](06-milestones.md) | Build order, done-criteria per milestone |
| [07-3d-animation-tools.md](07-3d-animation-tools.md) | Ranked shortlist of 3D/animation skills, Blender MCPs, asset packs and pipeline |

## Scope for iteration 1

In:
- Single player, front camera, landscape.
- Jump, duck, lane by position (step left/right), both-hands-up to start/pause.
- Procedural street with the 3 lane pools and fairness rules R1–R6.
- Score (distance + coins), 3 lives, game over screen, local best score.
- Debug overlay: skeleton, FPS, inference ms, current gesture states, thresholds.
- Keyboard fallback (arrows / space / down) for desktop dev.

Out (later iterations):
- Two players, set pieces (R7), long obstacles (R9), themes, sound design, avatars,
  run-in-place boost, lean mode, PWA install, native wrapper.

## Decisions taken

- Browser first: Vite + TypeScript + Three.js + `@mediapipe/tasks-vision`.
- No backend. Static files only. No camera frames ever leave the device.
- Games read motion **events**, never raw landmarks (keeps the pose engine swappable).

## Open questions for Channing

1. Which repo host and static hosting do you want (GitHub + Netlify/Vercel/GitHub Pages/Cloudflare Pages)?
2. Test devices: which phone(s) and tablet, iOS or Android, and roughly how old?
3. TypeScript OK, or plain JavaScript?
