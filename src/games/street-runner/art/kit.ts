// @ts-nocheck
/**
 * Shared toolkit for the Street Runner art: two-tone cel materials with a rim light,
 * ink outlines, rounded primitives and lofted forms. Ported from the design sheet,
 * so type checking is off here.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

const PI = Math.PI;
const C = { ink: "#152232", white: "#F5F3EE" };
const OUTLINE = 0.008;

/* ---------------- materials: two-tone cel shading, rim light, ink outline ---------------- */
const gradient = (() => {
  const t = new THREE.DataTexture(new Uint8Array([150, 255]), 2, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
})();
const matCache = new Map();
function makeToon(params) {
  const m = new THREE.MeshToonMaterial({ gradientMap: gradient, ...params });
  // cool rim light on grazing angles gives the forms more depth
    m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <opaque_fragment>", "{ float rim = 1.0 - max(dot(normalize(normal), normalize(vViewPosition)), 0.0); outgoingLight += vec3(0.8, 0.9, 1.0) * smoothstep(0.6, 0.95, rim) * 0.2; }\n#include <opaque_fragment>"); };
  return m;
}
function toon(hex, emissive) {
  const key = hex + "|" + (emissive || "");
  let m = matCache.get(key);
  if (!m) {
    m = makeToon({ color: hex });
    if (emissive) m.emissive.set(emissive); else m.userData.plain = hex;
    matCache.set(key, m);
  }
  return m;
}
const basicCache = new Map();
const basic = (hex) => basicCache.get(hex) || basicCache.set(hex, new THREE.MeshBasicMaterial({ color: hex })).get(hex);
const outlineMat = new THREE.ShaderMaterial({
  uniforms: { thickness: { value: OUTLINE }, color: { value: new THREE.Color(C.ink) } },
  vertexShader: `uniform float thickness;
    void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * thickness, 1.0); }`,
  fragmentShader: `uniform vec3 color;
    void main(){ gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
    }`,
  side: THREE.BackSide,
});
/* Outline hulls use welded, smoothed normals so hard edges don't crack open. */
const hullCache = new WeakMap();
function hullGeo(geo) {
  let h = hullCache.get(geo);
  if (!h) {
    let g = geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== "position") g.deleteAttribute(k);
    g = mergeVertices(g, 1e-4); g.computeVertexNormals();
    hullCache.set(geo, (h = g));
  }
  return h;
}

/* ---------------- geometry helpers ---------------- */
const rbox = (w, h, d, r = 0.05, s = 3) => new RoundedBoxGeometry(w, h, d, s, Math.max(0.001, Math.min(r, Math.min(w, h, d) / 2 - 0.002)));
const sph = (r, w = 22, h = 16) => new THREE.SphereGeometry(r, w, h);
const cap = (r, l) => new THREE.CapsuleGeometry(r, Math.max(0.001, l), 5, 14);
const cyl = (rt, rb, h, s = 18) => new THREE.CylinderGeometry(rt, rb, h, s);
const cone = (r, h, s = 14) => new THREE.ConeGeometry(r, h, s);
const tor = (R, r, ts = 28, rs = 8, arc = PI * 2) => new THREE.TorusGeometry(R, r, rs, ts, arc);
const G = () => new THREE.Group();
function M(geo, hex, o = {}) {
  const m = new THREE.Mesh(geo, o.basic ? basic(hex) : toon(hex, o.emissive));
  if (o.p) m.position.set(...o.p);
  if (o.r) m.rotation.set(...o.r);
  if (o.s) m.scale.set(...o.s);
  if (o.outline !== false) { const h = new THREE.Mesh(hullGeo(geo), outlineMat); h.userData.hull = true; m.add(h); }
  return m;
}
function shade(hex, k) {
  const c = new THREE.Color(hex), hsl = {};
  c.getHSL(hsl, THREE.SRGBColorSpace);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + k)), THREE.SRGBColorSpace);
  return "#" + c.getHexString();
}

