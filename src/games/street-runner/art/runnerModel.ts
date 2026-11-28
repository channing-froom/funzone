// @ts-nocheck
/**
 * Kip and Juno, the Street Runner characters, built from three.js geometry.
 * Ported from the character design sheet,
 * which is the place to iterate on the look. Type checking is off for this file
 * because it is a direct port of that page's builder; the typed surface is the
 * three exports at the bottom.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

const PI = Math.PI;
const C = { ink: "#152232", white: "#F5F3EE" };
const OUTLINE = 0.008;

export const RUNNERS = {
  kip:  { name: "Kip",  build: "m", jacket: "#2F5BD8", accent: "#FF7A1A", pants: "#2B3140", shoes: "#2B3140", skin: "#B7794F", hair: "#1B1412", head: 1.0, bulk: 1.0, eyes: "#C9762B" },
  juno: { name: "Juno", build: "f", jacket: "#7B3FE4", accent: "#FF4FA3", pants: "#26304F", shoes: "#2B3140", skin: "#E8B08A", hair: "#C4552B", head: 1.0, bulk: 0.96, eyes: "#2FA36B" },
};

/* ---------------- materials: two-tone cel shading, rim light, ink outline ---------------- */
const gradient = (() => {
  const t = new THREE.DataTexture(new Uint8Array([150, 255]), 2, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
})();
const matCache = new Map();
function toon(hex, emissive) {
  const key = hex + "|" + (emissive || "");
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color: hex, gradientMap: gradient });
    // cool rim light on grazing angles gives the forms more depth
    m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <opaque_fragment>", "{ float rim = 1.0 - max(dot(normalize(normal), normalize(vViewPosition)), 0.0); outgoingLight += vec3(0.8, 0.9, 1.0) * smoothstep(0.6, 0.95, rim) * 0.2; }\n#include <opaque_fragment>"); };
    if (emissive) { m.emissive.set(emissive); }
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

