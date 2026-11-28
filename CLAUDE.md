# Funzone

Camera-driven motion mini-games (browser first). See README.md for running and docs/plan/ for design.

- Games read `MotionEvent`s from `src/platform/motion`, never raw landmarks.
- Gameplay randomness only through `src/platform/rng.ts` (seeded); never `Math.random()` in generators.
- Obstacle colour encodes the action: yellow = jump, teal = duck, red = dodge.
- Run `npm test` and `npm run typecheck` before committing.
- Three.js guidance lives in `.claude/skills/threejs-*`.
