import * as THREE from "three";
import { createRng } from "../../platform/rng";
import { CFG, KINDS, type Kind, laneX } from "./config";
import type { Runner } from "./Runner";
import { VrmRunner } from "./art/VrmRunner";
import { runnerPose } from "./art/runnerPose";
import { RUNNERS, buildRunner, poseRunner } from "./art/runnerModel";

/** The model is authored about 1.95 m tall; this brings it to the runner's hit height. */
const RUNNER_SCALE = 0.92;
/** Lane-change speed (m/s) at which the dodge turn is fully side-on. */
const DODGE_FULL_SPEED = Math.abs(laneX(1) - laneX(0)) * 5;

type RunnerId = keyof typeof RUNNERS;
const RUNNER_KEY = "funzone-runner";

/** `?runner=kip` or `?runner=juno` picks the character and is remembered for next time. */
function pickRunner(): RunnerId {
  const valid = (v: string | null): v is RunnerId => v !== null && v in RUNNERS;
  try {
    const asked = new URLSearchParams(location.search).get("runner");
    if (valid(asked)) {
      localStorage.setItem(RUNNER_KEY, asked);
      return asked;
    }
    const saved = localStorage.getItem(RUNNER_KEY);
    if (valid(saved)) return saved;
  } catch {
    // storage can be blocked; fall through to the default
  }
  return "kip";
}

const COL = {
  sky: 0xbfdceb,
  road: 0x5b6573,
  lane: 0xf4f6f8,
  walk: 0xc9ced6,
  grass: 0x7fb069,
  jump: 0xe0a100,
  duck: 0x14a3ad,
  dodge: 0xc8424f,
  post: 0x6b7686,
  coin: 0xf2c744,
  skin: 0x152232,
  shirt: 0x0a6f77,
  shadow: 0x000000,
};

const mat = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });
const M = {
  jump: mat(COL.jump),
  duck: mat(COL.duck),
  dodge: mat(COL.dodge),
  post: mat(COL.post),
  dark: mat(0x1d2633),
  window: mat(0xdfe8f0),
  puddle: new THREE.MeshLambertMaterial({ color: 0x3fa7c4, transparent: true, opacity: 0.75 }),
  leaf: mat(0x3f8f4f),
  coin: new THREE.MeshLambertMaterial({ color: COL.coin, emissive: 0x5a4300 }),
  skin: mat(COL.skin),
  shirt: mat(COL.shirt),
};

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = h / 2, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  return mesh;
}

/** Grey-box obstacle meshes. Colour always encodes the action (yellow jump, teal duck, red dodge). */
function buildObstacle(kind: Kind): THREE.Object3D {
  const g = new THREE.Group();
  switch (kind) {
    case "hurdle":
      g.add(box(1.6, 0.18, 0.12, M.jump, 0, 0.5), box(0.08, 0.6, 0.08, M.post, -0.75), box(0.08, 0.6, 0.08, M.post, 0.75));
      break;
    case "puddle": {
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.8, 20), M.puddle);
      m.rotation.x = -Math.PI / 2;
      m.scale.set(1, 1.0, 1);
      m.position.y = 0.02;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 0.95, 20), M.jump);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.015;
      g.add(m, ring);
      break;
    }
    case "bump": {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.7, 12, 1, false, 0, Math.PI), M.jump);
      m.rotation.z = Math.PI / 2;
      m.rotation.y = Math.PI / 2;
      g.add(m);
      break;
    }
    case "board":
      g.add(box(0.9, 0.7, 0.12, M.jump, 0, 0.35), box(0.6, 0.06, 0.13, M.dark, 0, 0.45));
      break;
    case "awning":
      g.add(box(1.8, 0.25, 0.9, M.duck, 0, 1.35), box(0.08, 1.35, 0.08, M.post, -0.85, 0.675, 0.4), box(0.08, 1.35, 0.08, M.post, 0.85, 0.675, 0.4));
      break;
    case "sign":
      g.add(box(1.8, 0.08, 0.08, M.post, 0, 2.3), box(1.2, 0.6, 0.12, M.duck, 0, 1.55), box(0.04, 0.5, 0.04, M.post, -0.4, 2.0), box(0.04, 0.5, 0.04, M.post, 0.4, 2.0));
      break;
    case "branch": {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.0, 6), M.post);
      b.rotation.z = Math.PI / 2;
      b.position.y = 1.4;
      g.add(b);
      for (const x of [-0.6, 0, 0.6]) {
        const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 0), M.duck);
        leaf.position.set(x, 1.45, 0);
        g.add(leaf);
      }
      break;
    }
    case "car":
      g.add(box(1.6, 0.8, 3.2, M.dodge, 0, 0.6), box(1.4, 0.6, 1.7, M.dodge, 0, 1.3, 0.2), box(1.42, 0.4, 1.5, M.window, 0, 1.3, 0.2));
      for (const [x, z] of [[-0.75, 1.1], [0.75, 1.1], [-0.75, -1.1], [0.75, -1.1]]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 10), M.dark);
        w.rotation.z = Math.PI / 2;
        w.position.set(x, 0.3, z);
        g.add(w);
      }
      break;
    case "barrier":
      g.add(box(1.7, 1.1, 0.4, M.dodge, 0, 0.55), box(1.72, 0.18, 0.42, M.window, 0, 0.7));
      break;
    case "skip":
      g.add(box(1.6, 1.2, 1.8, M.dodge, 0, 0.6), box(1.7, 0.1, 1.9, M.dark, 0, 1.22));
      break;
    case "crates":
      g.add(box(0.75, 0.75, 0.75, M.dodge, -0.4, 0.375), box(0.75, 0.75, 0.75, M.dodge, 0.4, 0.375), box(0.75, 0.75, 0.75, M.dodge, 0, 1.125));
      break;
  }
  g.userData.kind = kind;
  g.userData.action = KINDS[kind].action;
  return g;
}