/* ---------------- runners ---------------- */
function buildRunner(p) {
  const male = p.build === "m", dark = "#22262E";
  const D = male
    ? { hip: 0.86, L1: 0.40, L2: 0.34, legX: 0.095, sx: 0.215, sy: 0.40, ua: 0.27, fa: 0.24, limb: 1, headY: 0.475 }
    : { hip: 0.84, L1: 0.39, L2: 0.33, legX: 0.085, sx: 0.172, sy: 0.365, ua: 0.25, fa: 0.225, limb: 0.84, headY: 0.435 };
  const B = p.bulk ?? 1.0; D.sx *= 1 + (B - 1) * 0.85; D.legX *= 1 + (B - 1) * 0.6; D.limb *= B;
  const root = G(), body = G(); root.add(body);
  const hips = G(); hips.position.y = D.hip; body.add(hips);
  const J = { root, body, hips, sh: [], el: [], hp: [], kn: [], an: [], tail: null, tailSegs: [], male, D };
  const ell = (rx, rz, r, col, y, o = {}) => M(tor(1, r / Math.min(rx, rz), 36, 8), col, { p: [0, y, o.z || 0], r: [PI / 2, 0, 0], s: [rx, rz, Math.min(rx, rz)], outline: o.outline });

  // pelvis
  const pw = (male ? 0.172 : 0.165) * B;
  hips.add(M(loft([[-0.15, 0.03, 0.03], [-0.11, pw * 0.86, 0.1], [-0.04, pw, 0.118, -0.006], [0.04, pw * 0.97, 0.112, -0.004], [0.1, pw * 0.9, 0.1], [0.13, 0.05, 0.05]].map((r, i) => [r[0], r[1], r[2] * (i > 0 ? B : 1), r[3] || 0])), p.pants));
  // cloth sash, knotted at one hip
  hips.add(M(tor(1, 0.1, 36, 8), p.accent, { p: [0, 0.08, 0], r: [PI / 2, 0, 0], s: [pw * 0.97, 0.112 * B, 0.3] }));
  const knot = G(); knot.position.set(pw * 0.72, 0.075, 0.085 * B); hips.add(knot); J.sash = knot;
  knot.add(M(sph(0.026, 12, 10), p.accent));
  knot.add(M(tuft(0.2, 0.026, 0.02, 0.02, 0.3), p.accent, { r: [PI - 0.15, 0, 0.12] }));
  knot.add(M(tuft(0.15, 0.024, 0.02, -0.02, 0.3), p.accent, { r: [PI - 0.1, 0, -0.3] }));

  // torso
  const spine = G(); spine.position.y = 0.06; hips.add(spine); J.spine = spine;
  let torsoRings;
  if (male) {
    torsoRings = [[-0.04, 0.05, 0.05], [0.0, 0.158, 0.106], [0.08, 0.16, 0.108, 0.002], [0.19, 0.188, 0.124, 0.008], [0.29, 0.216, 0.136, 0.014], [0.36, 0.222, 0.13, 0.01], [0.42, 0.2, 0.112, 0.002], [0.455, 0.14, 0.09, -0.004], [0.48, 0.05, 0.045, -0.006]]; torsoRings = scaleR(torsoRings, B);
    spine.add(M(loft(torsoRings, 32), p.jacket));
  } else {
    torsoRings = [[-0.04, 0.04, 0.04], [0.0, 0.134, 0.096], [0.07, 0.122, 0.09, 0.002], [0.16, 0.146, 0.104, 0.008], [0.25, 0.166, 0.116, 0.014], [0.32, 0.168, 0.11, 0.008], [0.38, 0.15, 0.096, 0], [0.415, 0.1, 0.075, -0.004], [0.44, 0.04, 0.04, -0.006]]; torsoRings = scaleR(torsoRings, B);
    const lower = torsoRings.slice(0, 4).concat([[0.2, 0.1, 0.08, 0.008]]);
    spine.add(M(loft(lower, 32), shade(p.jacket, -0.1)));
    const upper = scaleR([[0.12, 0.1, 0.07, 0.006], [0.135, 0.152, 0.11, 0.008]], B).concat(scaleR(torsoRings.slice(4), 1.03));
    spine.add(M(loft(upper, 32), p.jacket));
  }
  const tSurf = surfOf(smoothRings(torsoRings));
  { // wrap-over tunic front: one diagonal fold line
    const pts = []; const y0 = male ? 0.03 : 0.15, y1 = male ? 0.44 : 0.4;
    for (let i = 0; i <= 10; i++) { const u = i / 10, y = y0 + (y1 - y0) * u, x = (male ? 0.07 : 0.055) * B * (1 - 2 * u); pts.push(new THREE.Vector3(x, y, tSurf(x, y) * (male ? 1 : 1.03) + 0.001)); }
    spine.add(M(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.0045, 5), shade(p.jacket, -0.22), { outline: false }));
  }
  // collar and neck
  const nk = (male ? 0.068 : 0.054) * (1 + (B - 1) * 0.6);
  spine.add(M(loft([[D.headY - 0.11, nk * 1.25, nk * 1.2, -0.01], [D.headY - 0.04, nk, nk, -0.004], [D.headY + 0.05, nk * 0.95, nk * 0.95, 0]], 18), p.skin));
  spine.add(ell(nk * 1.8, nk * 1.65, 0.034, shade(p.jacket, -0.1), D.headY - 0.07, { z: -0.008 }));
  // small hip pouch at the back
  hips.add(M(rbox(0.1, 0.075, 0.05, 0.02), shade(p.pants, 0.1), { p: [-pw * 0.45, 0.0, -0.125 * B], r: [0, 0.3, 0] }));

  // arms
  const k = D.limb;
  for (const s of [1, -1]) {
    const sh = G(); sh.position.set(s * D.sx, D.sy, 0); spine.add(sh);
    sh.add(M(loft(scaleR([[0.062, 0.02, 0.02], [0.035, 0.066, 0.064], [-0.02, 0.074, 0.07], [-0.09, 0.066, 0.064, 0.004], [-0.17, 0.055, 0.055], [-D.ua + 0.01, 0.049, 0.05], [-D.ua - 0.035, 0.02, 0.02]], k), 20), p.skin));
    if (male) sh.add(M(loft(scaleR([[0.066, 0.02, 0.02], [0.038, 0.07, 0.068], [-0.02, 0.079, 0.075], [-0.09, 0.072, 0.07, 0.004], [-0.125, 0.07, 0.068, 0.004], [-0.13, 0.05, 0.05, 0.004]], k), 20, 3), p.jacket));
    const el = G(); el.position.y = -D.ua; sh.add(el);
    el.add(M(loft(scaleR([[0.035, 0.02, 0.02], [0.005, 0.05, 0.051], [-0.05, 0.054, 0.052, 0.003], [-0.13, 0.044, 0.042], [-D.fa + 0.01, 0.034, 0.03], [-D.fa - 0.02, 0.015, 0.015]], k), 20), p.skin));
    for (let i = 0; i < (male ? 4 : 6); i++) { const u = i / 6, rr = (0.036 + u * 0.012) * k; el.add(ell(rr, rr * 0.95, 0.0085, i % 2 ? shade(C.white, -0.06) : C.white, -D.fa + 0.022 + i * 0.016)); }
    const hd = G(); hd.position.y = -D.fa; el.add(hd);
    const hc = p.skin, hs = male ? 1.32 : 1.12;
    hd.add(M(rbox(0.04 * hs, 0.062 * hs, 0.078 * hs, 0.016 * hs), hc, { p: [0, -0.04 * hs, 0.004] }));
    for (let i = 0; i < 4; i++) { // curled fingers, two joints each
      const f = G(); f.position.set(-s * 0.004 * hs, -0.068 * hs, (-0.026 + i * 0.0185) * hs); f.rotation.z = -s * 0.55; hd.add(f);
      const fl = (i === 0 || i === 3 ? 0.02 : 0.025) * hs;
      f.add(M(cap(0.0095 * hs, fl), hc, { p: [0, -fl / 2, 0] }));
      const f2 = G(); f2.position.y = -fl - 0.004 * hs; f2.rotation.z = -s * 1.1; f.add(f2);
      f2.add(M(cap(0.0088 * hs, fl * 0.8), hc, { p: [0, -fl * 0.4, 0] }));
    }
    const th = G(); th.position.set(-s * 0.012 * hs, -0.03 * hs, 0.042 * hs); th.rotation.set(0.7, 0, -s * 0.5); hd.add(th);
    th.add(M(cap(0.011 * hs, 0.022 * hs), hc, { p: [0, -0.012 * hs, 0] }));
    const th2 = G(); th2.position.y = -0.03 * hs; th2.rotation.z = -s * 0.7; th.add(th2);
    th2.add(M(cap(0.0098 * hs, 0.016 * hs), hc, { p: [0, -0.008 * hs, 0] }));
    J.sh.push(sh); J.el.push(el);
  }

  // legs
  for (const s of [1, -1]) {
    const hp = G(); hp.position.set(s * D.legX, -0.04, 0); hips.add(hp);
    const tk = (male ? 1 : 0.95) * (1 + (B - 1) * 0.9);
    hp.add(M(loft(scaleR([[0.06, 0.03, 0.03], [0.02, 0.086, 0.094], [-0.06, 0.092, 0.1, 0.006], [-0.17, 0.082, 0.09, 0.008], [-0.29, 0.066, 0.072, 0.002], [-D.L1 + 0.01, 0.058, 0.062], [-D.L1 - 0.04, 0.03, 0.03]], tk), 22), p.pants));
    const kn = G(); kn.position.y = -D.L1; hp.add(kn);
    kn.add(M(loft(scaleR([[0.045, 0.03, 0.03], [0.005, 0.058, 0.062], [-0.07, 0.06, 0.07, -0.012], [-0.16, 0.052, 0.06, -0.01], [-0.25, 0.042, 0.046, -0.002], [-D.L2 + 0.02, 0.04, 0.043], [-D.L2 - 0.01, 0.02, 0.02]], tk), 22), p.pants));
    for (let i = 0; i < 7; i++) { const u = i / 6, rr = (0.0415 + u * 0.012) * tk; kn.add(ell(rr, rr * 1.08, 0.0085, i % 2 ? shade(C.white, -0.06) : C.white, -D.L2 + 0.03 + i * 0.017, { z: -0.003 - u * 0.006 })); }
    if (s < 0) { for (let i = 0; i < 3; i++) hp.add(ell(0.079 * tk, 0.086 * tk, 0.0085, C.white, -0.2 - i * 0.017, { z: 0.007 })); hp.add(M(rbox(0.03, 0.09, 0.06, 0.012), shade(p.pants, 0.1), { p: [s * 0.088 * tk, -0.215, 0.005] })); }
    const an = G(); an.position.y = -D.L2; kn.add(an);
    const shoe = loft([[-0.105, 0.01, 0.012, 0.0], [-0.09, 0.045, 0.048, 0.01], [-0.05, 0.054, 0.062, 0.02], [0.0, 0.056, 0.064, 0.022], [0.05, 0.058, 0.05, 0.008], [0.11, 0.06, 0.04, -0.004], [0.16, 0.052, 0.034, -0.008], [0.195, 0.03, 0.022, -0.012], [0.205, 0.004, 0.004, -0.012]], 22);
    shoe.rotateX(PI / 2);
    an.add(M(shoe, p.skin, { p: [0, -0.012, 0.0] }));
    const sole = loft([[-0.112, 0.02, 0.012], [-0.1, 0.05, 0.02], [-0.04, 0.058, 0.02], [0.1, 0.064, 0.02], [0.18, 0.054, 0.02], [0.212, 0.02, 0.012]], 22, 3); sole.rotateX(PI / 2);
    an.add(M(sole, p.shoes, { p: [0, -D.hip + D.L1 + D.L2 + 0.04 + 0.02, 0] }));
    // open-toe sandal: heel cup, two straps and an ankle strap
    an.add(M(loft([[-0.112, 0.012, 0.014, 0.0], [-0.095, 0.05, 0.053, 0.01], [-0.05, 0.059, 0.068, 0.02], [0.0, 0.061, 0.069, 0.022], [0.06, 0.063, 0.052, 0.006], [0.068, 0.02, 0.02, 0.006]], 22, 3).rotateX(PI / 2), p.shoes, { p: [0, -0.012, 0.0] }));
    an.add(M(tor(1, 0.11, 24, 6), p.shoes, { p: [0, -0.012, 0.115], s: [0.063, 0.043, 0.02] }));
    an.add(ell(0.045, 0.048, 0.011, p.shoes, 0.045, { z: -0.014 }));
    for (let i = 0; i < 4; i++) an.add(M(sph(0.011, 8, 6), shade(p.skin, -0.06), { p: [-0.03 + i * 0.02, -0.012, 0.2 - Math.abs(i - 1.5) * 0.006], s: [1, 0.8, 1.2], outline: false }));
    J.hp.push(hp); J.kn.push(kn); J.an.push(an);
  }

  // head: anime read. Wide cheeks to a small pointed chin, big flat eyes, tiny nose and mouth, chunky hair locks.
  const hpv = G(); hpv.position.set(0, D.headY, 0.006); spine.add(hpv); J.head = hpv;
  const head = G(); head.scale.setScalar(p.head * (male ? 1.2 : 1.26)); hpv.add(head);
  const HR = male
    ? [[0, 0.001, 0.001, 0.04], [0.01, 0.03, 0.03, 0.045], [0.035, 0.068, 0.07, 0.03], [0.075, 0.098, 0.098, 0.014], [0.12, 0.112, 0.112, 0.004], [0.17, 0.115, 0.118, 0], [0.22, 0.112, 0.117, -0.004], [0.262, 0.098, 0.106, -0.008], [0.296, 0.066, 0.078, -0.01], [0.314, 0.001, 0.001, -0.01]]
    : [[0, 0.001, 0.001, 0.038], [0.01, 0.024, 0.026, 0.042], [0.035, 0.058, 0.064, 0.028], [0.075, 0.092, 0.096, 0.012], [0.125, 0.11, 0.111, 0.003], [0.175, 0.113, 0.117, 0], [0.225, 0.11, 0.115, -0.004], [0.265, 0.096, 0.104, -0.008], [0.296, 0.064, 0.076, -0.01], [0.312, 0.001, 0.001, -0.01]];
  const headGeo = loft(HR, 36, 5);
  head.add(M(headGeo, p.skin));
  const surf = surfOf(headGeo.userData.rings), ringX = (y) => ringAt(headGeo.userData.rings, y)[1];
  const eyeY = male ? 0.15 : 0.143, eyeX = 0.05, ew = male ? 0.03 : 0.031, eh = male ? 0.023 : 0.038;
  const iris = p.eyes || (male ? "#C9762B" : "#2FA36B"), lash = "#1B1412";
  const disc = (col, sx, sy, x, y, z) => M(sph(1, 20, 14), col, { basic: true, p: [x, y, z], s: [sx, sy, 0.004], outline: false });
  for (const s of [1, -1]) {
    const ex = s * eyeX, z = surf(ex, eyeY);
    const eye = G(); eye.position.set(ex, eyeY, z + 0.001); eye.rotation.y = s * 0.36; head.add(eye);
    eye.add(disc("#FFFFFF", ew, eh, 0, 0, 0));
    eye.add(disc(shade(iris, -0.16), ew * 0.74, eh * 0.9, -s * 0.002, -eh * 0.06, 0.002));
    eye.add(disc(iris, ew * 0.66, eh * 0.56, -s * 0.002, -eh * 0.34, 0.003));
    eye.add(disc(shade(iris, 0.22), ew * 0.4, eh * 0.2, -s * 0.002, -eh * 0.66, 0.004));
    eye.add(disc("#14100E", ew * 0.3, eh * 0.42, -s * 0.002, -eh * 0.04, 0.005));
    eye.add(disc("#FFFFFF", ew * 0.26, ew * 0.26, -s * 0.002 + ew * 0.3, eh * 0.42, 0.006));
    eye.add(disc("#FFFFFF", ew * 0.12, ew * 0.12, -s * 0.002 - ew * 0.3, -eh * 0.4, 0.006));
    const arc = PI * (male ? 0.72 : 0.8);
    eye.add(M(tor(1, male ? 0.16 : 0.19, 22, 6, arc), lash, { basic: true, p: [0, male ? eh * 0.12 : 0, 0.006], r: [0, 0, (PI - arc) / 2], s: [ew * 1.04, eh * (male ? 0.95 : 1.0), 0.02], outline: false }));
    if (!male) eye.add(M(rbox(0.016, 0.006, 0.004, 0.002), lash, { basic: true, p: [s * ew * 1.02, eh * 0.52, 0.004], r: [0, 0, s * 0.55], outline: false }));
    if (male) eye.add(M(rbox(ew * 1.5, 0.004, 0.004, 0.0015), lash, { basic: true, p: [s * ew * 0.1, -eh * 0.98, 0.004], r: [0, 0, 0], outline: false }));
    const by = eyeY + eh + (male ? 0.022 : 0.016), bz = surf(ex, by);
    head.add(M(rbox(male ? 0.05 : 0.04, male ? 0.008 : 0.005, 0.006, 0.002), shade(p.hair, -0.08), { basic: true, p: [ex * 1.04, by, bz], r: [0, s * 0.36, s * (male ? 0.26 : -0.12)], outline: false }));
    head.add(M(sph(0.026, 14, 10), p.skin, { p: [s * (ringX(0.14) + 0.002), 0.14, -0.014], s: [0.42, 1, 0.7] }));
  }
  const ny = 0.098;
  head.add(M(sph(0.007, 10, 8), shade(p.skin, -0.1), { p: [0, ny, surf(0, ny) + 0.001], s: [0.9, 0.7, 1.2], outline: false }));
  const my = male ? 0.064 : 0.066;
  head.add(M(tor(male ? 0.016 : 0.012, 0.0032, 12, 6, PI * 0.7), "#8A3A3A", { basic: true, p: [male ? 0.004 : 0, my + 0.008, surf(0, my) + 0.0005], r: [-0.25, 0, PI + PI * 0.15 + (male ? 0.16 : 0)], outline: false }));
  if (!male) for (const s of [1, -1]) head.add(M(sph(0.016, 10, 8), "#F7A1AE", { basic: true, p: [s * 0.074, 0.098, surf(0.074, 0.098) - 0.003], s: [1.3, 0.6, 0.2], r: [0, s * 0.6, 0], outline: false }));

  // hair shell gives volume; locks give the style
  const lineY = 0.262, startY = male ? 0.1 : 0.04, puff = male ? 0.016 : 0.018;
  const shellRings = [];
  for (let y = startY; y < 0.3; y += 0.02) {
    const [, a, b, z] = ringAt(headGeo.userData.rings, y), t = Math.min(1, Math.max(0, (y - (lineY - 0.03)) / 0.03));
    shellRings.push([y, a + puff, b + puff + 0.002, z - 0.034 + 0.03 * t]);
  }
  shellRings.unshift([startY - 0.012, shellRings[0][1] * 0.8, shellRings[0][2] * 0.8, shellRings[0][3]]);
  shellRings.push([0.316, 0.075, 0.085, -0.012], [0.336, 0.001, 0.001, -0.012]);
  head.add(M(loft(shellRings, 36, 2), p.hair));
  const hiLite = shade(p.hair, 0.1);
  // a lock hangs from (angle a around the head, height y), pointing down by default
  const lock = (a, y, len, r, tilt, lean = 0.22, rad = 0.1, col = p.hair, flat = 0.5, bend = 0.012) => { const g = G(); g.rotation.y = a; g.position.y = y; head.add(g); g.add(M(tuft(len, r, bend, 0, flat), col, { p: [0, 0, rad], r: [PI - lean, 0, tilt] })); };
  if (male) {
    [[-0.95, 0.105, 0.3], [-0.5, 0.125, -0.2], [-0.12, 0.1, 0.28], [0.26, 0.13, -0.18], [0.66, 0.11, 0.25], [1.05, 0.1, -0.3]].forEach(([a, len, tilt], i) => lock(a, 0.278, len, 0.04, tilt, 0.2, 0.094, i === 3 ? hiLite : p.hair));
    for (const s of [1, -1]) lock(s * 1.5, 0.25, 0.13, 0.034, s * 0.12, 0.12, 0.106);
    for (let i = 0; i < 6; i++) { const a = 2.0 + i * 0.46; lock(a, 0.15, 0.085, 0.04, (i % 2 ? 0.2 : -0.2), -0.25, 0.108); }
    // swept spikes on top and back
    const T = [[-0.07, 0.3, 0.03, -0.5, 0.55], [-0.025, 0.318, 0.04, -0.4, 0.18], [0.03, 0.318, 0.035, -0.45, -0.2], [0.075, 0.3, 0.02, -0.55, -0.6], [-0.05, 0.315, -0.02, -0.95, 0.35], [0.005, 0.325, -0.02, -0.9, 0], [0.055, 0.315, -0.025, -0.95, -0.35], [-0.045, 0.29, -0.075, -1.45, 0.3], [0.045, 0.29, -0.075, -1.45, -0.3], [0, 0.25, -0.11, -1.9, 0], [-0.07, 0.22, -0.095, -2.1, 0.5], [0.07, 0.22, -0.095, -2.1, -0.5]];
    T.forEach(([x, y, z, rx, rz], i) => head.add(M(tuft(i < 4 ? 0.1 : 0.115, 0.044, -0.02, 0, 0.6), p.hair, { p: [x, y, z], r: [rx, 0, rz] })));
  } else {
    [[-0.85, 0.1, 0.16], [-0.42, 0.112, -0.1], [0, 0.105, 0.06], [0.42, 0.112, 0.1], [0.85, 0.1, -0.16]].forEach(([a, len, tilt], i) => lock(a, 0.276, len, 0.042, tilt, 0.2, 0.094, i === 1 ? hiLite : p.hair));
    for (const s of [1, -1]) lock(s * 1.28, 0.262, 0.23, 0.032, s * 0.05, 0.1, 0.104);
    for (let i = 0; i < 7; i++) { const a = 1.9 + i * 0.41; lock(a, 0.12 + (i % 2) * 0.02, 0.11 + (i % 3) * 0.02, 0.04, (i % 2 ? 0.14 : -0.14), 0.05, 0.112, i === 2 ? hiLite : p.hair); }
    head.add(M(tuft(0.05, 0.009, 0.03, 0.008, 0.8), p.hair, { p: [0, 0.328, 0.0], r: [0.1, 0, 0.1] }));
    const tie = G(); tie.position.set(0, 0.292, -0.1); head.add(tie);
    tie.add(M(tor(0.03, 0.013, 18, 8), p.accent, { r: [0.9, 0, 0] }));
    J.tail = tie;
    let parent = tie;
    [[0.05, 0.062], [0.062, 0.056], [0.056, 0.04], [0.04, 0.002]].forEach(([r0, r1], i) => {
      const g = G(); g.position.set(0, i ? -0.105 : -0.01, i ? 0 : -0.012); parent.add(g);
      g.add(M(loft([[0.012, r0 * 0.7, r0 * 0.55], [-0.012, r0, r0 * 0.74], [-0.06, (r0 + r1) / 2 * 1.05, (r0 + r1) / 2 * 0.78], [-0.11, r1, r1 * 0.72], [-0.125, Math.max(0.001, r1 * 0.5), Math.max(0.001, r1 * 0.4)]], 16, 3), p.hair));
      J.tailSegs.push(g); parent = g;
    });
  }
  // cloth headband tied at the back, tails loose
  const bandY = 0.238, [, bx, bz, bzo] = ringAt(headGeo.userData.rings, bandY);
  head.add(M(tor(1, 0.085, 40, 8), p.accent, { p: [0, bandY, bzo - 0.006], r: [PI / 2, 0, 0], s: [bx + puff + 0.004, bz + puff + 0.008, 0.22] }));
  const bk = G(); bk.position.set(0.02, bandY, bzo - 0.006 - (bz + puff + 0.01)); head.add(bk); J.band = bk;
  bk.add(M(sph(0.018, 10, 8), p.accent));
  bk.add(M(tuft(0.2, 0.022, 0.03, 0.03, 0.28), p.accent, { r: [-2.2, 0, 0.25] }));
  bk.add(M(tuft(0.16, 0.02, 0.03, -0.02, 0.28), p.accent, { r: [-2.5, 0, -0.2] }));
  return J;
}


