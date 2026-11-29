# 04 · Procedural generation

Port of the rules in the Game 01 spec (R1–R9). Iteration 1 implements R1–R6 and R8.

## RNG (`platform/rng.ts`)

```ts
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return {
    next,
    int: (n: number) => Math.floor(next() * n),
    range: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pickWeighted<T>(items: [T, number][]) { /* sum weights, walk */ },
  };
}
export const dailySeed = (d = new Date()) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
```

One RNG instance per run. **Never** call `Math.random()` in gameplay code (breaks R1).
Visual-only randomness (building colours) uses a second RNG derived from the seed so that
art changes never shift the obstacle sequence.

## Data model

```ts
type Action = "jump" | "duck" | "dodge";
type Kind = "fence" | "puddle" | "bump" | "board" | "scaffold" | "sign" | "heightbar"
          | "car" | "barrier" | "skip" | "crates";
interface Slot { kind: Kind; action: Action } // or null = empty
interface Row  { slots: [Slot|null, Slot|null, Slot|null]; gapAfter: number; route: -1|0|1; coins: boolean[] }
```

## Lane pools (`config.ts`)

| Lane | Pool (weight) |
|---|---|
| Left · pavement (duck-heavy) | scaffold 22, sign 18, board(jump) 20, crates(dodge) 10 |
| Centre · road (dodge-heavy) | car 22, barrier 15, bump(jump) 20, sign(duck) 5 |
| Right · park (jump-heavy) | fence 25, puddle 20, heightbar(duck) 15, skip(dodge) 10 |

## Difficulty (`difficulty.ts`)

Piecewise linear over run time `t` (s):

| Stage | t | speed m/s | reaction s | density (chance a slot is filled) |
|---|---|---|---|---|
| Warm-up | 0–30 | 6 | 1.10 | 0.45, max 1 filled slot per row |
| Jog | 30–90 | 6→9 | 1.10→0.90 | 0.58 |
| Run | 90–150 | 9→12 | 0.90→0.75 | 0.68 |
| Sprint | 150+ | 12→14 | 0.75→0.65 | 0.76 |

## Row generation (`generator.ts`)

```
nextRow(state):
  d = difficultyAt(state.t)
  if state.sinceRest >= state.restAt:                 # R6 breather
      emit 2–3 empty rows with a coin arc; reset; return
  for lane in [L, C, R]:
      slot = rng.next() < d.density ? pickWeighted(POOL[lane]) : null
  if warm-up and >1 filled: keep one at random       # one-lane-at-a-time intro
  if all three slots are dodge: clear one at random   # R2
  enforce streak: if every action in row == last action and streak >= 3: clear those slots   # R5
  safe = lanes whose slot is null or not dodge
  if no safe lane within 1 of state.lastSafe:         # R3
      clear the lane adjacent to lastSafe (toward centre)
  route = best reachable safe lane (prefer empty, then closest)
  coins = put coins along route for this row          # R8
  gap = d.speed * d.reaction                          # R4 (metres to next action row)
  if prev route action == "duck" and this route action == "jump": gap += d.speed * 0.3   # R5 combo
  state.lastSafe = route; state.sinceRest++
```

- Rows are generated ~6 s ahead of the runner (`speed × 6` metres) and recycled after they
  pass behind the camera.
- `gap` is converted into filler: empty rows inserted between action rows. Minimum spacing
  is never less than one `ROW_LEN`.
- R3 when the gap is long: if `gap ≥ 2 × laneChangeDistance` the route may jump two lanes.

## Invariants (generator.test.ts)

Run 10,000 seeds × 3 minutes of rows and assert:
1. No row has three dodge slots.
2. Every consecutive pair of action rows has a reachable route (|Δlane| ≤ 1, or 2 with a long gap).
3. No action repeats more than 3 times along the route.
4. Spacing between action rows ≥ `speed × reaction` for the current stage.
5. Same seed → byte-identical row sequence.

A small "bot" that always follows `route` with perfect timing must survive every seed. If
the bot dies, the generator has a bug.

## Later (iteration 2+)

- R7 set pieces: JSON patterns (`zigzag`, `awningTunnel`, `hurdleStairs`) with random mirror and timing.
- R9 long obstacles (bus = 2 rows).
- Themes every 600 m: swap colours/meshes only, never pools.
