import * as THREE from "three";
import { createRng } from "../../../platform/rng";

/** Sky and light colours per stage: the day moves on as the run gets faster. */
export interface Palette {
  top: string;
  horizon: string;
  ground: string;
  sun: string;
  sunI: number;
  hemiSky: string;
  hemiGround: string;
  hemiI: number;
  cloud: string;
  skyline: string;
}

export const PALETTES: Palette[] = [
  // warm-up · fresh morning
  { top: "#6FA8DC", horizon: "#D7EAF3", ground: "#C9DCC0", sun: "#FFF1DC", sunI: 1.9, hemiSky: "#DCEBFA", hemiGround: "#7D8A6A", hemiI: 1.25, cloud: "#FFFFFF", skyline: "#A9C3D6" },
  // jog · bright midday
  { top: "#4E8FD6", horizon: "#CBE5F5", ground: "#C4D8BC", sun: "#FFFFFF", sunI: 2.1, hemiSky: "#E2EEFB", hemiGround: "#7A8868", hemiI: 1.3, cloud: "#FFFFFF", skyline: "#9DB9D0" },
  // run · golden afternoon
  { top: "#5C84C8", horizon: "#F6D9B5", ground: "#D9CDB0", sun: "#FFD9A8", sunI: 2.0, hemiSky: "#F3E4D2", hemiGround: "#7E7460", hemiI: 1.15, cloud: "#FFF0DE", skyline: "#B6A9B8" },
  // sprint · sunset
  { top: "#4A5BA8", horizon: "#F7B08A", ground: "#C9A894", sun: "#FFB98A", sunI: 1.8, hemiSky: "#F0CDBE", hemiGround: "#6E5E5A", hemiI: 1.05, cloud: "#FFD5C2", skyline: "#9C8AA6" },
];

const lerpPalette = (() => {
  const a = new THREE.Color(), b = new THREE.Color();
  return (out: Record<string, THREE.Color | number>, p: Palette, q: Palette, k: number) => {
    for (const key of Object.keys(p) as (keyof Palette)[]) {
      const va = p[key], vb = q[key];
      if (typeof va === "number") out[key] = va + ((vb as number) - va) * k;
      else (out[key] as THREE.Color).copy(a.set(va)).lerp(b.set(vb as string), k);
    }
  };
})();

/** A soft cloud drawn once on a canvas. */
function cloudTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const g = c.getContext("2d")!;
  const rng = createRng(77);
  for (let i = 0; i < 14; i++) {
    const x = 50 + rng.next() * 156, y = 70 + (rng.next() - 0.5) * 30, r = 22 + rng.next() * 28;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, "rgba(255,255,255,0.95)");
    grd.addColorStop(0.6, "rgba(255,255,255,0.8)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Gradient sky dome, drifting clouds and a far skyline silhouette. Everything here follows
 * the camera and skips the curved-world bend, so it reads as "far away".
 */
export class Sky {
  readonly group = new THREE.Group();
  readonly colors: Record<string, THREE.Color | number> = {};
  private dome: THREE.Mesh;
  private clouds: THREE.Mesh[] = [];
  private cloudMat: THREE.MeshBasicMaterial;
  private skylineMat: THREE.MeshBasicMaterial;
  private from = 0;
  private to = 0;
  private k = 1;

  constructor() {
    for (const key of Object.keys(PALETTES[0])) this.colors[key] = typeof PALETTES[0][key as keyof Palette] === "number" ? 0 : new THREE.Color();
    lerpPalette(this.colors, PALETTES[0], PALETTES[0], 0);
    const c = this.colors as Record<string, THREE.Color>;
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(170, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: { top: { value: c.top }, horizon: { value: c.horizon }, ground: { value: c.ground } },
        vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; varying vec3 vDir;
          void main(){ float h = vDir.y; vec3 col = h > 0.0 ? mix(horizon, top, pow(smoothstep(0.0, 0.7, h), 0.8)) : mix(horizon, ground, smoothstep(0.0, -0.15, h));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
          }`,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    this.dome.renderOrder = -10;
    this.group.add(this.dome);

    // skyline: a ring of flat building silhouettes just inside the dome
    this.skylineMat = new THREE.MeshBasicMaterial({ color: c.skyline, fog: false, transparent: true, opacity: 0.9, depthWrite: false });
    const rng = createRng(4242);
    const boxes: THREE.BufferGeometry[] = [];
    for (let a = -1.35; a < 1.35; a += 0.035 + rng.next() * 0.05) {
      const w = 3 + rng.next() * 6, h = 4 + rng.next() * 16 * (1 - Math.abs(a) * 0.35);
      const g = new THREE.PlaneGeometry(w, h);
      g.translate(0, h / 2 - 2, 0);
      g.rotateY(-a);
      g.translate(Math.sin(a) * 150, 0, -Math.cos(a) * 150);
      boxes.push(g);
      if (rng.next() < 0.25) { // a slim tower or spire now and then
        const t = new THREE.PlaneGeometry(1.2, h + 8);
        t.translate(w * 0.2, (h + 8) / 2 - 2, 0);
        t.rotateY(-a);
        t.translate(Math.sin(a) * 150, 0, -Math.cos(a) * 150);
        boxes.push(t);
      }
    }
    const skyline = new THREE.Mesh(mergeAll(boxes), this.skylineMat);
    skyline.renderOrder = -9;
    this.group.add(skyline);

    // clouds
    this.cloudMat = new THREE.MeshBasicMaterial({ map: cloudTexture(), transparent: true, depthWrite: false, fog: false, color: c.cloud });
    const cg = new THREE.PlaneGeometry(1, 0.5);
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(cg, this.cloudMat);
      const s = 30 + rng.next() * 30;
      m.scale.set(s, s, 1);
      m.userData.a = -1.2 + i * 0.3 + rng.next() * 0.15;
      m.userData.h = 28 + rng.next() * 30;
      m.renderOrder = -8;
      this.clouds.push(m);
      this.group.add(m);
    }
    this.group.traverse((o) => (o.userData.noBend = true));
  }

  /** Move toward the palette for this stage over a few seconds. */
  setStage(i: number): void {
    const want = Math.max(0, Math.min(PALETTES.length - 1, i));
    if (want === this.to) return;
    this.from = this.to;
    this.to = want;
    this.k = 0;
  }

  /** Jump straight to a stage's palette (new run). */
  reset(i = 0): void {
    this.from = this.to = i;
    this.k = 1;
    lerpPalette(this.colors, PALETTES[i], PALETTES[i], 0);
  }

  update(dt: number, camera: THREE.Camera, time: number): void {
    if (this.k < 1) {
      this.k = Math.min(1, this.k + dt / 4);
      const e = this.k * this.k * (3 - 2 * this.k);
      lerpPalette(this.colors, PALETTES[this.from], PALETTES[this.to], e);
    }
    const c = this.colors as Record<string, THREE.Color>;
    this.cloudMat.color.copy(c.cloud);
    this.skylineMat.color.copy(c.skyline);
    this.group.position.set(camera.position.x, 0, camera.position.z);
    for (const m of this.clouds) {
      const a = m.userData.a + time * 0.004;
      const aa = ((a + 1.4) % 2.8) - 1.4;
      m.position.set(Math.sin(aa) * 140, m.userData.h, -Math.cos(aa) * 140);
      m.lookAt(0, m.userData.h, 0);
    }
  }
}

function mergeAll(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of gs) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const idx: number[] = [];
  let o = 0;
  for (const g of gs) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    const gi = g.index!.array;
    for (let i = 0; i < gi.length; i++) idx.push(gi[i] + o);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setIndex(idx);
  return out;
}
