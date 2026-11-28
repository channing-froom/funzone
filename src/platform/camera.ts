/** Front camera as a hidden <video>. Must be started from a user gesture on iOS. */
export class Camera {
  readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private lastTime = -1;

  constructor() {
    this.video = document.createElement("video");
    this.video.setAttribute("playsinline", "");
    this.video.setAttribute("muted", "");
    this.video.muted = true;
    this.video.autoplay = true;
    this.video.className = "camera-video";
  }

  static supported(): boolean {
    return !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;
  }

  async start(): Promise<void> {
    if (this.stream) return;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: "user",
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 30 },
      },
    });
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.lastTime = -1;
  }

  get running(): boolean {
    return !!this.stream;
  }

  /** True once per new camera frame, so inference never runs twice on one frame. */
  hasNewFrame(): boolean {
    if (!this.stream || this.video.readyState < 2) return false;
    const t = this.video.currentTime;
    if (t === this.lastTime) return false;
    this.lastTime = t;
    return true;
  }

  get aspect(): number {
    return this.video.videoWidth && this.video.videoHeight
      ? this.video.videoWidth / this.video.videoHeight
      : 4 / 3;
  }
}
