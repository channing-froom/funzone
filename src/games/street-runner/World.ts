import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CFG, KINDS, type Action, type Kind, type Power, laneX } from "./config";
import type { Runner } from "./Runner";
import { VrmRunner } from "./art/VrmRunner";
import { runnerPose } from "./art/runnerPose";
import { RUNNERS, buildRunner, poseRunner, standPose } from "./art/runnerModel";
import { make, STREET } from "./art/props";
import { makeLit, M, tor } from "./art/kit";
import { bendTree, bendUniforms, curveAt } from "./art/curve";
import { Sky } from "./art/sky";
import { CHUNK_LEN, buildScenery, groundTexture, type Chunk } from "./art/scenery";
import { DizzyStars, Particles } from "./art/fx";

/** The model is authored about 1.95 m tall; this brings it to the runner's hit height. */
const RUNNER_SCALE = 0.92;
/** Follow camera: a little lower and closer than before, so obstacles read sooner. */
const CAM_Y = 2.9;
const CAM_Z = 5.4;
const LOOK_Y = 1.1;
const LOOK_Z = -14;
/** Lane-change speed (m/s) at which the dodge turn is fully side-on. */
const DODGE_FULL_SPEED = Math.abs(laneX(1) - laneX(0)) * 5;

/** Road width: three lanes plus a margin; scenery moves out by however much wider than the original 6.4 m. */
const ROAD_W = laneX(3) + 0.8;
const WIDEN = (ROAD_W - 6.4) / 2;
const CHUNKS = 7;

export type RunnerId = keyof typeof RUNNERS;
export const RUNNER_IDS = Object.keys(RUNNERS) as RunnerId[];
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

const ACTION_COLOR: Record<Action, string> = { jump: "#FFC21A", duck: "#19B3B8", dodge: "#E5484D" };
/** Visual top of each obstacle (m), for placing its action icon above it. */
const TOP: Record<Kind, number> = {
  fence: 0.75, puddle: 0.4, bump: 0.42, board: 0.8,
  scaffold: 2.75, sign: 2.4, heightbar: 2.7,
  car: 1.45, barrier: 1.25, skip: 1.45, crates: 1.55,
};

/** A round badge in the action's colour with a white arrow: up to jump, down to duck, sideways to dodge. */
function iconTexture(action: Action): THREE.CanvasTexture {
  const S = 128, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2);
  g.fillStyle = ACTION_COLOR[action]; g.fill();
  g.lineWidth = 8; g.strokeStyle = "#FFFFFF"; g.stroke();
  g.fillStyle = "#FFFFFF"; g.strokeStyle = "#152232"; g.lineWidth = 4; g.lineJoin = "round";
  const poly = (pts: number[][]) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke(); g.fill(); };
  if (action === "jump") poly([[64, 24], [100, 62], [78, 62], [78, 102], [50, 102], [50, 62], [28, 62]]);
  else if (action === "duck") poly([[64, 104], [100, 66], [78, 66], [78, 26], [50, 26], [50, 66], [28, 66]]);
  else poly([[18, 64], [44, 38], [44, 54], [84, 54], [84, 38], [110, 64], [84, 90], [84, 74], [44, 74], [44, 90]]);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const POWER_COLOR: Record<Power, string> = { boost: "#2F8CFF", smash: "#9B5CFF" };

/** Token face: a chevron "go faster" for boost, a burst star for smash. */
function tokenTexture(power: Power): THREE.CanvasTexture {
  const S = 128, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 4, 0, Math.PI * 2);
  g.fillStyle = POWER_COLOR[power]; g.fill();
  g.fillStyle = "#FFFFFF"; g.strokeStyle = "#152232"; g.lineWidth = 4; g.lineJoin = "round";
  const poly = (pts: number[][]) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke(); g.fill(); };
  if (power === "boost") {
    poly([[36, 96], [36, 74], [64, 50], [92, 74], [92, 96], [64, 72]]);
    poly([[36, 66], [36, 44], [64, 20], [92, 44], [92, 66], [64, 42]]);
  } else {
    const pts: number[][] = [];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 22 : 46; pts.push([64 + Math.cos(a) * r, 64 + Math.sin(a) * r]); }
    poly(pts);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** "Reach up" badge over each ring: a raised hand. */
