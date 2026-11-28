import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import type { RunnerPose } from "./runnerPose";

/** Arms hang this far below the T-pose the model is authored in. */
const ARM_DOWN = 1.25;

/**
 * A modelled runner loaded from a VRM file (for example one exported from
 * VRoid Studio). The pose comes from runnerPose(), so the model needs no
 * animation clips of its own.
 */
export class VrmRunner {
  readonly object: THREE.Object3D;
  private hipsRestY: number;
  private legLength: number;

  private constructor(private vrm: VRM) {
    this.object = vrm.scene;
    // VRM models face +Z; the runner heads down the street towards -Z.
    this.object.rotation.y = Math.PI;
    const hips = this.bone("hips");
    this.hipsRestY = hips?.position.y ?? 0;
    const foot = this.bone("leftFoot");
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    this.object.updateMatrixWorld(true);
    this.legLength = hips && foot ? hips.getWorldPosition(a).distanceTo(foot.getWorldPosition(b)) : 0.8;
  }

  /**
   * Resolves to null when there is no model at `url`, so the caller keeps its
   * built-in runner. The VRM library is only downloaded when a model exists.
   */
  static async tryLoad(url: string): Promise<VrmRunner | null> {
    const head = await fetch(url, { method: "HEAD" });
    const type = head.headers.get("content-type") ?? "";
    // a dev server answers a missing file with index.html, so check the type too
    if (!head.ok || type.includes("text/html")) return null;
    const [{ GLTFLoader }, { VRMLoaderPlugin, VRMUtils }] = await Promise.all([
      import("three/addons/loaders/GLTFLoader.js"),
      import("@pixiv/three-vrm"),
    ]);
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.loadAsync(url);
    const vrm = gltf.userData.vrm as VRM | undefined;
    if (!vrm) return null;
    VRMUtils.rotateVRM0(vrm);
    VRMUtils.combineSkeletons(gltf.scene);
    vrm.scene.traverse((o) => {
      o.frustumCulled = false;
    });
    return new VrmRunner(vrm);
  }

  private bone(name: Parameters<VRM["humanoid"]["getNormalizedBoneNode"]>[0]): THREE.Object3D | null {
    return this.vrm.humanoid.getNormalizedBoneNode(name);
  }

  update(dt: number, pose: RunnerPose): void {
    // Normalised bones: identity is a T-pose facing +Z, left arm along +X.
    // A limb hanging down swings forward with a negative X rotation.
    const hips = this.bone("hips");
    if (hips) {
      hips.position.y = this.hipsRestY - pose.hipsDrop * this.legLength;
      hips.rotation.set(-pose.pitchBack, 0, 0);
    }
    this.bone("spine")?.rotation.set(pose.lean * 0.6, 0, 0);
    this.bone("chest")?.rotation.set(pose.lean * 0.4, 0, 0);
    this.bone("neck")?.rotation.set(-pose.lean * 0.5, 0, 0);

    this.bone("leftUpperLeg")?.rotation.set(-pose.legL.swing, 0, 0);
    this.bone("rightUpperLeg")?.rotation.set(-pose.legR.swing, 0, 0);
    this.bone("leftLowerLeg")?.rotation.set(pose.legL.bend, 0, 0);
    this.bone("rightLowerLeg")?.rotation.set(pose.legR.bend, 0, 0);

    this.bone("leftUpperArm")?.rotation.set(-pose.armL.swing, 0, -ARM_DOWN);
    this.bone("rightUpperArm")?.rotation.set(-pose.armR.swing, 0, ARM_DOWN);
    // forearms lie along X in the T-pose, so the elbow bends around Y
    this.bone("leftLowerArm")?.rotation.set(0, -pose.armL.bend, 0);
    this.bone("rightLowerArm")?.rotation.set(0, pose.armR.bend, 0);

    this.vrm.update(dt);
  }
}
