# Setting up a Blender MCP (on your own computer)

A Blender MCP lets Claude drive a running copy of Blender: build low-poly props with Python,
inspect the scene, and export GLB files for the game. It has to run where Blender runs, so it
can't be installed from a cloud session. Pick one of the two options below.

> Work on a copy of your .blend file. Both servers run Python that can change or delete scene data.

## Option A · Blender Lab MCP server (official)

1. Install **Blender 5.1 or newer**.
2. Download the Lab add-on from <https://www.blender.org/lab/mcp-server/> and install it in
   Blender (Edit → Preferences → Add-ons → Install from Disk), then enable it and start the
   server from its panel.
3. In Claude (desktop or claude.ai), add the **Blender** connector from the connector directory,
   or follow the add-on's instructions for Claude Code.

## Option B · MCP for Blender (community, `ahujasid/blender-mcp`)

1. Install Blender and [uv](https://docs.astral.sh/uv/).
2. Download `addon.py` from <https://github.com/ahujasid/blender-mcp>, install it in Blender
   (Edit → Preferences → Add-ons → Install from Disk) and enable "Blender MCP".
3. In Blender's 3D view, press N → **BlenderMCP** tab → **Connect to Claude**.
4. Add the server to Claude Code from this repo folder:
   ```bash
   claude mcp add blender -- uvx blender-mcp
   ```
5. Optional: turn off its telemetry (see the repo README, `disable_telemetry`).
   It can also search and import CC0 models from Poly Haven and Poly Pizza.

## Exporting for the game

- File → Export → glTF 2.0 (.glb), "Apply Modifiers" on, flat colours or one shared atlas.
- Then optimise: `npx gltf-transform optimize in.glb public/models/out.glb --compress meshopt`
- Load with `GLTFLoader` + `MeshoptDecoder` (see `.claude/skills/threejs-loaders`).