let handTex: THREE.CanvasTexture | null = null;
function handTexture(): THREE.CanvasTexture {
  if (handTex) return handTex;
  const S = 128, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2);
  g.fillStyle = "#FFB627"; g.fill();
  g.lineWidth = 8; g.strokeStyle = "#FFFFFF"; g.stroke();
  // a raised open hand: palm, four fingers and a thumb
  g.fillStyle = "#FFFFFF"; g.strokeStyle = "#152232"; g.lineWidth = 4; g.lineJoin = "round";
  const rr = (x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.stroke(); g.fill(); };
  [[38, 30, 46], [52, 22, 52], [66, 24, 50], [80, 32, 42]].forEach(([x, y, h]) => rr(x - 6, y, 12, h, 6));
  rr(20, 60, 12, 30, 6);
  rr(36, 58, 56, 44, 16);
  handTex = new THREE.CanvasTexture(c);
  handTex.colorSpace = THREE.SRGBColorSpace;
  return handTex;
}

/** The rig's joints (the builder is untyped, so name what the world touches). */
type Rig = ReturnType<typeof buildRunner> & {
  spine: THREE.Object3D;
  head: THREE.Object3D;
  tail: THREE.Object3D | null;
  tailSegs: THREE.Object3D[];
  band?: THREE.Object3D;
  sash?: THREE.Object3D;
  sh: THREE.Object3D[]; el: THREE.Object3D[]; hp: THREE.Object3D[]; kn: THREE.Object3D[]; an: THREE.Object3D[];
};

/** What the game hands the world for each coin. */
export interface CoinView {
  lane: number;
  d: number;
  y: number;
  taken: boolean;
  /** Seconds since it was collected (-1 = not yet). */
  takenT: number;
}

/** Runner joints that move; everything else is merged into the joint it hangs from. */
function animatedJoints(J: Rig): THREE.Object3D[] {
  const list: THREE.Object3D[] = [J.root, J.body, J.hips, J.spine, J.head, ...J.sh, ...J.el, ...J.hp, ...J.kn, ...J.an];
  if (J.tail) list.push(J.tail, ...J.tailSegs);
  if (J.band) list.push(J.band);
  if (J.sash) list.push(J.sash);
  return list;
}

/**
 * Collapse the runner's ~120 small parts into a few meshes per moving joint. Plain cel
 * colours become vertex colours on one material the runner owns (so it can flash and
 * fade on its own); other materials are copied per runner for the same reason.
 */
function mergeRig(J: Rig) {
  const joints = new Set(animatedJoints(J));
  J.root.updateMatrixWorld(true);
  const lit = makeLit();
  const copies = new Map<THREE.Material, THREE.Material>();
  const buckets = new Map<THREE.Object3D, Map<THREE.Material, THREE.BufferGeometry[]>>();
  const meshes: THREE.Mesh[] = [];
  const hulls: THREE.Mesh[] = [];
  const col = new THREE.Color();
  const rel = new THREE.Matrix4();
  J.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    let a = mesh.parent;
    while (a && !joints.has(a)) a = a.parent;
    if (!a) return;
    const src = mesh.material as THREE.Material;
    let g = mesh.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    g = g.applyMatrix4(rel.copy(a.matrixWorld).invert().multiply(mesh.matrixWorld));
    let mat: THREE.Material;
    if (mesh.userData.hull) {
      if (!copies.has(src)) copies.set(src, src.clone());
      mat = copies.get(src)!;
    } else if (src.userData.plain) {
      col.set(src.userData.plain as string);
      const n = g.attributes.position.count, arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
      mat = lit;
    } else {
      if (!copies.has(src)) copies.set(src, src.clone());
      mat = copies.get(src)!;
    }
    if (!buckets.has(a)) buckets.set(a, new Map());
    const b = buckets.get(a)!;
    if (!b.has(mat)) b.set(mat, []);
    b.get(mat)!.push(g);
    meshes.push(mesh);
  });
  for (const m of meshes) m.parent?.remove(m);
  for (const [joint, b] of buckets) {
    for (const [mat, gs] of b) {
      const merged = mergeGeometries(gs);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.frustumCulled = false;
      if ((mat as THREE.ShaderMaterial).isShaderMaterial) { mesh.userData.hull = true; hulls.push(mesh); }
      joint.add(mesh);
    }
  }
  const fadeable = [lit, ...[...copies.values()].filter((m) => !(m as THREE.ShaderMaterial).isShaderMaterial)];
  return { lit, hulls, fadeable };
}

type Mode = "menu" | "countdown" | "play" | "over";