/* ---------------- lofted forms ---------------- */
/* A loft is a smooth tube through elliptical rings [y, rx, rz, zOffset, xOffset]. It gives tapered limbs, a shaped torso and a jawed head. */
function cat(p0, p1, p2, p3, t) { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); }
function smoothRings(rings, k = 4) {
  const r = rings.map((x) => [x[0], x[1], x[2], x[3] || 0, x[4] || 0]).sort((a, b) => a[0] - b[0]);
  const out = [], n = r.length;
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < k; s++) {
    const a = r[Math.max(0, i - 1)], b = r[i], c = r[i + 1], d = r[Math.min(n - 1, i + 2)], t = s / k, row = [];
    for (let q = 0; q < 5; q++) row.push(cat(a[q], b[q], c[q], d[q], t));
    row[0] = b[0] + (c[0] - b[0]) * t; row[1] = Math.max(0.0008, row[1]); row[2] = Math.max(0.0008, row[2]);
    out.push(row);
  }
  out.push(r[n - 1]);
  return out;
}
function loft(rings, seg = 28, k = 4) {
  const r = smoothRings(rings, k), pos = [], idx = [];
  for (const [y, rx, rz, zo, xo] of r) for (let j = 0; j < seg; j++) { const a = (j / seg) * PI * 2; pos.push(xo + Math.sin(a) * rx, y, zo + Math.cos(a) * rz); }
  for (let i = 0; i < r.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, a1 = i * seg + ((j + 1) % seg), b = a + seg, b1 = a1 + seg; idx.push(a, a1, b, a1, b1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.userData.rings = r; return g;
}
function ringAt(r, y) { for (let i = 0; i < r.length - 1; i++) if (y <= r[i + 1][0]) { const t = Math.min(1, Math.max(0, (y - r[i][0]) / (r[i + 1][0] - r[i][0] || 1))); return r[i].map((v, q) => v + (r[i + 1][q] - v) * t); } return r[r.length - 1]; }
const surfOf = (r) => (x, y) => { const [, rx, rz, zo, xo] = ringAt(r, y); return zo + rz * Math.sqrt(Math.max(0, 1 - ((x - xo) / rx) ** 2)); };
function tuft(len, r, bz, bx, flat = 0.6) { const rings = []; for (let i = 0; i <= 5; i++) { const u = i / 5; rings.push([u * len, Math.max(0.001, r * Math.pow(1 - u, 0.75)), Math.max(0.001, r * flat * Math.pow(1 - u, 0.75)), bz * u * u, bx * u * u]); } rings[0][1] *= 0.8; rings[0][2] *= 0.8; return loft(rings, 14, 3); }
const scaleR = (rings, sx, sz = sx) => rings.map(([y, a, b, z = 0, x = 0]) => [y, a * sx, b * sz, z, x]);


/* ---------------- baking ---------------- */
const litMat = makeToon({ color: "#ffffff", vertexColors: true });
/** A fresh vertex-coloured cel material (for a runner that needs its own, to flash or fade). */
const makeLit = () => makeToon({ color: "#ffffff", vertexColors: true });

/**
 * Collapse a built prop into a few meshes: one vertex-coloured body, one outline hull,
 * and one mesh per glowing or unlit material. Props are built from dozens of small
 * parts; drawn one by one they would cost hundreds of draw calls per screen.
 */
function bake(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const lit = [], hull = [], other = new Map(), col = new THREE.Color();
  group.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    if (o.userData.hull) hull.push(g);
    else if (o.material.userData.plain) {
      col.set(o.material.userData.plain);
      const n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
      g.setAttribute("color", new THREE.BufferAttribute(a, 3));
      lit.push(g);
    } else { if (!other.has(o.material)) other.set(o.material, []); other.get(o.material).push(g); }
  });
  const out = new THREE.Group();
  if (lit.length) out.add(new THREE.Mesh(mergeGeometries(lit), litMat));
  for (const [m, gs] of other) out.add(new THREE.Mesh(mergeGeometries(gs), m));
  if (hull.length) out.add(new THREE.Mesh(mergeGeometries(hull), outlineMat));
  Object.assign(out.userData, group.userData);
  return out;
}

/** A cheap copy of a baked prop that shares its geometry. */
const instance = (baked) => baked.clone();

export { THREE, PI, C, makeLit, litMat, toon, basic, hullGeo, outlineMat, rbox, sph, cap, cyl, cone, tor, G, M, shade, loft, ringAt, surfOf, tuft, scaleR, mergeVertices, bake, instance, smoothRings };
