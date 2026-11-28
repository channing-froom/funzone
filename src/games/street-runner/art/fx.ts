import * as THREE from "three";
import { createRng } from "../../../platform/rng";

/** Effect randomness (seeded, so runs replay the same; never Math.random()). */
const rng = createRng(0xf00d);
const rand = (lo: number, hi: number) => lo + (hi - lo) * rng.next();

export interface BurstOpts {
  color: THREE.ColorRepresentation;
  count?: number;
  speed?: number;
  up?: number;
  spread?: number;
  life?: number;
  gravity?: number;
  size?: number;
  drag?: number;
  /** Extra drift along z (m/s): positive streams back toward the camera like dust behind a runner. */
  back?: number;
}

/**
 * One draw call of soft round particles for dust, sparkles and impacts. Lives near the
 * runner, so it skips the curved-world bend.
 */
export class Particles {
  readonly points: THREE.Points;
  private n = 0;
  private pos: Float32Array;
  private vel: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private baseSize: Float32Array;
  private c = new THREE.Color();

  constructor(private max = 600) {
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.baseSize = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("size", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("alpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    const m = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 400 } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying vec3 vColor; varying float vAlpha; uniform float scale;
        void main(){ vColor = color; vAlpha = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vColor; varying float vAlpha;
        void main(){ vec2 p = gl_PointCoord - 0.5; float d = length(p); if (d > 0.5) discard; gl_FragColor = vec4(vColor, vAlpha * smoothstep(0.5, 0.2, d));
        #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.userData.noBend = true;
    this.points.renderOrder = 5;
  }

  /** Point size scale follows the canvas height so particles look the same on every screen. */
  setViewHeight(px: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = px * 0.6;
  }

  burst(x: number, y: number, z: number, o: BurstOpts): void {
    const count = o.count ?? 12;
    this.c.set(o.color);
    for (let k = 0; k < count; k++) {
      if (this.n >= this.max) return;
      const i = this.n++;
      const a = rand(0, Math.PI * 2), sp = (o.speed ?? 2) * rand(0.4, 1), sx = o.spread ?? 1;
      this.pos.set([x + rand(-0.1, 0.1) * sx, y, z + rand(-0.1, 0.1) * sx], i * 3);
      this.vel.set([Math.cos(a) * sp * sx, (o.up ?? 1.5) * rand(0.5, 1.2), Math.sin(a) * sp * 0.6 + (o.back ?? 0)], i * 3);
      const tint = rand(0.85, 1.1);
      this.col.set([this.c.r * tint, this.c.g * tint, this.c.b * tint], i * 3);
      this.maxLife[i] = this.life[i] = (o.life ?? 0.6) * rand(0.6, 1.1);
      this.grav[i] = o.gravity ?? 6;
      this.drag[i] = o.drag ?? 2;
      this.baseSize[i] = (o.size ?? 0.15) * rand(0.7, 1.3);
    }
  }

  update(dt: number): void {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // swap the last live particle into this slot
        const j = --this.n;
        if (i !== j) {
          for (const arr of [this.pos, this.vel, this.col]) arr.copyWithin(i * 3, j * 3, j * 3 + 3);
          for (const arr of [this.life, this.maxLife, this.grav, this.drag, this.baseSize]) arr[i] = arr[j];
        }
        continue;
      }
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= k;
      this.vel[i * 3 + 2] *= k;
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      for (let a = 0; a < 3; a++) this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt;
      if (this.pos[i * 3 + 1] < 0.02) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3 + 1] = 0; }
      const u = this.life[i] / this.maxLife[i];
      this.alpha[i] = Math.min(1, u * 2.5);
      this.size[i] = this.baseSize[i] * (0.6 + 0.6 * (1 - u));
      i++;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    for (const name of ["position", "color", "size", "alpha"]) (g.attributes[name] as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** A flat five-point star. */
export function starGeometry(r = 0.09): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2, rr = i % 2 ? r * 0.45 : r;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i) s.lineTo(x, y); else s.moveTo(x, y);
  }
  return new THREE.ShapeGeometry(s);
}

/** Dizzy stars that circle the runner's head while they are knocked down. */
export class DizzyStars {
  readonly group = new THREE.Group();
  private mat = new THREE.MeshBasicMaterial({ color: "#FFFFFF", transparent: true, side: THREE.DoubleSide, depthWrite: false });
  constructor() {
    const g = starGeometry();
    for (let i = 0; i < 5; i++) this.group.add(new THREE.Mesh(g, this.mat));
    this.group.visible = false;
    this.group.userData.noBend = true;
    this.group.children.forEach((c) => (c.userData.noBend = true));
  }

  update(at: THREE.Vector3 | null, t: number, strength: number): void {
    this.group.visible = !!at && strength > 0.01;
    if (!at || !this.group.visible) return;
    this.group.position.copy(at);
    this.mat.opacity = strength;
    this.group.children.forEach((c, i) => {
      const a = t * 5 + (i / 5) * Math.PI * 2;
      c.position.set(Math.cos(a) * 0.42, 0.3 + Math.sin(a * 2) * 0.05, Math.sin(a) * 0.42);
      c.rotation.set(0, -a, 0);
    });
  }
}