/** Three.js scene: street, scrolling scenery, obstacle pools, coins, runner, effects and camera. */
export class World {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 220);
  private pools = new Map<Kind, THREE.Object3D[]>();
  private dashes: THREE.InstancedMesh;
  private chunks: Chunk[] = [];
  private chunkSpan = 0;
  private runnerGroup = new THREE.Group();
  private rig!: Rig;
  private rigMats!: ReturnType<typeof mergeRig>;
  runnerId: RunnerId = pickRunner();
  private airAmount = 0;
  private dodgeAmount = 0;
  private lastX = 0;
  private shadow: THREE.Mesh;
  private model: VrmRunner | null = null;
  private slideAmount = 0;
  private shake = 0;
  private flash = 0;
  private squash = 0;
  private camX = 0;
  private baseFov = 60;
  private dummy = new THREE.Object3D();
  private sky = new Sky();
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private textures: THREE.Texture[] = [];
  private fx = new Particles();
  private stars = new DizzyStars();
  private ringMats = new Map<Action, THREE.MeshBasicMaterial>();
  private iconTex = new Map<Action, THREE.Texture>();
  private coinParts: THREE.InstancedMesh[] = [];
  private coinShadows: THREE.InstancedMesh;
  private tokens = new Map<Power, THREE.Group>();
  /** Active power-up and how much of it is left (0..1), set by the game each frame for the runner glow. */
  power: Power | null = null;
  powerLeft = 0;
  private mode: Mode = "menu";
  private modeT = 0;
  private fromCam = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  private lookAt = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private dustT = 0;
  private trailT = 0;
  private tmpCol = new THREE.Color();
  private headPos = new THREE.Vector3();
  private menuCam = { pos: new THREE.Vector3(2.9, 1.4, -2.9), look: new THREE.Vector3(0, 1.0, 0) };
  /** On wide screens the menu card sits on the left, so frame the runner right of centre. */
  private sideShift = 0;

  constructor(private renderer: THREE.WebGLRenderer) {
    const s = this.scene;
    const c = this.sky.colors as Record<string, THREE.Color>;
    s.fog = new THREE.Fog(c.horizon.clone(), 45, 120);
    this.hemi = new THREE.HemisphereLight(c.hemiSky, c.hemiGround, 1.25);
    this.sun = new THREE.DirectionalLight(c.sun, 1.9);
    this.sun.position.set(-6, 10, 5);
    s.add(this.hemi, this.sun);

    // ground: textured asphalt, paving and grass that scroll with the run
    const ground = (w: number, kind: "asphalt" | "paving" | "grass", x: number, tile = 4) => {
      const tex = groundTexture(kind, w / tile, 160 / tile);
      tex.userData.tile = tile;
      this.textures.push(tex);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 160, 1, 80), new THREE.MeshLambertMaterial({ map: tex }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0, -70);
      m.frustumCulled = false;
      s.add(m);
    };
    ground(ROAD_W, "asphalt", 0);
    ground(3, "paving", -(ROAD_W / 2 + 1.5), 3);
    ground(3, "grass", ROAD_W / 2 + 1.5);
    ground(40, "paving", -(ROAD_W / 2 + 3 + 20), 3);
    ground(60, "grass", ROAD_W / 2 + 3 + 30);
    const kerb = new THREE.MeshLambertMaterial({ color: STREET.kerb });
    const kerbGeo = new THREE.BoxGeometry(0.2, 0.14, 160, 1, 1, 80);
    for (const x of [-ROAD_W / 2, ROAD_W / 2]) {
      const k = new THREE.Mesh(kerbGeo, kerb);
      k.position.set(x, 0.07, -70);
      k.frustumCulled = false;
      s.add(k);
    }

    // lane dashes and edge lines
    const dashCount = 2 * 30;
    this.dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.02, 1.6), new THREE.MeshLambertMaterial({ color: STREET.line }), dashCount);
    this.dashes.frustumCulled = false;
    s.add(this.dashes);
    const edge = new THREE.MeshLambertMaterial({ color: "#E9E7E1" });
    for (const x of [-ROAD_W / 2 + 0.35, ROAD_W / 2 - 0.35]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.015, 160, 1, 1, 80), edge);
      e.position.set(x, 0.012, -70);
      e.frustumCulled = false;
      s.add(e);
    }

    // scenery, merged into chunks that leapfrog each other as the street scrolls
    this.chunks = buildScenery({ widen: WIDEN, roadW: ROAD_W, chunks: CHUNKS });
    this.chunkSpan = CHUNKS * CHUNK_LEN;
    for (const ch of this.chunks) s.add(ch.mesh);

    // coins: a few instanced draws for every coin on the street
    const coin: THREE.Object3D = make("coin");
    coin.updateMatrixWorld(true);
    coin.traverse((o: THREE.Object3D) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
      let mat = m.material as THREE.Material;
      if ((mat as THREE.ShaderMaterial).isShaderMaterial) {
        // the ink outline shader ignores instancing; give the coins one that doesn't
        const src = mat as THREE.ShaderMaterial;
        mat = new THREE.ShaderMaterial({
          uniforms: { thickness: { value: 0.008 }, color: { value: (src.uniforms.color.value as THREE.Color).clone() } },
          vertexShader: `uniform float thickness;
            void main(){ vec4 p = vec4(position + normal * thickness, 1.0);
            #ifdef USE_INSTANCING
              p = instanceMatrix * p;
            #endif
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p.xyz, 1.0); }`,
          fragmentShader: src.fragmentShader,
          side: THREE.BackSide,
        });
      }
      const im = new THREE.InstancedMesh(g, mat, 96);
      im.count = 0;
      im.frustumCulled = false;
      this.coinParts.push(im);
      s.add(im);
    });
    this.coinShadows = new THREE.InstancedMesh(
      new THREE.CircleGeometry(0.26, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false }),
      96,
    );
    this.coinShadows.count = 0;
    this.coinShadows.frustumCulled = false;
    s.add(this.coinShadows);

    // runner
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.02;
    s.add(this.runnerGroup, this.shadow);

    bendTree(s);
    // added after the bend: these live at the camera or near the runner
    s.add(this.sky.group, this.fx.points, this.stars.group);
    this.setRunner(this.runnerId);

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

  /** Swap the built-in runner (Kip or Juno) and remember the choice. */
  setRunner(id: RunnerId): void {
    if (this.rig) this.runnerGroup.remove(this.rig.root);
    this.runnerId = id;
    try { localStorage.setItem(RUNNER_KEY, id); } catch { /* storage blocked */ }
    this.rig = buildRunner(RUNNERS[id]) as Rig;
    this.rigMats = mergeRig(this.rig);
    this.rig.root.rotation.y = Math.PI;
    this.rig.root.scale.setScalar(RUNNER_SCALE);
    bendTree(this.rig.root);
    this.runnerGroup.add(this.rig.root);
    if (this.model) this.rig.root.visible = false;
  }

  /** Camera and pose mode: menu idle, countdown fly-in, running, or the game-over orbit. */
  setMode(mode: Mode): void {
    if (mode === this.mode) return;
    this.fromCam.pos.copy(this.camera.position);
    this.fromCam.look.copy(this.lookAt);
    this.mode = mode;
    this.modeT = 0;
  }

  /** New run: morning sky, no leftover effects. */
  resetRun(): void {
    this.sky.reset(0);
    this.flash = this.squash = this.shake = 0;
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    // narrower screens: pull back so all three lanes stay visible
    this.baseFov = w / h < 1.2 ? 75 : 60;
    this.sideShift = w / h > 1 ? (h < 500 ? 1.7 : 1) : 0;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.fx.setViewHeight(h * this.renderer.getPixelRatio());
  }

  /** Obstacle models carry a blob shadow, a glow ring in their action colour, and an action badge. */
  private buildObstacle(kind: Kind): THREE.Object3D {
    const action = KINDS[kind].action;
    const g = new THREE.Group();
    const body = make(kind);
    g.add(body);
    const depth = Math.max(KINDS[kind].depth, 0.5);
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false }),
    );
    shadow.scale.set(1.0, 1, depth * 0.6 + 0.2);
    shadow.position.y = 0.014;
    g.add(shadow);
    if (!this.ringMats.has(action)) {
      this.ringMats.set(action, new THREE.MeshBasicMaterial({ color: ACTION_COLOR[action], transparent: true, opacity: 0.6, depthWrite: false }));
      this.iconTex.set(action, iconTexture(action));
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2), this.ringMats.get(action)!);
    ring.scale.set(1.18, 1, depth * 0.62 + 0.35);
    ring.position.y = 0.02;
    g.add(ring);
    const icon = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 0.8),
      new THREE.MeshBasicMaterial({ map: this.iconTex.get(action)!, transparent: true, depthWrite: false, fog: false }),
    );
    icon.position.y = TOP[kind] + 0.75;
    icon.renderOrder = 4;
    g.add(icon);
    g.userData = { kind, action, body, ring, icon, shadow };
    g.traverse((o) => (o.frustumCulled = false));
    return g;
  }

  takeObstacle(kind: Kind): THREE.Object3D {
    const pool = this.pools.get(kind) ?? [];
    this.pools.set(kind, pool);
    const obj = pool.pop() ?? bent(this.buildObstacle(kind));
    obj.visible = true;
    const u = obj.userData;
    (u.body as THREE.Object3D).rotation.set(0, 0, 0);
    (u.body as THREE.Object3D).position.set(0, 0, 0);
    (u.body as THREE.Object3D).scale.setScalar(1);
    (u.ring as THREE.Object3D).visible = (u.icon as THREE.Object3D).visible = (u.shadow as THREE.Object3D).visible = true;
    this.scene.add(obj);
    return obj;
  }

  freeObstacle(obj: THREE.Object3D): void {
    this.scene.remove(obj);
    this.pools.get(obj.userData.kind as Kind)!.push(obj);
  }

  /** Place a pooled object at a lane and track distance; fade its badge in the last few metres. */
  place(obj: THREE.Object3D, lane: number, d: number, dist: number, y = 0): void {
    const ahead = d - dist;
    obj.position.set(laneX(lane), y, -ahead);
    const icon = obj.userData.icon as THREE.Mesh | undefined;
    if (icon) {
      const k = THREE.MathUtils.clamp((ahead - 7) / 6, 0, 1);
      (icon.material as THREE.MeshBasicMaterial).opacity = k;
      icon.visible = k > 0.01;
      // bigger when far away so it stays readable
      icon.scale.setScalar(1 + Math.max(0, ahead - 10) / 22);
      icon.position.y = TOP[obj.userData.kind as Kind] + 0.75 * icon.scale.x;
    }
  }

  /** A floating power-up token: spinning badge, light column and a ring on the street. */
  private buildToken(power: Power): THREE.Group {
    const g = new THREE.Group(), col = POWER_COLOR[power];
    const spin = new THREE.Group();
    spin.position.y = CFG.tokenY;
    g.add(spin);
    spin.add(M(tor(0.44, 0.07, 40, 10), col, { emissive: col }));
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.42, 40), new THREE.MeshBasicMaterial({ map: tokenTexture(power), side: THREE.DoubleSide }));
    spin.add(face);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 7, 24, 1, true).translate(0, 3.5, 0),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    g.add(beam);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7, depthWrite: false }));
    ring.position.y = 0.03;
    g.add(ring);
    g.userData = { spin, ring };
    g.traverse((o) => (o.frustumCulled = false));
    return bent(g);
  }

  /** Show (or hide, with power null) the one token on the street; taken tokens pop and vanish. */
  drawToken(power: Power | null, lane: number, d: number, dist: number, time: number, takenT: number): void {
    if (this.mode === "menu" || this.mode === "over") power = null; // only on the street while playing
    for (const [p, g] of this.tokens) if (p !== power) g.visible = false;
    if (!power) return;
    let g = this.tokens.get(power);
    if (!g) {
      g = this.buildToken(power);
      this.tokens.set(power, g);
      this.scene.add(g);
    }
    const k = takenT >= 0 ? takenT / 0.3 : 0;
    g.visible = k < 1;
    g.position.set(laneX(lane), 0, -(d - dist));
    const spin = g.userData.spin as THREE.Object3D;
    spin.rotation.y = time * 3.2;
    spin.position.y = CFG.tokenY + Math.sin(time * 4) * 0.12 + k * 1.2;
    spin.scale.setScalar(1 + k * 0.8);
    (g.userData.ring as THREE.Object3D).scale.setScalar(1 + 0.12 * Math.sin(time * 6));
  }

  /** Overhead rings: a pooled gold hoop with a white hand badge, spinning gently. */
  private ringPool: THREE.Group[] = [];
  drawRings(rings: readonly { lane: number; d: number; takenT: number }[], dist: number, time: number): void {
    let n = 0;
    const show = this.mode === "play" || this.mode === "countdown";
    for (const r of show ? rings : []) {
      const z = -(r.d - dist);
      if (z < -95) continue;
      let g = this.ringPool[n];
      if (!g) {
        g = new THREE.Group();
        const hoop = M(tor(0.42, 0.07, 36, 10), "#FFB627", { emissive: "#5A3300" });
        const inner = new THREE.Mesh(new THREE.CircleGeometry(0.36, 32), new THREE.MeshBasicMaterial({ color: "#FFE07A", transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
        const hand = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: handTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
        hand.position.y = 0.75;
        g.add(hoop, inner, hand);
        g.userData = { hoop, hand };
        g.traverse((o) => (o.frustumCulled = false));
        bent(g);
        this.scene.add(g);
        this.ringPool[n] = g;
      }
      const k = r.takenT >= 0 ? r.takenT / 0.3 : 0;
      g.visible = k < 1;
      g.position.set(laneX(r.lane - 1), CFG.ringY + Math.sin(time * 3 + r.d) * 0.06 + k * 0.8, z);
      g.scale.setScalar(1 + k * 0.6);
      (g.userData.hoop as THREE.Object3D).rotation.y = Math.sin(time * 2 + r.d) * 0.5;
      (g.userData.hand as THREE.Object3D).visible = z < -6 && k === 0;
      n++;
    }
    for (let i = n; i < this.ringPool.length; i++) this.ringPool[i].visible = false;
  }

  /** Burst of the token's colour around the runner when a power starts. */
  powerFx(x: number, power: Power): void {
    this.fx.burst(x, 1.0, -0.2, { color: POWER_COLOR[power], count: 22, speed: 4, up: 2.5, life: 0.6, gravity: 2, size: 0.18 });
    this.fx.burst(x, 1.0, -0.2, { color: "#FFFFFF", count: 10, speed: 3, up: 2, life: 0.4, gravity: 0, size: 0.14 });
  }

  /** An obstacle smashed out of the way while powered up: a punchy burst, a little shake, no flash. */
  smashFx(x: number, action: Action): void {
    this.shake = Math.max(this.shake, 0.22);
    this.fx.burst(x, 0.9, -0.8, { color: ACTION_COLOR[action], count: 14, speed: 4.5, up: 3, life: 0.5, gravity: 8, size: 0.16 });
    this.fx.burst(x, 1.0, -0.8, { color: "#FFFFFF", count: 8, speed: 5, up: 2, life: 0.3, gravity: 2, size: 0.12 });
  }

  /** Knocked-aside obstacle: tumbles off the lane and shrinks away. */
  knock(obj: THREE.Object3D, t: number, dir: number): void {
    const u = obj.userData, body = u.body as THREE.Object3D;
    (u.ring as THREE.Object3D).visible = (u.icon as THREE.Object3D).visible = false;
    (u.shadow as THREE.Object3D).visible = t < 0.3;
    body.position.set(dir * t * 4.5, Math.max(0, 5 * t - 9 * t * t), -t * 2);
    body.rotation.set(-t * 2, 0, -dir * t * 4);
    body.scale.setScalar(Math.max(0, 1 - Math.max(0, t - 0.45) * 1.6));
  }

  /** Draw every coin with instancing; collected coins pop up and shrink. */
  drawCoins(coins: readonly CoinView[], dist: number, time: number): void {
    let n = 0;
    const d = this.dummy;
    for (const c of coins) {
      if (n >= 96) break;
      const z = -(c.d - dist);
      if (z < -95) continue;
      let s = 1, y = c.y;
      if (c.takenT >= 0) {
        const k = c.takenT / 0.25;
        if (k >= 1) continue;
        s = 1 + k * 0.8 - k * k * 1.6;
        y += k * 0.9;
      }
      if (s <= 0) continue;
      d.position.set(laneX(c.lane - 1), y, z);
      d.rotation.set(0, time * 3 + c.d + (c.takenT >= 0 ? c.takenT * 30 : 0), 0);
      d.scale.setScalar(s);
      d.updateMatrix();
      for (const p of this.coinParts) p.setMatrixAt(n, d.matrix);
      d.position.set(laneX(c.lane - 1), 0.02, z);
      d.rotation.set(0, 0, 0);
      d.scale.setScalar(c.takenT >= 0 ? 0 : 1 / (1 + c.y * 0.35));
      d.updateMatrix();
      this.coinShadows.setMatrixAt(n, d.matrix);
      n++;
    }
    for (const p of [...this.coinParts, this.coinShadows]) {
      p.count = n;
      p.instanceMatrix.needsUpdate = true;
    }
  }

  /** Screen position (CSS px) of a point on the street, or null when it is behind the camera. */
  toScreen(lane: number, ahead: number, y: number): { x: number; y: number } | null {
    const v = this.tmp.set(laneX(lane), y, -ahead).project(this.camera);
    if (v.z > 1) return null;
    const el = this.renderer.domElement;
    return { x: (v.x * 0.5 + 0.5) * el.clientWidth, y: (-v.y * 0.5 + 0.5) * el.clientHeight };
  }

  coinFx(lane: number, ahead: number, y: number): void {
    this.fx.burst(laneX(lane), y, -ahead, { color: "#FFE07A", count: 10, speed: 2.2, up: 2.2, life: 0.45, gravity: 4, size: 0.12 });
    this.fx.burst(laneX(lane), y, -ahead, { color: "#FFFFFF", count: 5, speed: 1.2, up: 1.5, life: 0.3, gravity: 0, size: 0.18 });
  }

  landFx(x: number): void {
    this.squash = 0.16;
    this.fx.burst(x, 0.05, 0.1, { color: "#D8D2C6", count: 10, speed: 2.4, up: 0.6, life: 0.45, gravity: 1, size: 0.22, back: 3 });
  }

  hitFx(x: number, action: Action): void {
    this.shake = 0.45;
    this.flash = 1;
    this.fx.burst(x, 0.9, -0.6, { color: ACTION_COLOR[action], count: 16, speed: 3.5, up: 3, life: 0.6, gravity: 8, size: 0.16 });
    this.fx.burst(x, 1.0, -0.6, { color: "#FFFFFF", count: 10, speed: 4.5, up: 2, life: 0.35, gravity: 2, size: 0.12 });
    this.fx.burst(x, 0.05, 0, { color: "#D8D2C6", count: 12, speed: 2.5, up: 0.5, life: 0.6, gravity: 1, size: 0.26 });
  }

  update(dt: number, dist: number, runner: Runner, time: number, speed: number, stage: number): void {
    this.modeT += dt;
    const ease = (rate: number) => Math.min(dt * rate, 1);

    // dashes
    const spacing = 4;
    const off = dist % spacing;
    let i = 0;
    for (const x of [laneX(-0.5), laneX(0.5)]) {
      for (let k = 0; k < 30; k++) {
        this.dummy.position.set(x, 0.01, -(k * spacing - off) + 4);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.dashes.setMatrixAt(i++, this.dummy.matrix);
      }
    }
    this.dashes.instanceMatrix.needsUpdate = true;
    for (const t of this.textures) t.offset.y = (dist / (t.userData.tile as number)) % 1;

    // scenery chunks leapfrog to the front once fully behind the camera
    for (const ch of this.chunks) {
      while (ch.d + CHUNK_LEN < dist - 14) ch.d += this.chunkSpan;
      while (ch.d > dist + this.chunkSpan - CHUNK_LEN - 14) ch.d -= this.chunkSpan; // a new run starts back at 0
      ch.mesh.position.z = -(ch.d - dist);
    }

    // gentle curves ahead
    const curve = curveAt(dist);
    bendUniforms.uBend.value = curve.bend;
    bendUniforms.uHill.value = curve.hill;

    // sky and light follow the stage
    this.sky.setStage(stage);
    const c = this.sky.colors as Record<string, THREE.Color | number>;
    (this.scene.fog as THREE.Fog).color.copy(c.horizon as THREE.Color);
    this.hemi.color.copy(c.hemiSky as THREE.Color);
    this.hemi.groundColor.copy(c.hemiGround as THREE.Color);
    this.hemi.intensity = c.hemiI as number;
    this.sun.color.copy(c.sun as THREE.Color);
    this.sun.intensity = c.sunI as number;
    const pulse = 0.45 + 0.25 * Math.sin(time * 6);
    for (const m of this.ringMats.values()) m.opacity = pulse;

    // runner pose
    const g = this.runnerGroup;
    const playing = this.mode === "play";
    g.position.set(playing ? runner.x : 0, playing ? runner.y : 0, 0);
    const fall = playing && runner.falling ? fallAngle(runner.fall) : 0;
    g.rotation.x = fall;
    this.shadow.position.x = g.position.x;
    this.shadow.scale.setScalar(1 / (1 + g.position.y * 0.6));
    const airborne = playing && runner.y > 0.01;
    this.slideAmount += ((playing && runner.ducking ? 1 : 0) - this.slideAmount) * ease(14);
    this.airAmount += ((airborne ? 1 : 0) - this.airAmount) * ease(18);
    const vx = dt > 0 ? (runner.x - this.lastX) / dt : 0;
    this.lastX = runner.x;
    const dodge = THREE.MathUtils.clamp(vx / DODGE_FULL_SPEED, -1, 1);
    this.dodgeAmount += (dodge - this.dodgeAmount) * ease(22);
    this.squash = Math.max(0, this.squash - dt * 0.9);
    const sq = this.squash * Math.sin(Math.min(1, (0.16 - this.squash) / 0.16) * Math.PI + Math.PI / 2) ;
    g.scale.set(1 + Math.max(0, sq) * 0.5, 1 - Math.max(0, sq), 1 + Math.max(0, sq) * 0.5);
    if (this.rig.root.visible) {
      if (playing) {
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
      } else {
        standPose(this.rig, performance.now() / 1000);
      }
    }
    if (this.model) this.model.update(dt, runnerPose({ runPhase: runner.runPhase, airborne, slide: this.slideAmount }));

    // invulnerable after getting up: a soft see-through pulse instead of blinking
    const ghost = playing && runner.ghost > 0;
    const fade = ghost ? 0.4 + 0.3 * Math.sin(time * 26) : 1;
    for (const m of this.rigMats.fadeable) {
      m.transparent = fade < 1;
      m.opacity = fade;
    }
    for (const h of this.rigMats.hulls) h.visible = !ghost;
    // hit flash
    this.flash = Math.max(0, this.flash - dt * 3.5);
    const em = this.rigMats.lit.emissive.setRGB(this.flash * 0.9, this.flash * 0.15, this.flash * 0.15);
    if (playing && this.power) {
      // powered up: a pulsing glow in the token colour, blinking as it runs out
      const blink = this.powerLeft < 0.2 ? 0.5 + 0.5 * Math.sign(Math.sin(time * 18)) : 1;
      const k = (0.32 + 0.12 * Math.sin(time * 9)) * blink;
      this.tmpCol.set(POWER_COLOR[this.power]);
      em.r += this.tmpCol.r * k; em.g += this.tmpCol.g * k; em.b += this.tmpCol.b * k;
      this.trailT -= dt;
      if (this.trailT <= 0 && !runner.falling) {
        this.trailT = 0.04;
        this.fx.burst(runner.x, 0.5 + runner.y + 0.6 * (1 + Math.sin(time * 37)), 0.4, { color: POWER_COLOR[this.power], count: 1, speed: 0.6, up: 0.4, life: 0.4, gravity: 0, size: 0.16, back: speed * 0.7 });
      }
    }

    // dust while sliding
    this.dustT -= dt;
    if (playing && this.slideAmount > 0.6 && runner.y <= 0 && speed > 2 && this.dustT <= 0) {
      this.dustT = 0.05;
      this.fx.burst(runner.x, 0.05, 0.3, { color: "#D8D2C6", count: 2, speed: 1, up: 0.8, life: 0.5, gravity: 0.5, size: 0.2, back: speed * 0.6 });
    }
    this.fx.update(dt);

    // dizzy stars over the head while down
    if (playing && runner.falling && runner.fall > 0.25) {
      this.rig.head.getWorldPosition(this.headPos);
      this.stars.update(this.headPos, time, Math.min(1, (CFG.fallS - runner.fall) * 3));
    } else this.stars.update(null, time, 0);

    // camera
    this.shake = Math.max(0, this.shake - dt);
    const sh = this.shake * this.shake * 1.4;
    const sx = sh * (Math.sin(time * 61) + Math.sin(time * 37 + 1.3)) * 0.5;
    const sy = sh * (Math.sin(time * 53 + 0.7) + Math.sin(time * 29)) * 0.5;
    this.camX += (runner.x - this.camX) * ease(7);
    const speedK = THREE.MathUtils.clamp((speed - 6) / 8, 0, 1);
    const bob = playing && runner.y <= 0 && !runner.falling ? Math.abs(Math.sin(runner.runPhase)) * 0.05 * (0.5 + speedK) : 0;
    const playPos = this.tmp.set(this.camX + sx, CAM_Y + sy + bob, CAM_Z);
    const playLook = new THREE.Vector3(this.camX, LOOK_Y, LOOK_Z);
    const fov = this.baseFov + (playing ? speedK * 8 : 0);
    this.camera.fov += (fov - this.camera.fov) * ease(3);
    this.camera.updateProjectionMatrix();
    let pos: THREE.Vector3, look: THREE.Vector3;
    if (this.mode === "menu") {
      const sway = Math.sin(performance.now() / 2400) * 0.25;
      pos = this.menuCam.pos.clone().add(new THREE.Vector3(sway, 0, sway * 0.4));
      look = this.shiftLook(pos, this.menuCam.look, this.sideShift * 1.3);
    } else if (this.mode === "countdown") {
      const k = Math.min(1, this.modeT / 2.4);
      const e = k * k * (3 - 2 * k);
      pos = this.fromCam.pos.clone().lerp(playPos, e);
      look = this.fromCam.look.clone().lerp(playLook, e);
    } else if (this.mode === "over") {
      const a = this.modeT * 0.22, r = 5.5;
      const target = new THREE.Vector3(Math.sin(a + 0.35) * r, 2.2, Math.cos(a + 0.35) * r);
      const k = Math.min(1, this.modeT / 1.5);
      pos = this.fromCam.pos.clone().lerp(target, k * k * (3 - 2 * k));
      look = this.fromCam.look.clone().lerp(this.shiftLook(pos, new THREE.Vector3(0, 0.9, 0), this.sideShift * 2.2), Math.min(1, this.modeT / 1.2));
    } else {
      pos = playPos;
      look = playLook;
    }
    this.camera.position.copy(pos);
    this.lookAt.copy(look);
    this.camera.lookAt(look);
    this.sky.update(dt, this.camera, time);
  }

  /** Aim to the left of `target` (as the camera sees it) so the target sits right of centre. */
  private shiftLook(pos: THREE.Vector3, target: THREE.Vector3, by: number): THREE.Vector3 {
    const f = target.clone().sub(pos).setY(0).normalize();
    const right = new THREE.Vector3(-f.z, 0, f.x);
    return target.clone().addScaledVector(right, -by);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
