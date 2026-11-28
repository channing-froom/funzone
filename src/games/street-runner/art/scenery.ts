import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createRng } from "../../../platform/rng";
import { TREES, make, makeBuilding, roadDecal } from "./props";

/**
 * Merge everything under `group` into one mesh per material, in the group's own space.
 * Props are already baked into a few meshes each; merging a whole stretch of street
 * turns hundreds of draw calls into a handful.
 */
export function mergeByMaterial(group: THREE.Object3D): THREE.Group {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const m = new THREE.Matrix4();
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.Material;
    const g = mesh.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    g.applyMatrix4(m.multiplyMatrices(inv, mesh.matrixWorld));
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat)!.push(g);
  });
  const out = new THREE.Group();
  for (const [mat, gs] of byMat) {
    // geometries under one material must share attributes; split by attribute set if not
    const sets = new Map<string, THREE.BufferGeometry[]>();
    for (const g of gs) {
      const key = Object.keys(g.attributes).sort().join();
      if (!sets.has(key)) sets.set(key, []);
      sets.get(key)!.push(g);
    }
    for (const list of sets.values()) {
      const merged = mergeGeometries(list);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      // the curved-world bend moves far geometry in the shader; don't let culling guess wrong
      mesh.frustumCulled = false;
      out.add(mesh);
    }
  }
  return out;
}

export interface Chunk {
  mesh: THREE.Object3D;
  /** Distance along the street where this chunk starts. */
  d: number;
}

export const CHUNK_LEN = 22;

/**
 * Build the roadside as merged chunks: shopfronts, lamps and planters on the left,
 * trees and planting on the right, and the odd manhole and crossing on the road.
 */
export function buildScenery(opts: { widen: number; roadW: number; chunks: number }): Chunk[] {
  const { widen, roadW, chunks } = opts;
  const span = CHUNK_LEN * chunks;
  const rng = createRng(1234);
  const groups = Array.from({ length: chunks }, () => new THREE.Group());
  const put = (obj: THREE.Object3D, x: number, d: number, ry = 0) => {
    const i = Math.min(chunks - 1, Math.floor(d / CHUNK_LEN));
    obj.position.set(x, 0, -(d - i * CHUNK_LEN));
    obj.rotation.y = ry;
    groups[i].add(obj);
  };

  let seed = 1;
  for (let d = 0; d < span;) {
    const w = Math.min(5 + rng.next() * 4, span - d);
    if (w < 2) break;
    const h = 5 + rng.next() * 9;
    put(makeBuilding(4, h, w - 0.3, rng.int(6), seed++), -8.4 - widen, d + w / 2);
    d += w;
  }
  for (let d = 6; d < span; d += 22) {
    put(make("lamp"), -3.75 - widen, d);
    put(make(rng.next() < 0.5 ? "planter" : "topiary"), -5.7 - widen, Math.min(span - 1, d + 8 + rng.next() * 6), Math.PI / 2);
    if (rng.next() < 0.6) put(make("lamp"), 3.75 + widen, d + 11, Math.PI);
  }
  for (let d = 0; d < span - 3; d += 5.5 + rng.next() * 3) {
    put(make(TREES[rng.int(TREES.length)]), 6.6 + widen + rng.next() * 1.6, d, rng.next() * 6.28);
    if (rng.next() < 0.6) put(make(TREES[rng.int(TREES.length)]), 10.5 + widen + rng.next() * 4, d + 2 + rng.next() * 2, rng.next() * 6.28);
    if (rng.next() < 0.5) put(make(TREES[rng.int(TREES.length)]), 16 + widen + rng.next() * 10, d + rng.next() * 3, rng.next() * 6.28);
  }
  for (let d = 1; d < span - 2; d += 2.2 + rng.next() * 2.4) {
    put(make((["bush", "grass", "flowers", "grass", "bush"] as const)[rng.int(5)]), 3.9 + widen + rng.next() * 1.6, d, rng.next() * 6.28);
  }
  // road furniture
  for (let i = 0; i < chunks; i++) {
    const base = i * CHUNK_LEN;
    if (rng.next() < 0.7) put(roadDecal("manhole", 0), (rng.int(3) - 1) * 2.6 + 1.3 * (rng.next() < 0.5 ? 1 : -1), base + 3 + rng.next() * 15);
    if (i % 3 === 1) put(roadDecal("crossing", roadW), 0, base + 11);
  }

  return groups.map((g, i) => {
    const mesh = mergeByMaterial(g);
    return { mesh, d: i * CHUNK_LEN };
  });
}

/** Tileable ground textures drawn on a canvas from a seed. */
export function groundTexture(kind: "asphalt" | "paving" | "grass", repeatX: number, repeatY: number): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const rng = createRng(kind === "asphalt" ? 11 : kind === "paving" ? 12 : 13);
  const base = { asphalt: "#5B6573", paving: "#D3D8DF", grass: "#7DBB62" }[kind];
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  const speck = (n: number, light: string, dark: string, r: number) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = rng.next() < 0.5 ? light : dark;
      const x = rng.next() * S, y = rng.next() * S, rr = r * (0.5 + rng.next());
      g.fillRect(x, y, rr, rr);
    }
  };
  if (kind === "asphalt") {
    speck(2600, "rgba(255,255,255,0.06)", "rgba(0,0,0,0.08)", 2);
    g.strokeStyle = "rgba(30,36,44,0.35)";
    g.lineWidth = 1.5;
    for (let k = 0; k < 3; k++) { // hairline cracks
      let x = rng.next() * S, y = rng.next() * S;
      g.beginPath(); g.moveTo(x, y);
      for (let i = 0; i < 6; i++) { x += (rng.next() - 0.5) * 30; y += rng.next() * 18; g.lineTo(x, y); }
      g.stroke();
    }
  } else if (kind === "paving") {
    speck(900, "rgba(255,255,255,0.12)", "rgba(0,0,0,0.05)", 2);
    g.strokeStyle = "rgba(120,128,140,0.55)";
    g.lineWidth = 2;
    for (let y = 0; y <= S; y += S / 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
    for (let x = 0; x <= S; x += S / 2) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, S); g.stroke(); }
  } else {
    speck(3000, "rgba(170,220,120,0.18)", "rgba(40,90,40,0.12)", 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 4;
  return t;
}