/* ---------------- motion ---------------- */
function resetPose(J) {
  J.body.position.set(0, 0, 0); J.body.rotation.set(0, 0, 0);
  J.hips.position.y = J.D.hip; J.hips.rotation.set(0, 0, 0);
  J.spine.rotation.set(0, 0, 0); J.head.rotation.set(0, 0, 0);
  for (const k of ["sh", "el", "hp", "kn", "an"]) for (const j of J[k]) j.rotation.set(0, 0, 0);
  if (J.tail) { J.tail.rotation.set(0.5, 0, 0); J.tailSegs.forEach((g, i) => g.rotation.set(-0.12 - i * 0.04, 0, 0)); }
}

/** Sprint: whole body pitched forward from the feet, long stride, high heel kick, hard arm drive. */
function sprintCycle(J, p) {
  const sn = Math.sin(p), cs = Math.cos(p);
  J.body.rotation.x = 0.36;
  J.hp[0].rotation.x = -0.3 - sn * 1.05; J.hp[1].rotation.x = -0.3 + sn * 1.05;
  J.kn[0].rotation.x = 0.35 + 1.45 * Math.max(0, cs); J.kn[1].rotation.x = 0.35 + 1.45 * Math.max(0, -cs);
  J.an[0].rotation.x = -0.3 * Math.max(0, cs); J.an[1].rotation.x = -0.3 * Math.max(0, -cs);
  J.sh[0].rotation.x = sn * 1.2; J.sh[1].rotation.x = -sn * 1.2;
  J.sh[0].rotation.z = 0.1; J.sh[1].rotation.z = -0.1;
  J.el[0].rotation.x = -1.5; J.el[1].rotation.x = -1.5;
  J.hips.position.y = J.D.hip - 0.05 + Math.abs(cs) * 0.08;
  J.spine.rotation.x = 0.3; J.spine.rotation.y = sn * 0.2; J.hips.rotation.y = -sn * 0.14;
  J.head.rotation.x = -0.45; J.head.rotation.y = -sn * 0.1;
  if (J.tail) { J.tail.rotation.x = 1.25 + Math.sin(p * 2) * 0.18; J.tail.rotation.z = sn * 0.3; J.tailSegs.forEach((g, i) => { g.rotation.x = -0.05 + Math.sin(p * 2 - i * 0.7) * 0.14; g.rotation.z = Math.sin(p - i * 0.6) * 0.12; }); }
}

