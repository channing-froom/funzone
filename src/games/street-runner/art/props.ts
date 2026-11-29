// @ts-nocheck
/**
 * Street Runner props: obstacles, coins, trees, low plants, street furniture and buildings.
 * Ported from the design sheet, so type checking is off here. Obstacle colour encodes the
 * action: yellow = jump, teal = duck, red = dodge. Scenery never uses those three colours.
 */
import { THREE, PI, C as INK, hullGeo, outlineMat, rbox, sph, cap, cyl, cone, tor, G, M, shade, loft, tuft, mergeVertices, bake, instance } from "./kit";

const C = {
  ...INK, jump: "#FFC21A", duck: "#19B3B8", dodge: "#E5484D", stripe: "#22262E",
  post: "#7A8596", wood: "#8B5A33", woodDark: "#6A4226", leaf: "#6CC04A", leafDark: "#4CA23F",
  water: "#4FB3E8", glass: "#BFE3F2", metal: "#B9C2CF", gold: "#FFB627", goldLight: "#FFE07A", concrete: "#C9CED6",
};
export const STREET = { road: "#5B6573", pavement: "#D3D8DF", verge: "#8CC66B", park: "#7DBB62", plaza: "#BFC6CF", kerb: C.concrete, line: "#F5F3EE", sky: "#BFDCEB" };

