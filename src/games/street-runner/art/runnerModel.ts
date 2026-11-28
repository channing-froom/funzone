// @ts-nocheck
/**
 * Kip and Juno, the Street Runner characters, built from three.js geometry.
 * Ported from the character design sheet,
 * which is the place to iterate on the look. Type checking is off for this file
 * because it is a direct port of that page's builder; the typed surface is the
 * three exports at the bottom.
 */
import { THREE, PI, C, rbox, sph, cap, cyl, cone, tor, G, M, shade, loft, ringAt, surfOf, tuft, scaleR, smoothRings } from "./kit";

export const RUNNERS = {
  kip:  { name: "Kip",  build: "m", jacket: "#2F5BD8", accent: "#FF7A1A", pants: "#2B3140", shoes: "#2B3140", skin: "#B7794F", hair: "#1B1412", head: 1.0, bulk: 1.0, eyes: "#C9762B" },
  juno: { name: "Juno", build: "f", jacket: "#7B3FE4", accent: "#FF4FA3", pants: "#26304F", shoes: "#2B3140", skin: "#E8B08A", hair: "#C4552B", head: 1.0, bulk: 0.96, eyes: "#2FA36B" },
};

/* ---------------- runners ---------------- */
function buildRunner(p) {
  const male = p.build === "m", dark = "#22262E";
  const D = male
    ? { hip: 0.87, L1: 0.41, L2: 0.35, legX: 0.088, sx: 0.192, sy: 0.372, ua: 0.27, fa: 0.24, limb: 1, headY: 0.47 }
    : { hip: 0.85, L1: 0.4, L2: 0.34, legX: 0.08, sx: 0.152, sy: 0.336, ua: 0.25, fa: 0.225, limb: 0.84, headY: 0.43 };
  const B = p.bulk ?? 1.0; D.sx *= 1 + (B - 1) * 0.85; D.legX *= 1 + (B - 1) * 0.6; D.limb *= B;
  const root = G(), body = G(); root.add(body);
  const hips = G(); hips.position.y = D.hip; body.add(hips);
  const J = { root, body, hips, sh: [], el: [], hp: [], kn: [], an: [], tail: null, tailSegs: [], male, D };
  const ell = (rx, rz, r, col, y, o = {}) => M(tor(1, r / Math.min(rx, rz), 36, 8), col, { p: [0, y, o.z || 0], r: [PI / 2, 0, 0], s: [rx, rz, Math.min(rx, rz)], outline: o.outline });

  // pelvis
  const pw = (male ? 0.158 : 0.16) * B;
  hips.add(M(loft([[-0.15, 0.03, 0.03], [-0.11, pw * 0.86, 0.098], [-0.04, pw, 0.112, -0.008], [0.03, pw * 0.86, 0.092, -0.004], [0.08, pw * 0.66, 0.076], [0.11, 0.05, 0.05]].map((r, i) => [r[0], r[1], r[2] * (i > 0 ? B : 1), r[3] || 0])), p.pants));

  // torso: one continuous form. Waist, ribs, then a shoulder line that slopes up into the neck,
  // with a gentle S-curve front to back so the figure has posture even standing still.
  const spine = G(); spine.position.y = 0.06; hips.add(spine); J.spine = spine;
  let torsoRings = male
    ? [[-0.078, 0.1, 0.07, -0.006], [-0.07, 0.166, 0.12, -0.006], [0.0, 0.16, 0.114, -0.004], [0.08, 0.146, 0.098, 0.002], [0.18, 0.162, 0.104, 0.006], [0.27, 0.186, 0.108, 0.006], [0.335, 0.204, 0.104, 0], [0.378, 0.196, 0.094, -0.006], [0.412, 0.14, 0.078, -0.01], [0.44, 0.08, 0.06, -0.01], [0.47, 0.05, 0.045, -0.008]]
    : [[-0.078, 0.1, 0.07, -0.006], [-0.07, 0.168, 0.12, -0.006], [0.0, 0.15, 0.108, -0.004], [0.07, 0.118, 0.086, 0.002], [0.16, 0.128, 0.096, 0.008], [0.24, 0.146, 0.102, 0.01], [0.3, 0.162, 0.096, 0.002], [0.34, 0.156, 0.086, -0.005], [0.372, 0.108, 0.07, -0.008], [0.4, 0.062, 0.05, -0.008], [0.43, 0.04, 0.04, -0.007]];
  torsoRings = scaleR(torsoRings, 1 + (B - 1) * 0.85, B);
  spine.add(M(loft(torsoRings, 32), p.jacket));
  // neck and a slim collar trim
  const nk = (male ? 0.062 : 0.05) * (1 + (B - 1) * 0.6);
  spine.add(M(loft([[D.headY - 0.1, nk * 1.3, nk * 1.2, -0.012], [D.headY - 0.04, nk, nk, -0.006], [D.headY + 0.05, nk * 0.95, nk * 0.95, 0]], 18), p.skin));

  // arms: the upper arm starts inside the shoulder line, under a short sleeve in the top's colour
  const k = D.limb;
  for (const s of [1, -1]) {
    const sh = G(); sh.position.set(s * D.sx, D.sy, -0.006); spine.add(sh);
    sh.add(M(loft(scaleR([[0.04, 0.02, 0.02], [0.02, 0.046, 0.05], [-0.03, 0.054, 0.058], [-0.1, 0.053, 0.056, 0.003], [-0.18, 0.047, 0.049, 0.002], [-D.ua + 0.01, 0.042, 0.044], [-D.ua - 0.03, 0.02, 0.02]], k), 20), p.skin));
    sh.add(M(loft(scaleR([[0.052, 0.02, 0.02], [0.03, 0.052, 0.056], [-0.02, 0.062, 0.066], [-0.08, 0.062, 0.065, 0.003], [-0.118, 0.06, 0.063, 0.003], [-0.122, 0.04, 0.04, 0.003]], k), 20, 3), p.jacket));
    sh.add(ell(0.0575 * k, 0.0605 * k, 0.0075, p.accent, -0.116 * k, { z: 0.003 * k, outline: false }));
    const el = G(); el.position.y = -D.ua; sh.add(el);
    el.add(M(loft(scaleR([[0.03, 0.02, 0.02], [0.005, 0.043, 0.045], [-0.05, 0.048, 0.047, 0.003], [-0.13, 0.04, 0.038], [-D.fa + 0.01, 0.03, 0.027], [-D.fa - 0.02, 0.015, 0.015]], k), 20), p.skin));
    const hd = G(); hd.position.y = -D.fa; el.add(hd);
    const hc = p.skin, hs = male ? 1.2 : 1.06;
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

  // legs: full thigh, narrow knee, calf set back, slim ankle, tapered trousers and trainers
  for (const s of [1, -1]) {
    const hp = G(); hp.position.set(s * D.legX, -0.04, 0); hips.add(hp);
    const tk = (male ? 1 : 0.94) * (1 + (B - 1) * 0.9);
    hp.add(M(loft(scaleR([[0.06, 0.03, 0.03], [0.02, 0.078, 0.088], [-0.07, 0.083, 0.096, 0.004], [-0.19, 0.072, 0.084, 0.008], [-0.31, 0.056, 0.064, 0.004], [-D.L1 + 0.01, 0.05, 0.055], [-D.L1 - 0.04, 0.03, 0.03]], tk), 22), p.pants));
    const kn = G(); kn.position.y = -D.L1; hp.add(kn);
    kn.add(M(loft(scaleR([[0.045, 0.03, 0.03], [0.005, 0.05, 0.055], [-0.08, 0.052, 0.064, -0.014], [-0.17, 0.045, 0.054, -0.012], [-0.26, 0.036, 0.04, -0.004], [-D.L2 + 0.05, 0.034, 0.037, -0.002], [-D.L2 + 0.03, 0.02, 0.02, -0.002]], tk), 22), p.pants));
    kn.add(ell(0.0345 * tk, 0.0375 * tk, 0.0095, shade(p.pants, 0.08), -D.L2 + 0.052, { z: -0.002 * tk }));
    kn.add(M(loft([[-D.L2 - 0.01, 0.024, 0.027], [-D.L2 + 0.06, 0.026, 0.03]], 14, 1), p.skin, { outline: false }));
    const an = G(); an.position.y = -D.L2; kn.add(an);
    const floor = -(D.hip - 0.04 - D.L1 - D.L2), zo = (y) => -y - 0.0; // loft z-offset that puts a ring's centre at height y after the turn
    const up = (rings) => loft(rings.map(([z, rx, ry, y]) => [z, rx, ry, zo(y)]), 22).rotateX(PI / 2);
    const f = floor;
    an.add(M(up([[-0.082, 0.008, 0.01, f + 0.045], [-0.074, 0.036, 0.036, f + 0.045], [-0.04, 0.044, 0.046, f + 0.05], [0.0, 0.046, 0.048, f + 0.05], [0.05, 0.049, 0.038, f + 0.042], [0.1, 0.051, 0.03, f + 0.035], [0.145, 0.046, 0.025, f + 0.03], [0.175, 0.03, 0.018, f + 0.026], [0.186, 0.004, 0.004, f + 0.024]]), p.shoes));
    an.add(M(up([[-0.088, 0.01, 0.006, f + 0.012], [-0.078, 0.04, 0.012, f + 0.012], [-0.03, 0.048, 0.012, f + 0.012], [0.1, 0.055, 0.012, f + 0.012], [0.16, 0.046, 0.012, f + 0.012], [0.186, 0.03, 0.012, f + 0.014], [0.194, 0.006, 0.006, f + 0.016]]), C.white));
    an.add(M(up([[0.118, 0.01, 0.01, f + 0.033], [0.125, 0.049, 0.026, f + 0.033], [0.15, 0.046, 0.025, f + 0.031], [0.177, 0.03, 0.0185, f + 0.027], [0.188, 0.004, 0.004, f + 0.025]]), p.accent, { outline: false, s: [1.02, 1.03, 1.02] }));
    an.add(ell(0.039, 0.04, 0.009, p.accent, f + 0.094, { z: -0.004, outline: false }));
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

  // hair: a close cap for volume, then big chunky locks that carry the style
  const lineY = 0.262, startY = 0.1, puff = 0.012;
  const shellRings = [];
  for (let y = startY; y < 0.3; y += 0.02) {
    const [, a, b, z] = ringAt(headGeo.userData.rings, y), t = Math.min(1, Math.max(0, (y - (lineY - 0.03)) / 0.03));
    shellRings.push([y, a + puff, b + puff + 0.002, z - 0.034 + 0.03 * t]);
  }
  shellRings.unshift([startY - 0.02, shellRings[0][1] * 0.7, shellRings[0][2] * 0.7, shellRings[0][3]]);
  shellRings.push([0.316, 0.075, 0.085, -0.012], [0.336, 0.001, 0.001, -0.012]);
  head.add(M(loft(shellRings, 36, 2), p.hair));
  const hiLite = shade(p.hair, 0.1);
  // a lock hangs from (angle a around the head, height y), pointing down by default
  const lock = (a, y, len, r, tilt, lean = 0.22, rad = 0.1, col = p.hair, flat = 0.5, bend = 0.012) => { const g = G(); g.rotation.y = a; g.position.y = y; head.add(g); g.add(M(tuft(len, r, bend, 0, flat), col, { p: [0, 0, rad], r: [PI - lean, 0, tilt] })); };
  // a spike grows out of the skull at (x, y, z), tipped back by rx and sideways by rz
  const spike = (x, y, z, rx, rz, len, r, col = p.hair, bend = -0.03) => head.add(M(tuft(len, r, bend, 0, 0.62), col, { p: [x, y, z], r: [rx, 0, rz] }));
  if (male) {
    // jagged fringe: five wedges, the longest dropping between the brows
    [[-0.92, 0.1, 0.34], [-0.46, 0.135, -0.22], [-0.04, 0.165, 0.2], [0.42, 0.13, -0.3], [0.9, 0.105, 0.3]].forEach(([a, len, tilt], i) => lock(a, 0.284, len, 0.056, tilt, 0.26, 0.09, i === 2 ? hiLite : p.hair, 0.42));
    for (const s of [1, -1]) lock(s * 1.5, 0.25, 0.12, 0.036, s * 0.16, 0.1, 0.104);
    // crown of big swept-back spikes, in rows from the hairline to the nape
    [[-0.085, 0.292, 0.035, -0.3, 0.8, 0.16], [-0.03, 0.312, 0.045, -0.2, 0.28, 0.19], [0.035, 0.312, 0.04, -0.25, -0.3, 0.18], [0.09, 0.29, 0.03, -0.3, -0.85, 0.16],
     [-0.06, 0.312, -0.02, -0.8, 0.5, 0.2], [0.005, 0.325, -0.02, -0.7, 0, 0.23], [0.065, 0.312, -0.025, -0.8, -0.5, 0.2],
     [-0.07, 0.28, -0.075, -1.3, 0.55, 0.19], [0, 0.292, -0.085, -1.25, 0, 0.2], [0.07, 0.28, -0.075, -1.3, -0.55, 0.19],
     [-0.06, 0.21, -0.1, -1.85, 0.45, 0.15], [0.005, 0.205, -0.11, -1.95, 0, 0.16], [0.065, 0.21, -0.1, -1.85, -0.45, 0.15],
     [-0.105, 0.24, -0.02, -0.7, 1.25, 0.14], [0.105, 0.24, -0.02, -0.7, -1.25, 0.14]]
      .forEach(([x, y, z, rx, rz, len], i) => spike(x, y, z, rx, rz * 0.8 - 0.3, len * 0.72, 0.062, i === 5 ? hiLite : p.hair, -0.045));
  } else {
    // soft side-swept fringe, long locks framing the face, a full back and a big high ponytail
    [[-0.9, 0.12, 0.3], [-0.5, 0.145, 0.22], [-0.08, 0.15, 0.3], [0.36, 0.13, -0.12], [0.84, 0.12, -0.3]].forEach(([a, len, tilt], i) => lock(a, 0.284, len, 0.058, tilt, 0.26, 0.09, i === 1 ? hiLite : p.hair, 0.42));
    for (const s of [1, -1]) lock(s * 1.3, 0.266, 0.25, 0.052, s * 0.05, 0.08, 0.098, p.hair, 0.42, 0.03);
    for (let i = 0; i < 7; i++) { const a = 1.85 + i * 0.43; lock(a, 0.17, 0.15 + (i % 2) * 0.03, 0.056, (i % 2 ? 0.16 : -0.16), -0.05, 0.104, i === 2 ? hiLite : p.hair); }
    head.add(M(tuft(0.075, 0.011, 0.045, 0.012, 0.8), p.hair, { p: [0, 0.326, 0.01], r: [0.1, 0, 0.1] }));
    const tie = G(); tie.position.set(0, 0.3, -0.095); head.add(tie);
    tie.add(M(tor(0.034, 0.015, 18, 8), p.accent, { r: [0.9, 0, 0] }));
    J.tail = tie;
    // one full ponytail with a couple of flicked ends
    tie.add(M(loft([[0.0, 0.03, 0.03], [-0.04, 0.062, 0.052, -0.004], [-0.13, 0.086, 0.066, -0.012], [-0.25, 0.08, 0.06, -0.022], [-0.35, 0.052, 0.04, -0.022], [-0.43, 0.004, 0.004, -0.012]], 24), p.hair));
    tie.add(M(tuft(0.16, 0.04, -0.03, 0.03, 0.6), hiLite, { p: [0.04, -0.27, -0.02], r: [PI - 0.15, 0, 0.3] }));
    tie.add(M(tuft(0.15, 0.04, -0.03, -0.03, 0.6), p.hair, { p: [-0.045, -0.26, -0.02], r: [PI - 0.1, 0, -0.35] }));
  }
  return J;
}


/* ---------------- motion ---------------- */
function resetPose(J) {
  J.body.position.set(0, 0, 0); J.body.rotation.set(0, 0, 0);
  J.hips.position.set(0, J.D.hip, 0); J.hips.rotation.set(0, 0, 0);
  J.spine.rotation.set(0, 0, 0); J.head.rotation.set(0, 0, 0);
  for (const k of ["sh", "el", "hp", "kn", "an"]) for (const j of J[k]) j.rotation.set(0, 0, 0);
  if (J.tail) { J.tail.rotation.set(0.5, 0, 0); J.tailSegs.forEach((g, i) => g.rotation.set(-0.12 - i * 0.04, 0, 0)); }
}

/** Standing ready: weight on one leg, hips and shoulders tilted against each other, chest up, arms loose. */
export function standPose(J, time = 0) {
  resetPose(J);
  const br = Math.sin(time * 1.8), m = J.male ? 1 : -1;
  J.hips.position.x = m * 0.022; J.hips.position.y = J.D.hip - 0.012;
  J.hips.rotation.set(0.03, m * -0.16, m * 0.07);
  J.hp[0].rotation.set(m > 0 ? 0.02 : -0.16, 0.1, (m > 0 ? -0.1 : 0.05)); J.kn[0].rotation.x = m > 0 ? 0.04 : 0.3; J.an[0].rotation.x = m > 0 ? -0.05 : -0.16;
  J.hp[1].rotation.set(m > 0 ? -0.16 : 0.02, -0.1, (m > 0 ? -0.05 : 0.1)); J.kn[1].rotation.x = m > 0 ? 0.3 : 0.04; J.an[1].rotation.x = m > 0 ? -0.16 : -0.05;
  J.an[0].rotation.z = -J.hp[0].rotation.z - m * 0.07; J.an[1].rotation.z = -J.hp[1].rotation.z - m * 0.07;
  J.spine.rotation.set(-0.07 + br * 0.012, m * 0.2, m * -0.11);
  J.head.rotation.set(0.04, m * 0.1, m * 0.05);
  J.sh[0].rotation.set(0.1, 0, 0.16 + br * 0.01); J.el[0].rotation.x = -0.35;
  J.sh[1].rotation.set(-0.06, 0, -0.16 - br * 0.01); J.el[1].rotation.x = -0.28;
  if (J.tail) J.tail.rotation.set(0.45 + br * 0.03, 0, m * 0.05);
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
