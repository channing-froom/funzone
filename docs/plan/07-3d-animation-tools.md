# 07 · 3D modelling and animation: skills, plugins and tools

Researched 28 Nov 2026. Licences were checked from each repo's LICENSE file (raw GitHub) and
npm versions/dates from the npm registry. GitHub star counts and last-commit dates could not be
read from this session (no linked GitHub account), so "maintenance" below uses the latest npm
release or what the README states.

## What the project actually needs

Street Runner is low-poly, runs on phones, and ships static files. So the useful tools are the
ones that help produce **small, consistent glTF/GLB assets**: one runner character with a few
animations (run, jump, slide, stumble), a kit of street pieces (lane tiles, barriers, cones,
cars, coins, buildings), and later an avatar that can mirror the player's pose. Anything that
produces heavy, photoreal or inconsistent models is a poor fit.

## Ranked shortlist

| # | Tool | Kind | Licence | Maintenance | Why it helps here |
|---|---|---|---|---|---|
| 1 | [CloudAI-X/threejs-skills](https://github.com/CloudAI-X/threejs-skills) | Claude Code skills (13 SKILL.md) | MIT | Targets three r186 + gltf-transform 4.5 | Stops Claude writing outdated three.js (r160→r186 API renames). Has `threejs-animation`, `threejs-loaders`, `threejs-asset-pipeline`. Small, focused, no API keys. Install first. |
| 2 | Blender MCP (two options, below) | MCP server + Blender add-on | MIT (community) / Blender Lab (licence not stated) | Both active in 2026 | Lets Claude drive Blender: build low-poly props with Python, set up the street kit, rig, export GLB. The biggest step up for "AI does the modelling". |
| 3 | [glTF-Transform](https://github.com/donmccurdy/glTF-Transform) (`@gltf-transform/cli`) | CLI/library | MIT | v4.5.1, Sep 2026 | One command to dedupe, weld, quantise and meshopt-compress every GLB. Keeps the phone download small. Scriptable in the Vite build. |
| 4 | [Quaternius](https://quaternius.com) / [KayKit](https://kaylousberg.itch.io/kaykit) / [Kenney](https://kenney.nl) asset packs | CC0 assets | CC0 | Ongoing | Ready-made, matching low-poly characters with run/jump animations and city kits. Fastest route from grey boxes to "looks like a game". Free to ship, no credit needed. |
| 5 | [Mesh2Motion](https://github.com/scottpetrovic/mesh2motion-app) | Web app (Mixamo-style auto-rig + animation library) | Open source; confirm licence in repo | Active (2025–2026 releases) | Rig a custom low-poly runner in the browser and export GLB with many animations at once. Human library comes from Quaternius, so it matches #4. |
| 6 | [@pixiv/three-vrm](https://github.com/pixiv/three-vrm) + [Kalidokit](https://github.com/yeemachine/kalidokit) | three.js libraries | MIT / MIT | three-vrm v3.6.0 Nov 2026; Kalidokit last release May 2022 | Pose-to-avatar: turn MediaPipe landmarks into bone rotations on a humanoid. For the later "avatars" milestone and calibration screen, not iteration 1. Kalidokit is unmaintained, so treat it as reference code to copy the solver maths from. |
| 7 | [majidmanzarpour/threejs-game-skills](https://github.com/majidmanzarpour/threejs-game-skills) or its bundle [Game Forge](https://github.com/efeislekel/game-forge-claude-skill) | Claude Code skill packs | MIT / MIT + Apache-2.0 | Active 2026 | Broader game skills: game feel, procgen, VFX, mobile QA with Playwright. Useful later for polish. Overlaps with #1; pick one pack to avoid skills competing. |
| 8 | [GameRig](https://github.com/Arminando/GameRig) | Blender add-on (Rigify feature set) | MIT | Supports Blender 4.5 LTS and 5.0 | If you rig your own character in Blender: gives a clean, single-hierarchy deform skeleton that exports to glTF without Rigify's extra bones. |
| 9 | [BuildingNodes](https://github.com/Durman/BuildingNodes) | Blender add-on | No LICENSE file found | Older (Blender 3.0+) | Procedural buildings from panels. Nice for a varied street skyline, but you could get the same with a Blender MCP Python script or a CC0 city kit. Optional. |
| 10 | AI mesh generators (Meshy, Tripo, Hunyuan3D, Rodin) via [Meshy MCP](https://github.com/meshy-dev/meshy-mcp-server) or Blender MCP's `generate_3d` | MCP + paid APIs | MCP code MIT; output terms per service | Active | One-off hero props from a prompt. Output is usually too dense and stylistically inconsistent for a low-poly set, and costs credits. Last resort. |

### The two Blender MCP options

- **Blender Lab MCP server** (from Blender's own Lab, announced April 2026, in the Claude
  connector directory as "Blender", Anthropic verified). Needs Blender 5.1+ and the Lab add-on
  from [blender.org/lab/mcp-server](https://www.blender.org/lab/mcp-server/). Focus: natural
  language access to Blender's Python API and docs. Official, so the safer long-term bet.
- **[MCP for Blender](https://github.com/ahujasid/blender-mcp)** (community, formerly
  `blender-mcp`, MIT, very popular). One-command setup for Claude Code / Desktop. Tools include
  `execute_blender_code`, scene inspection, viewport screenshots, and `search_assets`/`import_asset`
  for **Poly Haven (CC0)** and **Poly Pizza (low-poly models)**, plus paid AI generators. Has
  telemetry (can be disabled with `disable_telemetry`).

Both run Python inside a live Blender on **your computer**, so they need Blender installed
locally; they cannot run in a cloud session. Both warn that generated code can change or delete
scene data, so work on a copy of the .blend file.

## Suggested pipeline for Street Runner

1. **Iteration 1 (now):** grey boxes as planned. Install `threejs-skills` (#1) in the repo's
   `.claude/skills/` so code stays current.
2. **First art pass:** pick one CC0 family (Quaternius or KayKit) for the runner and street kit
   so everything matches. Run every GLB through `gltf-transform optimize --compress meshopt`
   in a `scripts/assets.ts` step. Load with `GLTFLoader` + `MeshoptDecoder`, use
   `AnimationMixer` crossfades for run → jump → slide, and `InstancedMesh` for coins/cones.
3. **Custom pieces:** use a Blender MCP to generate missing props in the same palette (flat
   colours, one shared material atlas), exporting via Blender's built-in glTF exporter.
4. **Custom character (optional):** model or generate a mesh, rig it in Mesh2Motion (or Blender
   with GameRig), export GLB with the animation set.
5. **Later, avatars:** `@pixiv/three-vrm` + a Kalidokit-style solver to mirror the player's pose
   on the calibration screen and in multiplayer.

## Inspiration from outside three.js

- **Blender Geometry Nodes** procedural kits: the same seeded, rule-based thinking as
  04-procgen.md, but for meshes. A Blender MCP can build a "street segment" node group and bake
  variations to GLB.
- **Godot/Unity runner templates** use the same tricks worth copying: world moves, player stays
  at the origin; object pools; a small set of modular tiles that snap on a fixed grid.
- **awesome-gamedev-agent-skills** ([repo](https://github.com/gamedev-skills/awesome-gamedev-agent-skills),
  Apache-2.0, 79 skills across 12 engines) has an art-direction workflow that locks a visual
  target and checks assets in-game, a good model for keeping AI-made assets consistent.

## Not recommended

- `gltfjsx`: React-only output; this project has no React (last release Nov 2024).
- Paid Blender add-ons (Auto-Rig Pro, building generators on Superhive): good tools, but the free
  options above cover this scope.