/** Three.js scene: street, scrolling scenery, obstacle/coin pools, runner mesh, camera. */
export class World {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 140);
  private pools = new Map<Kind, THREE.Object3D[]>();
  private coinPool: THREE.Mesh[] = [];
  private coinGeo = new THREE.TorusGeometry(0.28, 0.09, 8, 16);
  private dashes: THREE.InstancedMesh;
  private buildings: { mesh: THREE.Mesh; d: number }[] = [];
  private buildingSpan = 0;
  private runnerGroup = new THREE.Group();
  private rig: ReturnType<typeof buildRunner>;
  private airAmount = 0;
  private dodgeAmount = 0;
  private lastX = 0;
  private shadow: THREE.Mesh;
  private model: VrmRunner | null = null;
  private slideAmount = 0;
  private shake = 0;
  private dummy = new THREE.Object3D();

  constructor(private renderer: THREE.WebGLRenderer) {
    const s = this.scene;
    s.background = new THREE.Color(COL.sky);
    s.fog = new THREE.Fog(COL.sky, 40, 110);
    s.add(new THREE.HemisphereLight(0xffffff, 0x667788, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(4, 10, 6);
    s.add(sun);

    // ground
    const ground = (w: number, color: number, x: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 160), new THREE.MeshLambertMaterial({ color }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0, -70);
      s.add(m);
    };
    ground(6.4, COL.road, 0);
    ground(3, COL.walk, -4.7);
    ground(3, COL.grass, 4.7);
    ground(30, 0x8a97a8, -21);
    ground(30, 0x6f9a5c, 21);
    s.add(box(0.15, 0.15, 160, M.post, -3.2, 0.075, -70), box(0.15, 0.15, 160, M.post, 3.2, 0.075, -70));

    // lane dashes
    const dashCount = 2 * 30;
    this.dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.02, 1.6), new THREE.MeshLambertMaterial({ color: COL.lane }), dashCount);
    s.add(this.dashes);

    // scenery: shopfronts on the left, trees/park on the right
    const rng = createRng(1234);
    const bMats = [0x8a97a8, 0xa8b3c2, 0x9aa6b8, 0x7d8a9c].map((c) => mat(c));
    let d = 0;
    while (d < 130) {
      const w = 5 + rng.next() * 4;
      const h = 5 + rng.next() * 9;
      const mesh = box(4, h, w - 0.4, bMats[rng.int(bMats.length)], -8.4, h / 2);
      // awning strip & windows for a shop look
      mesh.add(box(0.2, 0.3, w - 0.8, M.duck, 2.05, -h / 2 + 2.6));
      for (let wy = 3.8; wy < h - 1; wy += 2.2) mesh.add(box(0.1, 1.1, w - 1.6, M.window, 2.02, -h / 2 + wy));
      s.add(mesh);
      this.buildings.push({ mesh, d: d + w / 2 });
      d += w;
    }
    let dt = 0;
    while (dt < 130) {
      const tree = new THREE.Group();
      const trunk = box(0.3, 1.6, 0.3, M.post, 0, 0.8);
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.2 + rng.next() * 0.6, 0), M.leaf);
      crown.position.y = 2.4;
      tree.add(trunk, crown);
      tree.position.x = 7 + rng.next() * 5;
      s.add(tree);
      this.buildings.push({ mesh: tree as unknown as THREE.Mesh, d: dt });
      dt += 4 + rng.next() * 6;
    }
    this.buildingSpan = Math.max(d, dt);

    // runner: Kip or Juno, facing down the street
    this.rig = buildRunner(RUNNERS[pickRunner()]);
    this.rig.root.rotation.y = Math.PI;
    this.rig.root.scale.setScalar(RUNNER_SCALE);
    this.runnerGroup.add(this.rig.root);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 16), new THREE.MeshBasicMaterial({ color: COL.shadow, transparent: true, opacity: 0.25 }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.02;
    s.add(this.runnerGroup, this.shadow);

    this.camera.position.set(0, 3.2, 6);
    this.camera.lookAt(0, 1, -10);

    // A modelled character replaces the built-in runner when its file is present.
    VrmRunner.tryLoad(`${import.meta.env.BASE_URL}characters/runner.vrm`)
      .then((model) => {
        if (!model) return;
        this.model = model;
        this.rig.root.visible = false;
        this.runnerGroup.add(model.object);
      })
      .catch((err) => console.warn("[runner] could not load characters/runner.vrm, using the built-in runner", err));
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    // narrower screens: pull back so all three lanes stay visible
    this.camera.fov = w / h < 1.2 ? 75 : 60;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  takeObstacle(kind: Kind): THREE.Object3D {
    const pool = this.pools.get(kind) ?? [];
    this.pools.set(kind, pool);
    const obj = pool.pop() ?? buildObstacle(kind);
    obj.visible = true;
    this.scene.add(obj);
    return obj;
  }

  freeObstacle(obj: THREE.Object3D): void {
    this.scene.remove(obj);
    this.pools.get(obj.userData.kind as Kind)!.push(obj);
  }

  takeCoin(): THREE.Mesh {
    const c = this.coinPool.pop() ?? new THREE.Mesh(this.coinGeo, M.coin);
    c.visible = true;
    this.scene.add(c);
    return c;
  }

  freeCoin(c: THREE.Mesh): void {
    this.scene.remove(c);
    this.coinPool.push(c);
  }

  /** Place a pooled object at a lane and track distance. */
  place(obj: THREE.Object3D, lane: number, d: number, dist: number, y = 0): void {
    obj.position.set(laneX(lane), y, -(d - dist));
  }

  bump(): void {
    this.shake = 0.35;
  }

  update(dt: number, dist: number, runner: Runner, time: number): void {
    // dashes
    const spacing = 4;
    const off = dist % spacing;
    let i = 0;
    for (const x of [-1, 1]) {
      for (let k = 0; k < 30; k++) {
        this.dummy.position.set(x, 0.01, -(k * spacing - off) + 4);
        this.dummy.updateMatrix();
        this.dashes.setMatrixAt(i++, this.dummy.matrix);
      }
    }
    this.dashes.instanceMatrix.needsUpdate = true;

    // scenery recycle
    for (const b of this.buildings) {
      let z = -(b.d - dist);
      if (z > 12) {
        b.d += this.buildingSpan;
        z = -(b.d - dist);
      }
      b.mesh.position.z = z;
    }

    // runner pose
    const g = this.runnerGroup;
    g.position.set(runner.x, runner.y, 0);
    this.shadow.position.x = runner.x;
    this.shadow.scale.setScalar(1 / (1 + runner.y * 0.6));
    const airborne = runner.y > 0.01;
    const ease = (rate: number) => Math.min(dt * rate, 1);
    this.slideAmount += ((runner.ducking ? 1 : 0) - this.slideAmount) * ease(14);
    this.airAmount += ((airborne ? 1 : 0) - this.airAmount) * ease(18);
    // lane-change speed, as a share of the fastest the lane spring moves
    const vx = dt > 0 ? (runner.x - this.lastX) / dt : 0;
    this.lastX = runner.x;
    const dodge = THREE.MathUtils.clamp(vx / DODGE_FULL_SPEED, -1, 1);
    this.dodgeAmount += (dodge - this.dodgeAmount) * ease(22);
    if (this.rig.root.visible) {
      poseRunner(this.rig, {
        runPhase: runner.runPhase,
        air: this.airAmount,
        lift: THREE.MathUtils.clamp(runner.vy / CFG.jumpVel, -1, 1),
        slide: this.slideAmount,
        // the model faces away from the camera, so its left hand is on the world's right
        dodge: -this.dodgeAmount,
        time,
      });
    }
    if (this.model) {
      this.model.update(dt, runnerPose({ runPhase: runner.runPhase, airborne, slide: this.slideAmount }));
    }
    g.visible = runner.ghost > 0 ? Math.floor(time * 12) % 2 === 0 : true;

    // camera: follow 30% of lane offset, small shake on hits
    this.shake = Math.max(0, this.shake - dt);
    const sx = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    this.camera.position.x += (runner.x * 0.3 - this.camera.position.x) * Math.min(dt * 6, 1);
    this.camera.position.x += sx;
    this.camera.position.y = 3.2 + sy;
    this.camera.lookAt(this.camera.position.x * 0.5, 1, -10);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