function hullOnly(geo, o = {}) { const h = new THREE.Mesh(hullGeo(geo), outlineMat); if (o.p) h.position.set(...o.p); if (o.r) h.rotation.set(...o.r); return h; }
function extrudeX(shape, depth, bevel = 0.03) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 12 });
  g.translate(0, 0, -depth / 2); g.rotateY(PI / 2); return g;
}
function stripeBand(len, n, r, h, yellow, dark) { /* across X */
  const g = G(), seg = len / n;
  for (let i = 0; i < n; i++) g.add(M(cyl(r, r, seg, 18, 1), i % 2 ? dark : yellow, { r: [0, 0, PI / 2], p: [-len / 2 + seg * (i + 0.5), 0, 0], outline: false }));
  return g;
}
function wobbleShape(rx, rz, k) {
  const s = new THREE.Shape(), n = 48;
  for (let i = 0; i <= n; i++) { const a = (i / n) * PI * 2, r = 1 + k * Math.sin(3 * a + 0.6) + k * 0.6 * Math.cos(5 * a); const x = Math.cos(a) * rx * r, y = Math.sin(a) * rz * r; i ? s.lineTo(x, y) : s.moveTo(x, y); }
  return s;
}
/* Natural foliage: lumpy leaf clumps from noise-displaced spheres, hung on branching trunks. */
const nz = (x, y, z, s) => Math.sin(x * 2.1 + s) * Math.sin(y * 2.7 + s * 1.3) * Math.sin(z * 2.3 + s * 0.7) + 0.55 * Math.sin(x * 5.3 + s * 2.1) * Math.sin(y * 4.7 + s) * Math.sin(z * 5.9 + s * 1.7) + 0.3 * Math.sin(x * 11 + s) * Math.sin(y * 9 + s * 3) * Math.sin(z * 10 + s * 2);
const BLOBS = [];
function clumpGeo(seed) {
  if (!BLOBS[seed]) {
    let g = new THREE.IcosahedronGeometry(1, 3); const pa = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).normalize(); const d = 1 + 0.2 * nz(v.x, v.y, v.z, seed * 3.1 + 1); v.multiplyScalar(d); if (v.y < -0.45) v.y = -0.45 + (v.y + 0.45) * 0.45; pa.setXYZ(i, v.x, v.y, v.z); }
    g.deleteAttribute("normal"); g.deleteAttribute("uv"); g = mergeVertices(g, 1e-4); g.computeVertexNormals(); BLOBS[seed] = g;
  }
  return BLOBS[seed];
}
const clump = (x, y, z, r, col, seed, sy = 0.82, ry = 0) => M(clumpGeo(seed % 6), col, { p: [x, y, z], s: [r, r * sy, r], r: [0, ry || seed * 1.7, 0] });
function limbTo(a, b, r0, r1, col) {
  const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), d = Bv.clone().sub(A), L = d.length();
  const m = M(loft([[-r0 * 0.5, r0 * 0.7, r0 * 0.7], [0, r0, r0], [L * 0.5, (r0 + r1) / 2, (r0 + r1) / 2, L * 0.04], [L, r1, r1], [L + r1, r1 * 0.3, r1 * 0.3]], 10, 3), col);
  m.position.copy(A); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return m;
}
function leafyTree(g, { trunk, bark, limbs, leaves, tones }) {
  g.add(M(loft(trunk, 14), bark));
  for (const [a, b, r0, r1] of limbs) g.add(limbTo(a, b, r0, r1, bark));
  leaves.forEach(([x, y, z, r, t, sy], i) => g.add(clump(x, y, z, r, tones[t], i + 1, sy || 0.82)));
  return g;
}
function pineTier(r, h, seed) {
  let g = new THREE.ConeGeometry(r, h, 22, 4, true); const pa = g.attributes.position;
  for (let i = 0; i < pa.count; i++) { const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), a = Math.atan2(z, x), t = (h / 2 - y) / h; const k = 1 + (0.2 * Math.sin(a * 7 + seed) + 0.1 * Math.sin(a * 13 + seed * 2)) * t; pa.setXYZ(i, x * k, y - h * 0.22 * t * t * (1 + 0.5 * Math.sin(a * 5 + seed * 1.3)), z * k); }
  g.deleteAttribute("normal"); g.deleteAttribute("uv"); g = mergeVertices(g, 1e-4); g.computeVertexNormals(); return g;
}
const LEAF = ["#3F8F3C", "#5DB54A", "#86CC55"];
const PROP = {
  fence() {
    /* Low roadworks barrier: yellow board with black chevrons on two splayed feet. */
    const g = G();
    for (const s of [1, -1]) {
      g.add(M(rbox(0.09, 0.6, 0.09, 0.03), C.post, { p: [s * 0.78, 0.3, 0] }));
      for (const t of [1, -1]) g.add(M(rbox(0.08, 0.06, 0.34, 0.02), C.stripe, { p: [s * 0.78, 0.03, t * 0.12], r: [t * 0.35, 0, 0] }));
      g.add(M(cyl(0.035, 0.035, 0.08, 10), C.stripe, { p: [s * 0.78, 0.64, 0] }));
    }
    g.add(M(rbox(1.7, 0.26, 0.07, 0.03), C.jump, { p: [0, 0.46, 0] }));
    g.add(M(rbox(1.7, 0.1, 0.06, 0.02), C.jump, { p: [0, 0.16, 0] }));
    for (let i = 0; i < 5; i++) for (const z of [0.038, -0.038]) {
      const x = -0.64 + i * 0.32;
      // sideways chevrons, like a real roadworks board
      g.add(M(rbox(0.06, 0.15, 0.01, 0.005), C.stripe, { p: [x, 0.5, z], r: [0, 0, 0.8], outline: false }));
      g.add(M(rbox(0.06, 0.15, 0.01, 0.005), C.stripe, { p: [x, 0.42, z], r: [0, 0, -0.8], outline: false }));
    }
    g.add(M(sph(0.06, 14, 10), "#FF8A3D", { emissive: "#7A2A00", p: [0.78, 0.72, 0] }));
    return g;
  },
  puddle() {
    const g = G();
    const water = new THREE.ExtrudeGeometry(wobbleShape(0.72, 0.62, 0.06), { depth: 0.015, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.02, bevelSegments: 2 });
    g.add(M(water, C.water, { r: [-PI / 2, 0, 0], p: [0, 0.012, 0] }));
    g.add(M(new THREE.CircleGeometry(0.1, 16), "#E9F7FF", { basic: true, r: [-PI / 2, 0, 0], p: [-0.25, 0.045, -0.12], s: [1.6, 0.6, 1], outline: false }));
    g.add(M(new THREE.CircleGeometry(0.06, 16), "#E9F7FF", { basic: true, r: [-PI / 2, 0, 0], p: [0.2, 0.045, 0.18], s: [1.5, 0.6, 1], outline: false }));
    g.add(M(tor(0.86, 0.04, 48, 8), C.jump, { r: [PI / 2, 0, 0], p: [0, 0.03, 0] }));
    const cn = G(); cn.position.set(0.7, 0, 0.55); g.add(cn);
    cn.add(M(rbox(0.3, 0.04, 0.3, 0.015), C.stripe, { p: [0, 0.02, 0] }));
    cn.add(M(cone(0.12, 0.34, 16), C.jump, { p: [0, 0.2, 0] }));
    cn.add(M(cyl(0.062, 0.078, 0.06, 16), C.white, { p: [0, 0.2, 0], outline: false }));
    return g;
  },
  bump() {
    const g = G();
    const geo = new THREE.CylinderGeometry(0.4, 0.4, 1.7, 24, 1, false, 0, PI);
    g.add(hullOnly(geo, { r: [0, 0, PI / 2] }));
    const n = 7, seg = 1.7 / n;
    for (let i = 0; i < n; i++) g.add(M(new THREE.CylinderGeometry(0.4, 0.4, seg, 24, 1, false, 0, PI), i % 2 ? C.stripe : C.jump, { r: [0, 0, PI / 2], p: [-0.85 + seg * (i + 0.5), 0, 0], outline: false }));
    g.scale.set(1, 0.95, 1);
    return g;
  },
  board() {
    const g = G();
    for (const s of [1, -1]) {
      const pnl = G(); pnl.position.set(0, 0.37, s * 0.11); pnl.rotation.x = s * -0.26; g.add(pnl);
      pnl.add(M(rbox(0.9, 0.76, 0.05, 0.03), C.jump));
      pnl.add(M(rbox(0.68, 0.5, 0.02, 0.01), "#2A3A34", { p: [0, 0.02, s * 0.03], outline: false }));
      const ar = G(); ar.position.set(0, 0.04, s * 0.045); pnl.add(ar);
      ar.add(M(rbox(0.07, 0.2, 0.01, 0.005), C.white, { p: [0, -0.06, 0], outline: false }));
      ar.add(M(cone(0.11, 0.13, 3), C.white, { p: [0, 0.1, 0], s: [1, 1, 0.08], outline: false }));
    }
    return g;
  },
  scaffold() {
    /* Scaffolding over the pavement: grey tube frame, plank deck at head height, teal safety mesh above. */
    const g = G(), tube = (len, p, r) => g.add(M(cyl(0.04, 0.04, len, 10), C.post, { p, r }));
    for (const x of [0.92, -0.92]) for (const z of [0.45, -0.45]) tube(2.62, [x, 1.31, z]);
    for (const y of [1.36, 2.55]) for (const z of [0.45, -0.45]) tube(1.9, [0, y, z], [0, 0, PI / 2]);
    for (const x of [0.92, -0.92]) for (const y of [1.36, 2.55]) tube(0.96, [x, y, 0], [PI / 2, 0, 0]);
    for (const x of [0.92, -0.92]) g.add(M(rbox(0.22, 0.03, 0.22, 0.01), C.stripe, { p: [x, 0.015, 0.45] }), M(rbox(0.22, 0.03, 0.22, 0.01), C.stripe, { p: [x, 0.015, -0.45] }));
    for (let i = 0; i < 4; i++) g.add(M(rbox(1.96, 0.06, 0.23, 0.015), i % 2 ? C.wood : C.woodDark, { p: [0, 1.43, -0.36 + i * 0.24] }));
    g.add(M(rbox(1.96, 0.16, 0.04, 0.015), C.duck, { p: [0, 1.32, 0.5] }));
    g.add(M(rbox(1.9, 0.95, 0.03, 0.01), C.duck, { p: [0, 1.98, 0.48] }));
    for (let i = 0; i < 6; i++) g.add(M(rbox(0.03, 0.95, 0.034, 0.005), shade(C.duck, -0.16), { p: [-0.8 + i * 0.32, 1.98, 0.48], outline: false }));
    g.add(M(rbox(1.9, 0.05, 0.034, 0.005), C.white, { p: [0, 1.6, 0.485], outline: false }));
    return g;
  },
  sign() {
    const g = G();
    for (const s of [1, -1]) g.add(M(rbox(0.07, 2.36, 0.07, 0.03), C.post, { p: [s * 0.98, 1.18, 0] }));
    g.add(M(rbox(2.04, 0.08, 0.08, 0.03), C.post, { p: [0, 2.34, 0] }));
    for (const s of [1, -1]) g.add(M(cyl(0.012, 0.012, 0.44, 6), C.stripe, { p: [s * 0.42, 2.08, 0], outline: false }));
    g.add(M(rbox(1.2, 0.56, 0.1, 0.06), C.duck, { p: [0, 1.58, 0] }));
    g.add(M(rbox(1.04, 0.42, 0.02, 0.03), shade(C.duck, -0.12), { p: [0, 1.58, 0.05], outline: false }));
    for (const z of [0.065, -0.065]) {
      g.add(M(rbox(0.08, 0.16, 0.01, 0.005), C.white, { p: [0, 1.66, z], outline: false }));
      g.add(M(cone(0.14, 0.14, 3), C.white, { p: [0, 1.52, z], r: [0, 0, PI], s: [1, 1, 0.07], outline: false }));
    }
    return g;
  },
  heightbar() {
    /* Car-park height barrier: posts, top beam and a striped bar hung on chains at head height. */
    const g = G();
    for (const s of [1, -1]) {
      g.add(M(rbox(0.12, 2.5, 0.12, 0.03), C.post, { p: [s * 1.0, 1.25, 0] }));
      g.add(M(rbox(0.3, 0.06, 0.3, 0.02), C.stripe, { p: [s * 1.0, 0.03, 0] }));
    }
    g.add(M(rbox(2.2, 0.12, 0.12, 0.03), C.post, { p: [0, 2.46, 0] }));
    g.add(stripeBand(1.86, 7, 0.09, 0, C.duck, C.white)); g.children[g.children.length - 1].position.y = 1.3;
    for (const x of [-0.6, 0.6]) {
      for (let i = 0; i < 8; i++) g.add(M(tor(0.035, 0.01, 6, 10), C.stripe, { p: [x, 1.42 + i * 0.12, 0], r: [0, i % 2 ? PI / 2 : 0, PI / 2], outline: false }));
    }
    g.add(M(rbox(0.6, 0.28, 0.03, 0.02), C.white, { p: [0, 2.2, 0.07] }));
    g.add(M(rbox(0.5, 0.06, 0.01, 0.01), C.duck, { p: [0, 2.2, 0.09], outline: false }));
    return g;
  },
  car() {
    const g = G();
    g.add(M(rbox(1.6, 0.6, 3.2, 0.2), C.dodge, { p: [0, 0.6, 0] }));
    g.add(M(rbox(1.36, 0.56, 1.7, 0.2), C.dodge, { p: [0, 1.12, -0.12] }));
    g.add(M(rbox(1.38, 0.34, 1.36, 0.12), C.glass, { p: [0, 1.14, -0.12], outline: false }));
    for (const z of [0.73, -0.97]) g.add(M(rbox(1.16, 0.34, 0.05, 0.03), C.glass, { p: [0, 1.13, z], outline: false }));
    for (const z of [1.62, -1.62]) g.add(M(rbox(1.64, 0.15, 0.12, 0.05), C.stripe, { p: [0, 0.36, z] }));
    for (const x of [0.5, -0.5]) { g.add(M(sph(0.11, 14, 10), "#FFF4C2", { basic: true, p: [x, 0.66, 1.6], s: [1, 0.8, 0.4] })); g.add(M(rbox(0.22, 0.1, 0.04, 0.02), "#8E1C26", { p: [x, 0.7, -1.61], outline: false })); }
    for (const [x, z] of [[-0.76, 1.05], [0.76, 1.05], [-0.76, -1.05], [0.76, -1.05]]) {
      g.add(M(cyl(0.3, 0.3, 0.24, 20), C.stripe, { p: [x, 0.3, z], r: [0, 0, PI / 2] }));
      g.add(M(cyl(0.14, 0.14, 0.26, 16), C.metal, { p: [x, 0.3, z], r: [0, 0, PI / 2], outline: false }));
    }
    return g;
  },
  barrier() {
    const g = G();
    for (const s of [1, -1]) for (const t of [1, -1]) g.add(M(rbox(0.07, 1.16, 0.07, 0.03), C.white, { p: [s * 0.72, 0.56, t * 0.14], r: [t * 0.26, 0, 0] }));
    for (const y of [0.92, 0.56]) {
      g.add(M(rbox(1.72, 0.24, 0.07, 0.03), C.dodge, { p: [0, y, 0.0] }));
      for (let i = 0; i < 4; i++) g.add(M(rbox(0.11, 0.2, 0.074, 0.01), C.white, { p: [-0.6 + i * 0.4, y, 0], r: [0, 0, 0.62], outline: false }));
    }
    g.add(M(cyl(0.04, 0.04, 0.12, 10), C.stripe, { p: [0.62, 1.1, 0] }));
    g.add(M(sph(0.075, 14, 10), "#FF8A3D", { emissive: "#7A2A00", p: [0.62, 1.2, 0] }));
    return g;
  },
  skip() {
    const g = G(), s = new THREE.Shape();
    s.moveTo(-0.62, 0); s.lineTo(0.62, 0); s.lineTo(0.9, 1.1); s.lineTo(-0.9, 1.1); s.closePath();
    const m = M(extrudeX(s, 1.5, 0.04), C.dodge); m.position.y = 0.06; g.add(m);
    g.add(M(rbox(1.62, 0.09, 1.9, 0.03), C.stripe, { p: [0, 1.2, 0] }));
    for (const z of [-0.35, 0.35]) g.add(M(rbox(1.6, 0.6, 0.06, 0.02), shade(C.dodge, -0.12), { p: [0, 0.6, z], outline: false, s: [1.0, 1, 1] }));
    for (const [x, z] of [[0.6, 0.5], [-0.6, 0.5], [0.6, -0.5], [-0.6, -0.5]]) g.add(M(cyl(0.07, 0.07, 0.08, 12), C.stripe, { p: [x, 0.05, z], r: [0, 0, PI / 2] }));
    g.add(M(sph(0.26, 16, 12), "#3A3F4A", { p: [-0.35, 1.32, -0.3], s: [1, 0.85, 1] }));
    g.add(M(sph(0.2, 16, 12), "#4A515E", { p: [0.1, 1.3, 0.35], s: [1, 0.85, 1] }));
    g.add(M(rbox(0.12, 0.05, 1.1, 0.02), C.wood, { p: [0.35, 1.38, 0], r: [0.25, 0.2, 0.3] }));
    return g;
  },
  crates() {
    const g = G();
    const crate = (x, y, z, ry) => {
      const c = G(); c.position.set(x, y, z); c.rotation.y = ry; g.add(c);
      c.add(M(rbox(0.75, 0.75, 0.75, 0.05), C.dodge));
      for (const yy of [-0.2, 0.2]) c.add(M(rbox(0.77, 0.09, 0.77, 0.03), shade(C.dodge, -0.14), { p: [0, yy, 0], outline: false }));
      c.add(M(rbox(0.3, 0.14, 0.02, 0.01), C.white, { p: [0, 0, 0.39], outline: false }));
    };
    crate(-0.4, 0.375, 0, 0.06); crate(0.4, 0.375, 0.02, -0.05); crate(0, 1.125, 0, 0.18);
    return g;
  },
  coin() {
    const g = G();
    const pts = [[0, -0.035], [0.2, -0.035], [0.23, -0.05], [0.29, -0.05], [0.315, -0.028], [0.315, 0.028], [0.29, 0.05], [0.23, 0.05], [0.2, 0.035], [0, 0.035]].map(([x, y]) => new THREE.Vector2(x, y));
    const c = G(); g.add(c);
    c.add(M(new THREE.LatheGeometry(pts, 36), C.gold, { emissive: "#5A3300", r: [PI / 2, 0, 0] }));
    const st = new THREE.Shape(); for (let i = 0; i <= 10; i++) { const a = PI / 2 + (i / 10) * PI * 2, r = i % 2 ? 0.065 : 0.15; const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? st.lineTo(x, y) : st.moveTo(x, y); }
    const sg = new THREE.ExtrudeGeometry(st, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
    c.add(M(sg, C.goldLight, { emissive: "#5A3A00", p: [0, 0, 0.03], outline: false }));
    c.add(M(sg, C.goldLight, { emissive: "#5A3A00", p: [0, 0, -0.03], r: [0, PI, 0], outline: false }));
    return g;
  },
  coinTrail() {
    const g = G();
    for (let i = 0; i < 5; i++) { const c = PROP.coin(); const u = i / 4; c.position.set(0, Math.sin(u * PI) * 0.9 - 0.25, (u - 0.5) * 3.2); c.userData.phase = i * 0.5; g.add(c); }
    g.userData.coins = g.children.slice();
    return g;
  },
  treeRound() {
    return leafyTree(G(), { bark: C.wood, tones: LEAF,
      trunk: [[0, 0.26, 0.26], [0.08, 0.19, 0.19], [0.35, 0.13, 0.13, 0, 0.01], [0.9, 0.11, 0.11, 0.02, 0.04], [1.4, 0.085, 0.085, 0, 0.02], [1.75, 0.05, 0.05, -0.02, 0]],
      limbs: [[[0.03, 1.1, 0.01], [-0.62, 1.85, 0.12], 0.06, 0.03], [[0.03, 1.25, 0], [0.66, 1.9, -0.1], 0.06, 0.03], [[0.02, 1.35, 0], [0.12, 2.0, 0.5], 0.05, 0.025], [[0.02, 1.45, 0], [-0.1, 2.15, -0.45], 0.05, 0.025]],
      leaves: [[-0.7, 1.85, 0.15, 0.5, 0], [0.74, 1.9, -0.1, 0.52, 0], [0.12, 1.95, 0.6, 0.46, 0], [-0.12, 2.05, -0.55, 0.48, 0], [0, 2.2, 0, 0.66, 1], [-0.42, 2.38, 0.2, 0.44, 1], [0.45, 2.42, 0.05, 0.42, 1], [0.05, 2.72, 0.02, 0.4, 2], [-0.3, 2.6, -0.2, 0.3, 2], [0.36, 2.1, 0.45, 0.3, 1], [-0.95, 1.7, -0.1, 0.26, 1], [1.0, 1.72, 0.2, 0.24, 1]] });
  },
  treePine() {
    const g = G();
    g.add(M(loft([[0, 0.19, 0.19], [0.1, 0.13, 0.13], [0.9, 0.09, 0.09], [2.6, 0.03, 0.03]], 12), C.woodDark));
    const n = 7;
    for (let i = 0; i < n; i++) { const u = i / (n - 1), r = 0.92 - u * 0.72, h = 0.78 - u * 0.3; g.add(M(pineTier(r, h, i * 2.3 + 1), ["#2C7A45", "#35894D", "#2C7A45", "#3E9A57"][i % 4], { p: [0, 0.95 + u * 2.1, 0], r: [0, i * 1.1, 0] })); }
    g.add(M(cone(0.1, 0.4, 10), "#4BAA62", { p: [0, 3.4, 0] }));
    return g;
  },
  treeBlossom() {
    return leafyTree(G(), { bark: C.woodDark, tones: ["#E87DAC", "#FF9EC7", "#FFCBE0"],
      trunk: [[0, 0.2, 0.2], [0.08, 0.13, 0.13], [0.5, 0.1, 0.1, 0, 0.05], [1.0, 0.08, 0.08, 0.02, -0.02], [1.3, 0.05, 0.05, 0, -0.06]],
      limbs: [[[0.02, 0.85, 0.01], [-0.75, 1.5, 0.1], 0.055, 0.025], [[-0.02, 1.0, 0], [0.7, 1.6, -0.05], 0.055, 0.025], [[-0.04, 1.2, 0], [0.05, 1.95, 0.4], 0.045, 0.02], [[-0.04, 1.2, 0], [-0.25, 2.0, -0.4], 0.045, 0.02], [[-0.45, 1.25, 0.06], [-1.0, 1.3, -0.2], 0.03, 0.015]],
      leaves: [[-0.82, 1.6, 0.12, 0.42, 0], [0.78, 1.7, -0.06, 0.44, 0], [0.06, 2.0, 0.45, 0.4, 1], [-0.28, 2.05, -0.45, 0.42, 1], [0, 2.1, 0, 0.5, 1], [-0.45, 2.3, 0.1, 0.34, 2], [0.4, 2.32, 0.1, 0.34, 2], [-1.08, 1.34, -0.22, 0.26, 1], [0.05, 2.52, -0.05, 0.3, 2], [1.05, 1.5, 0.15, 0.22, 2]] });
  },
  planter() {
    const g = G();
    g.add(M(rbox(1.4, 0.46, 0.62, 0.05), C.concrete, { p: [0, 0.23, 0] }));
    g.add(M(rbox(1.46, 0.07, 0.68, 0.03), shade(C.concrete, 0.07), { p: [0, 0.47, 0] }));
    g.add(M(rbox(1.28, 0.48, 0.5, 0.2), C.leafDark, { p: [0, 0.7, 0] }));
    [[-0.45, 0.93, 0.12, "#FFFFFF"], [-0.1, 0.95, -0.1, "#FF9EC7"], [0.3, 0.94, 0.14, "#FFFFFF"], [0.5, 0.92, -0.12, "#FF9EC7"], [0.05, 0.9, 0.24, "#FFFFFF"]].forEach(([x, y, z, c]) => g.add(M(sph(0.05, 10, 8), c, { p: [x, y, z], outline: false })));
    return g;
  },
  treeBirch() {
    const g = G(), bark = "#EFEADF";
    leafyTree(g, { bark, tones: ["#7DBB3C", "#A2D455", "#C4E777"],
      trunk: [[0, 0.13, 0.13], [0.08, 0.085, 0.085], [1.2, 0.065, 0.065, 0, 0.05], [2.4, 0.04, 0.04, 0, 0.1], [3.1, 0.015, 0.015, 0, 0.12]],
      limbs: [[[0.05, 1.3, 0], [-0.45, 2.0, 0.1], 0.03, 0.012], [[0.07, 1.6, 0], [0.55, 2.2, -0.1], 0.03, 0.012], [[0.09, 2.0, 0], [-0.3, 2.6, -0.2], 0.025, 0.01], [[0.1, 2.3, 0], [0.4, 2.8, 0.15], 0.02, 0.01]],
      leaves: [[-0.5, 1.95, 0.1, 0.3, 0, 1.2], [0.6, 2.15, -0.1, 0.32, 0, 1.2], [-0.33, 2.6, -0.2, 0.3, 1, 1.15], [0.43, 2.8, 0.15, 0.28, 1, 1.15], [0.1, 2.45, 0.2, 0.34, 1, 1.1], [0.12, 3.1, 0, 0.3, 2, 1.25], [-0.15, 2.95, 0.1, 0.24, 2, 1.1], [0.3, 2.45, -0.3, 0.26, 0, 1.2], [-0.62, 1.6, 0.05, 0.18, 1, 1.3], [0.75, 1.82, -0.05, 0.18, 1, 1.3]] });
    for (const [y, a] of [[0.45, 0.4], [0.85, 2.2], [1.25, 4.1], [1.75, 1.2], [2.15, 3.0]]) g.add(M(rbox(0.07, 0.025, 0.02, 0.008), "#3A332E", { p: [Math.sin(a) * 0.062 + y * 0.042, y, Math.cos(a) * 0.062], r: [0, a, 0], outline: false }));
    return g;
  },
  treeCypress() {
    const g = G();
    g.add(M(loft([[0, 0.15, 0.15], [0.08, 0.09, 0.09], [0.7, 0.07, 0.07]], 12), C.woodDark));
    [[0, 0.95, 0, 0.34, 0], [0.03, 1.55, 0.02, 0.37, 1], [-0.02, 2.15, -0.02, 0.33, 0], [0.02, 2.7, 0.01, 0.26, 1], [0, 3.15, 0, 0.17, 1]].forEach(([x, y, z, r, t], i) => g.add(clump(x, y, z, r, ["#2A7044", "#34824F"][t], i + 2, 1.7)));
    return g;
  },
  treePalm() {
    const g = G();
    g.add(M(loft([[0, 0.15, 0.15], [0.3, 0.11, 0.11, 0, 0.02], [1.4, 0.09, 0.09, 0, 0.2], [2.6, 0.075, 0.075, 0, 0.5]], 14), "#B08A5E"));
    for (let i = 1; i < 7; i++) { const u = i / 7.5, y = u * 2.6; g.add(M(tor(0.1 - u * 0.022, 0.012, 16, 6), "#8E6B45", { p: [0.5 * u * u * 1.15 + 0.01, y, 0], r: [PI / 2, 0, 0], outline: false })); }
    const top = G(); top.position.set(0.5, 2.6, 0); g.add(top);
    for (let i = 0; i < 15; i++) { const low = i % 3 === 0, f = G(); f.rotation.y = i * 2.4; top.add(f); f.add(M(tuft(low ? 1.1 : 1.35, 0.15, low ? 0.85 : 0.55 + (i % 4) * 0.08, 0, 0.1), ["#3F9A3E", "#57B347", "#74C753"][i % 3], { r: [low ? 1.45 : 0.75 + (i % 5) * 0.14, 0, 0] })); }
    for (const a of [0.5, 2.6, 4.6]) top.add(M(sph(0.09, 12, 10), "#7A5230", { p: [Math.sin(a) * 0.1, -0.1, Math.cos(a) * 0.1] }));
    return g;
  },
  bush() {
    const g = G();
    [[0, 0.3, 0, 0.4, 0], [-0.4, 0.22, 0.08, 0.28, 1], [0.38, 0.25, -0.05, 0.3, 1], [0.08, 0.5, 0.1, 0.27, 2], [-0.18, 0.42, -0.2, 0.26, 1], [0.24, 0.2, 0.3, 0.2, 2], [-0.3, 0.16, 0.34, 0.16, 2]].forEach(([x, y, z, r, t], i) => g.add(clump(x, y, z, r, LEAF[t], i + 3, 0.8)));
    [[-0.2, 0.5, 0.27], [0.27, 0.42, 0.25], [0.05, 0.28, 0.42], [-0.45, 0.3, 0.28], [0.42, 0.36, 0.12]].forEach(([x, y, z]) => g.add(M(sph(0.035, 10, 8), "#7B3FE4", { p: [x, y, z], outline: false })));
    return g;
  },
  grass() {
    const g = G();
    for (let i = 0; i < 11; i++) { const a = i * 2.4, rad = 0.05 + (i % 4) * 0.045, b = G(); b.position.set(Math.sin(a) * rad, 0, Math.cos(a) * rad); b.rotation.y = a; g.add(b); b.add(M(tuft(0.34 + (i % 5) * 0.07, 0.04, 0.16 + (i % 3) * 0.06, 0, 0.3), i % 3 ? "#7CCB4E" : "#A6DD63", { r: [0.12, 0, 0] })); }
    return g;
  },
  flowers() {
    const g = G(), cols = ["#FF8FC0", "#FFFFFF", "#9B7BFF", "#FF8FC0", "#FFFFFF", "#9B7BFF", "#FFB3D1"];
    cols.forEach((c, i) => {
      const a = i * 2.39, rad = i ? 0.16 + (i % 3) * 0.07 : 0, h = 0.34 + (i % 4) * 0.07, f = G(); f.position.set(Math.sin(a) * rad, 0, Math.cos(a) * rad); f.rotation.set(0.1 * Math.cos(a), 0, -0.1 * Math.sin(a)); g.add(f);
      f.add(M(cyl(0.012, 0.016, h, 8), "#4CA23F", { p: [0, h / 2, 0], outline: false }));
      f.add(M(tuft(0.18, 0.035, 0.08, 0, 0.25), "#6CC04A", { p: [0, 0.03, 0], r: [0.5, a, 0], outline: false }));
      for (let k = 0; k < 5; k++) { const pa = (k / 5) * PI * 2; f.add(M(sph(0.04, 10, 8), c, { p: [Math.sin(pa) * 0.048, h + 0.01, Math.cos(pa) * 0.048], s: [1, 0.5, 1] })); }
      f.add(M(sph(0.032, 10, 8), "#FFD23F", { p: [0, h + 0.022, 0], outline: false }));
    });
    return g;
  },
  topiary() {
    const g = G();
    g.add(M(loft([[0, 0.16, 0.16], [0.02, 0.19, 0.19], [0.3, 0.24, 0.24], [0.34, 0.25, 0.25], [0.36, 0.2, 0.2]], 20, 2), "#C7745A"));
    g.add(M(cyl(0.035, 0.045, 0.6, 10), C.woodDark, { p: [0, 0.62, 0] }));
    g.add(M(sph(0.36, 22, 16), C.leafDark, { p: [0, 1.12, 0] }));
    g.add(M(sph(0.2, 18, 12), C.leaf, { p: [0, 1.58, 0] }));
    return g;
  },
  lamp() {
    const g = G();
    g.add(M(cyl(0.16, 0.2, 0.2, 14), C.stripe, { p: [0, 0.1, 0] }));
    g.add(M(cyl(0.05, 0.07, 3.0, 12), "#2F3846", { p: [0, 1.6, 0] }));
    g.add(M(cap(0.04, 0.6), "#2F3846", { p: [0.28, 3.08, 0], r: [0, 0, PI / 2 - 0.2] }));
    g.add(M(rbox(0.38, 0.12, 0.26, 0.05), "#2F3846", { p: [0.62, 3.1, 0] }));
    g.add(M(sph(0.11, 14, 10), "#FFE9A8", { basic: true, p: [0.62, 3.02, 0], s: [1.4, 0.5, 1], outline: false }));
    return g;
  },
};


/**
 * A shopfront block: pastel body, framed windows (some lit, some dark) with sills, a shop
 * window and door at street level under a sign band, a cornice, and rooftop clutter.
 * `seed` varies the details so neighbouring blocks don't repeat.
 */
function building(w, h, d, col, seed = 1) {
  const g = G();
  let a = (seed * 2654435761) >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const face = w / 2;
  g.add(M(rbox(w, h, d, 0.12, 2), col, { p: [0, h / 2, 0] }));
  // upper floors: frame, glass (light or dark), sill
  const frame = new THREE.BoxGeometry(0.05, 0.98, 0.76), glass = new THREE.BoxGeometry(0.06, 0.8, 0.6), sill = new THREE.BoxGeometry(0.16, 0.06, 0.82);
  const frameCol = shade(col, -0.22), sillCol = shade(col, 0.12);
  const tall = rnd() < 0.4;
  for (let y = 3.6; y < h - 0.9; y += 1.6) for (let z = -d / 2 + 0.85; z < d / 2 - 0.55; z += 1.2) {
    g.add(M(frame, frameCol, { p: [face + 0.005, y, z], outline: false, s: [1, tall ? 1.15 : 1, 1] }));
    g.add(M(glass, rnd() < 0.3 ? "#5D6E86" : "#E3EEF6", { p: [face + 0.02, y, z], outline: false, s: [1, tall ? 1.15 : 1, 1] }));
    g.add(M(sill, sillCol, { p: [face + 0.06, y - (tall ? 0.52 : 0.46), z], outline: false }));
    if (rnd() < 0.12) g.add(M(rbox(0.3, 0.16, 0.7, 0.04), "#C7745A", { p: [face + 0.18, y - 0.36, z] })); // window box
  }
  // ground floor: shop window, door, sign band, canopy
  const shopCol = shade(col, -0.3);
  g.add(M(new THREE.BoxGeometry(0.06, 1.7, d * 0.62), shopCol, { p: [face + 0.01, 1.05, -d * 0.12], outline: false }));
  g.add(M(new THREE.BoxGeometry(0.07, 1.5, d * 0.58), "#CFE3EE", { p: [face + 0.02, 1.05, -d * 0.12], outline: false }));
  g.add(M(new THREE.BoxGeometry(0.08, 0.06, d * 0.6), shopCol, { p: [face + 0.04, 1.05, -d * 0.12], outline: false }));
  g.add(M(rbox(0.1, 2.1, 0.95, 0.03), shade(col, -0.38), { p: [face + 0.03, 1.05, d * 0.32] }));
  g.add(M(sph(0.035, 8, 6), "#E6E2D8", { p: [face + 0.1, 1.05, d * 0.32 - 0.32], outline: false }));
  const signW = d * (0.45 + rnd() * 0.25);
  g.add(M(rbox(0.12, 0.42, signW, 0.04), "#F5F3EE", { p: [face + 0.08, 2.18, -d * 0.1] }));
  const letters = 3 + Math.floor(rnd() * 4);
  for (let i = 0; i < letters; i++) g.add(M(new THREE.BoxGeometry(0.03, 0.2, 0.16), "#2F3846", { p: [face + 0.15, 2.18, -d * 0.1 - signW / 2 + (i + 0.75) * (signW / (letters + 0.5))], outline: false }));
  g.add(M(rbox(0.5, 0.12, d * 0.86, 0.04, 2), shade(col, -0.16), { p: [face + 0.2, 2.62, 0] }));
  // cornice and roof clutter
  g.add(M(rbox(w + 0.16, 0.18, d + 0.16, 0.05, 2), shade(col, 0.06), { p: [0, h, 0] }));
  g.add(M(rbox(0.22, 0.12, d + 0.1, 0.03, 2), shade(col, 0.1), { p: [face + 0.06, h - 0.55, 0], outline: false }));
  if (rnd() < 0.6) g.add(M(rbox(0.9, 0.6, 1.1, 0.06), "#9AA5B4", { p: [-w * 0.1, h + 0.38, (rnd() - 0.5) * d * 0.5] }));
  if (rnd() < 0.35) {
    const t = G(); t.position.set(-w * 0.25, h + 0.1, (rnd() - 0.5) * d * 0.4); g.add(t);
    for (const [x, z] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) t.add(M(cyl(0.04, 0.04, 0.9, 6), "#6A4226", { p: [x, 0.45, z] }));
    t.add(M(cyl(0.6, 0.6, 1.1, 16), "#8B5A33", { p: [0, 1.4, 0] }));
    t.add(M(cone(0.66, 0.4, 16), "#6A4226", { p: [0, 2.15, 0] }));
  }
  if (rnd() < 0.5) g.add(M(cyl(0.05, 0.05, 1.2, 6), "#7A8596", { p: [w * 0.2, h + 0.6, d * 0.3] }));
  return g;
}

const BUILDING_COLOURS = ["#E8B4A0", "#9DB4E0", "#C7B5E8", "#B9C2CF", "#F2C9A0", "#A9D3C2"];
const TREES = ["treeRound", "treeBirch", "treePine", "treeBlossom", "treeCypress", "treePalm"];
const LOW = ["bush", "grass", "flowers", "topiary", "planter"];
const OBSTACLES = ["fence", "puddle", "bump", "board", "scaffold", "sign", "heightbar", "car", "barrier", "skip", "crates"];

const baked = new Map();
/** A pooled-friendly copy of a prop; the heavy geometry is built and merged once per kind. */
function make(kind) {
  if (!baked.has(kind)) baked.set(kind, bake(PROP[kind]()));
  return instance(baked.get(kind));
}
const makeBuilding = (w, h, d, colourIndex, seed = 1) => bake(building(w, h, d, BUILDING_COLOURS[colourIndex % BUILDING_COLOURS.length], seed));

/** Road furniture that sits flat on the tarmac: a manhole cover and a zebra crossing. */
function roadDecal(kind, width) {
  const g = G();
  if (kind === "manhole") {
    g.add(M(cyl(0.38, 0.38, 0.02, 20), "#4A525E", { p: [0, 0.012, 0], outline: false }));
    for (const r of [0.3, 0.18]) g.add(M(tor(r, 0.015, 24, 4), "#3B424D", { r: [PI / 2, 0, 0], p: [0, 0.024, 0], outline: false }));
  } else {
    for (let x = -width / 2 + 0.4; x < width / 2 - 0.2; x += 0.9) g.add(M(new THREE.BoxGeometry(0.5, 0.012, 2.6), "#E9E7E1", { p: [x, 0.012, 0], outline: false }));
  }
  return bake(g);
}

export { make, makeBuilding, roadDecal, TREES, LOW, OBSTACLES, BUILDING_COLOURS };
