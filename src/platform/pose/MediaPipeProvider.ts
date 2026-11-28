import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import type { PosePerson, PoseProvider } from "./PoseProvider";

const CDN_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const CDN_MODEL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task";

async function exists(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: "HEAD" });
    return r.ok && !(r.headers.get("content-type") ?? "").includes("text/html");
  } catch {
    return false;
  }
}

export class MediaPipeProvider implements PoseProvider {
  readonly name = "MediaPipe Pose (lite)";
  delegate: "GPU" | "CPU" = "GPU";
  private lm: PoseLandmarker | null = null;
  private lastTs = -1;

  constructor(private numPoses = 1) {}

  async init(): Promise<void> {
    const base = import.meta.env.BASE_URL;
    const localWasm = `${base}mediapipe/wasm`;
    const localModel = `${base}models/pose_landmarker_lite.task`;
    const wasm = (await exists(`${localWasm}/vision_wasm_internal.wasm`)) ? localWasm : CDN_WASM;
    const model = (await exists(localModel)) ? localModel : CDN_MODEL;
    const fileset = await FilesetResolver.forVisionTasks(wasm);
    const make = (delegate: "GPU" | "CPU") =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: model, delegate },
        runningMode: "VIDEO",
        numPoses: this.numPoses,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    try {
      this.lm = await make("GPU");
      this.delegate = "GPU";
    } catch (err) {
      console.warn("GPU delegate failed, falling back to CPU", err);
      this.lm = await make("CPU");
      this.delegate = "CPU";
    }
  }

  detect(video: HTMLVideoElement, tMs: number): PosePerson[] {
    if (!this.lm) return [];
    const ts = Math.max(tMs, this.lastTs + 1); // must strictly increase
    this.lastTs = ts;
    const res = this.lm.detectForVideo(video, ts);
    return res.landmarks.map((pts) => ({
      landmarks: pts.map((p) => ({ x: p.x, y: p.y, z: p.z, v: p.visibility ?? 1 })),
    }));
  }

  dispose(): void {
    this.lm?.close();
    this.lm = null;
  }
}
