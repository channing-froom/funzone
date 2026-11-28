# 06 · Milestones (iteration 1)

Each milestone ends with something you can open on a phone.

| # | Milestone | Done when |
|---|---|---|
| M0 | **Scaffold** – Vite + TS + three + tasks-vision, folders from 01-architecture, lint, Vitest, deploy pipeline (static host) | Empty spinning cube loads over HTTPS on a phone |
| M1 | **Motion lab** – camera, MediaPipe provider, mirror + One Euro, skeleton debug overlay | Phone shows live skeleton; debug shows FPS / inference ms |
| M2 | **Calibration + detectors** – fit check, 3 s baseline, jump/duck/lane/handsUp, record & replay, unit tests on fixtures | Test script steps 3–9 pass on one phone |
| M3 | **Runner sandbox** – three.js street (recycled tiles), runner with lane slide/jump/duck, keyboard provider | Runner responds to body and keys with no obstacles |
| M4 | **Generator** – RNG, pools, difficulty, rules R1–R6 + R8, invariant tests + bot | 10k-seed tests green; rows scroll toward runner |
| M5 | **Game rules** – collisions, lives, ghost, coins, score, HUD, game over, best score, pause | Full playable run on the phone |
| M6 | **Phone test** – run 05-mobile-testing script on 1–2 devices, tune thresholds, collect fixtures | Results table filled in; list of fixes for iteration 2 |

Rough size: M0–M2 are the risky part (camera + detection feel). M3–M5 are standard game work.

## What I need from Channing to start M0

- The repo / directories (and whether it's on GitHub so I can push branches).
- Preferred static host (or "pick one") for the phone test link.
- Test devices (model + iOS/Android).
