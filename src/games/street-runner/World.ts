import * as THREE from "three";
import { createRng } from "../../platform/rng";
import { CFG, KINDS, type Kind, laneX } from "./config";
import type { Runner } from "./Runner";
import { VrmRunner } from "./art/VrmRunner";
import { runnerPose } from "./art/runnerPose";
import { RUNNERS, buildRunner, poseRunner } from "./art/runnerModel";
import { STREET, TREES, make, makeBuilding } from "./art/props";
import { bendTree, bendUniforms, curveAt } from "./art/curve";

/** The model is authored about 1.95 m tall; this brings it to the runner's hit height. */
const RUNNER_SCALE = 0.92;
/** Lane-change speed (m/s) at which the dodge turn is fully side-on. */
const CAM_Y = 3.4;
const CAM_Z = 6.4;
const DODGE_FULL_SPEED = Math.abs(laneX(1) - laneX(0)) * 5;

/** Road width: three lanes plus a margin; scenery moves out by however much wider than the original 6.4 m. */
const ROAD_W = laneX(3) + 0.8;
const WIDEN = (ROAD_W - 6.4) / 2;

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

const flat = (color: THREE.ColorRepresentation) => new THREE.MeshLambertMaterial({ color });

/** Build-time helper: bend an object's materials and hand it back. */
const bent = <T extends THREE.Object3D>(o: T): T => {
  bendTree(o);
  return o;
};

/** How far back (radians) the runner goes over when knocked down. */
const FALL_TILT = 1.4;

/** Knock-down angle over time: thrown back fast, lie still, then push back up. */
function fallAngle(t: number): number {
  const down = 0.3, lie = 0.85, up = CFG.fallS;
  const ease = (k: number) => 1 - Math.pow(1 - Math.min(Math.max(k, 0), 1), 3);
  if (t < down) return FALL_TILT * ease(t / down);
  if (t < lie) return FALL_TILT + Math.sin((t - down) * 20) * 0.04 * (1 - (t - down) / (lie - down));
  return FALL_TILT * (1 - ease((t - lie) / (up - lie)));
}

/** Obstacle models. Colour always encodes the action (yellow jump, teal duck, red dodge). */
function buildObstacle(kind: Kind): THREE.Object3D {
  const g = make(kind);
  g.userData.kind = kind;
  g.userData.action = KINDS[kind].action;
  return g;
}

