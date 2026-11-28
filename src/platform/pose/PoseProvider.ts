export interface Landmark {
  x: number; // 0..1, image space (not mirrored)
  y: number; // 0..1, y down
  z: number;
  v: number; // visibility 0..1
}

export interface PosePerson {
  landmarks: Landmark[];
}

export interface PoseProvider {
  readonly name: string;
  init(): Promise<void>;
  /** Synchronous detection on the current video frame. */
  detect(video: HTMLVideoElement, tMs: number): PosePerson[];
  dispose(): void;
}