const mix = (a, b, d) => a + (b - a) * d;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const rot = (o, x, y, z, d) => { const r = o.rotation; r.set(mix(r.x, x, d), mix(r.y, y, d), mix(r.z, z, d)); };
const mixX = (o, x, d) => { o.rotation.x = mix(o.rotation.x, x, d); };

/**
 * Pose a runner from game state.
 *  runPhase  run cycle in radians
 *  air       0..1, how far into the jump pose
 *  lift      -1..1, vertical speed over take-off speed (1 leaving the ground, -1 landing)
 *  slide     0..1 as the player ducks
 *  dodge     -1..1, lane-change speed, positive toward the model's left hand
 *  time      seconds, drives cloth flutter
 */
export function poseRunner(J, { runPhase, air = 0, lift = 0, slide = 0, dodge = 0, time = 0 }) {
  resetPose(J);
  sprintCycle(J, runPhase);
  if (J.band) J.band.rotation.set(-0.9 + Math.sin(time * 18) * 0.12, Math.sin(time * 9) * 0.25, 0);
  if (J.sash) J.sash.rotation.z = Math.sin(time * 9) * 0.15;

  const a = clamp01(air);
  if (a > 0) {
    // bounding leap: lead knee drives up and out in front, back leg trails, chest stays over the front knee;
    // on the way down the legs reach forward for the landing
    const u = clamp01((lift + 1) / 2);
    mixX(J.body, mix(0.16, 0.42, u), a);
    J.hips.position.y = mix(J.hips.position.y, J.D.hip - 0.02, a); J.hips.rotation.y *= 1 - a;
    mixX(J.hp[0], mix(-1.0, -1.55, u), a); mixX(J.kn[0], mix(0.4, 1.5, u), a); mixX(J.an[0], 0.1, a);
    mixX(J.hp[1], mix(-0.5, 0.8, u), a); mixX(J.kn[1], mix(0.55, 1.0, u), a); mixX(J.an[1], mix(0, 0.5, u), a);
    rot(J.sh[0], mix(0.7, 1.25, u), 0, 0.2, a); rot(J.sh[1], mix(-0.9, -1.6, u), 0, -0.2, a);
    mixX(J.el[0], -0.7, a); mixX(J.el[1], -1.1, a);
    rot(J.spine, 0.22, mix(0, -0.2, u), 0, a); rot(J.head, mix(-0.3, -0.6, u), 0, 0, a);
    if (J.tail) mixX(J.tail, mix(2.0, 1.2, u), a);
  }

  const d = clamp01(slide);
  if (d > 0) {
    // feet-first slide flicked onto one hip: the body rolls about a quarter turn so the chest faces sideways,
    // lead leg straight out, top knee bent, lower hand skimming the ground
    const flick = d + Math.sin(d * PI) * 0.2;
    const hy = mix(J.hips.position.y, 0.25, d);
    J.hips.position.y = hy; J.hips.rotation.y *= 1 - d;
    mixX(J.hips, -0.95, d);
    mixX(J.hp[0], -0.6, d); mixX(J.kn[0], 0.12, d); mixX(J.an[0], 0.35, d);
    mixX(J.hp[1], -1.25, d); mixX(J.kn[1], 2.2, d); mixX(J.an[1], -0.25, d);
    rot(J.spine, 0.45, -0.2, 0, d); rot(J.head, 0.4, 0.5, -0.45, d);
    rot(J.sh[0], -0.5, 0, 0.9, d); mixX(J.el[0], -0.5, d);
    rot(J.sh[1], 0.9, 0, -0.5, d); mixX(J.el[1], -0.9, d);
    const roll = SLIDE_ROLL * flick;
    J.body.rotation.set(mix(J.body.rotation.x, 0, d), 0, roll);
    // keep the hip where it was while the body rolls round it, then settle it onto the ground
    J.body.position.set(Math.sin(roll) * hy, 0, 0.25 * d);
    J.body.position.y = mix(hy, 0.2, d) - Math.cos(roll) * hy;
    if (J.tail) mixX(J.tail, 1.7, d);
  }

  const g = Math.max(-1, Math.min(1, dodge)) * (1 - d);
  if (g !== 0) {
    // side-step flick: the body snaps side-on toward the new lane and leans into it
    const m = Math.abs(g);
    J.body.rotation.y = g * DODGE_TURN;
    J.body.rotation.z += -g * 0.3;
    J.body.rotation.x *= 1 - 0.5 * m;
    J.spine.rotation.y += -g * 0.3;
    J.head.rotation.y += -g * 0.9;
    J.sh[0].rotation.z += 0.5 * m; J.sh[1].rotation.z -= 0.5 * m;
  }
}

/** Quarter turn onto the hip in the slide, and side-on in a dodge. */
export const SLIDE_ROLL = 1.35;
export const DODGE_TURN = 1.4;

export { buildRunner };