/** Three.js scene: street, scrolling scenery, obstacle/coin pools, runner mesh, camera. */
export class World {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 140);
  private pools = new Map<Kind, THREE.Object3D[]>();
  private coinPool: THREE.Object3D[] = [];
  private dashes: THREE.InstancedMesh;
  private buildings: { mesh: THREE.Object3D; d: number }[] = [];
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
  private camX = 0;
  private dummy = new THREE.Object3D();

  constructor(private renderer: THREE.WebGLRenderer) {
    const s = this.scene;
    s.background = new THREE.Color(STREET.sky);
    s.fog = new THREE.Fog(STREET.sky, 40, 110);
    s.add(new THREE.HemisphereLight(0xffffff, 0x667788, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(4, 10, 6);
    s.add(sun);

    // ground
    const ground = (w: number, color: string, x: number) => {
      // many segments along z so the road can bend smoothly
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 160, 1, 80), flat(color));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0, -70);
      s.add(m);
    };
    ground(ROAD_W, STREET.road, 0);
    ground(3, STREET.pavement, -(ROAD_W / 2 + 1.5));
    ground(3, STREET.verge, ROAD_W / 2 + 1.5);
    ground(40, STREET.plaza, -(ROAD_W / 2 + 3 + 20));
    ground(40, STREET.park, ROAD_W / 2 + 3 + 20);
    const kerb = flat(STREET.kerb);
    const kerbGeo = new THREE.BoxGeometry(0.2, 0.14, 160, 1, 1, 80);
    for (const x of [-ROAD_W / 2, ROAD_W / 2]) {
      const k = new THREE.Mesh(kerbGeo, kerb);
      k.position.set(x, 0.07, -70);
      s.add(k);
    }

    // lane dashes
    const dashCount = 2 * 30;
    this.dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.02, 1.6), flat(STREET.line), dashCount);
    s.add(this.dashes);

    // scenery: shopfronts, lamps and planters on the left, trees and planting on the right
    const rng = createRng(1234);
    const scenery = (mesh: THREE.Object3D, x: number, d: number, ry = 0) => {
      mesh.position.x = x;
      mesh.rotation.y = ry;
      s.add(mesh);
      this.buildings.push({ mesh, d });
    };
    const span = 132;
    for (let d = 0, i = 0; d < span; i++) {
      const w = Math.min(5 + rng.next() * 4, span - d);
      const h = 5 + rng.next() * 8;
      scenery(makeBuilding(4, h, w - 0.3, rng.int(6)), -8.4 - WIDEN, d + w / 2);
      d += w;
    }
    for (let d = 6; d < span; d += 22) {
      scenery(make("lamp"), -3.75 - WIDEN, d);
      scenery(make(rng.next() < 0.5 ? "planter" : "topiary"), -5.7 - WIDEN, d + 8 + rng.next() * 6, Math.PI / 2);
    }
    for (let d = 0; d < span - 3; d += 5.5 + rng.next() * 3) {
      scenery(make(TREES[rng.int(TREES.length)]), 6.6 + WIDEN + rng.next() * 1.6, d, rng.next() * 6.28);
      if (rng.next() < 0.6) scenery(make(TREES[rng.int(TREES.length)]), 10.5 + WIDEN + rng.next() * 4, d + 2 + rng.next() * 2, rng.next() * 6.28);
    }
    for (let d = 1; d < span - 2; d += 2.2 + rng.next() * 2.4) {
      scenery(make((["bush", "grass", "flowers", "grass", "bush"] as const)[rng.int(5)]), 3.9 + WIDEN + rng.next() * 1.6, d, rng.next() * 6.28);
    }
    this.buildingSpan = span;

    // runner: Kip or Juno, facing down the street
    this.rig = buildRunner(RUNNERS[pickRunner()]);
    this.rig.root.rotation.y = Math.PI;
    this.rig.root.scale.setScalar(RUNNER_SCALE);
    this.runnerGroup.add(this.rig.root);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25 }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.02;
    s.add(this.runnerGroup, this.shadow);

    this.camera.position.set(0, CAM_Y, CAM_Z);
    this.camera.lookAt(0, 1, -10);
    bendTree(s);

    // A modelled character replaces the built-in runner when its file is present.
    VrmRunner.tryLoad(`${import.meta.env.BASE_URL}characters/runner.vrm`)
      .then((model) => {
        if (!model) return;
        this.model = model;
        this.rig.root.visible = false;
        bendTree(model.object);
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
    const obj = pool.pop() ?? bent(buildObstacle(kind));
    obj.visible = true;
    this.scene.add(obj);
    return obj;
  }

  freeObstacle(obj: THREE.Object3D): void {
    this.scene.remove(obj);
    this.pools.get(obj.userData.kind as Kind)!.push(obj);
  }

  takeCoin(): THREE.Object3D {
    const c = this.coinPool.pop() ?? bent(make("coin"));
    c.visible = true;
    this.scene.add(c);
    return c;
  }

  freeCoin(c: THREE.Object3D): void {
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
    for (const x of [laneX(-0.5), laneX(0.5)]) {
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

    // gentle curves ahead
    const curve = curveAt(dist);
    bendUniforms.uBend.value = curve.bend;
    bendUniforms.uHill.value = curve.hill;

    // runner pose
    const g = this.runnerGroup;
    g.position.set(runner.x, runner.y, 0);
    // knock-down: thrown back onto the ground, a moment lying there, then back up
    const fall = runner.falling ? fallAngle(runner.fall) : 0;
    g.rotation.x = fall;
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
        // arms and legs fly up as you go over
        air: Math.max(this.airAmount, fall > 0 ? Math.min(fall / FALL_TILT, 1) * 0.8 : 0),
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

    // camera: follows the runner into each lane, with a small shake on hits
    this.shake = Math.max(0, this.shake - dt);
    const sx = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    this.camX += (runner.x - this.camX) * Math.min(dt * 7, 1);
    this.camera.position.set(this.camX + sx, CAM_Y + sy, CAM_Z);
    this.camera.lookAt(this.camX, 1, -10);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
