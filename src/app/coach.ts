import { isMuted } from "./sound";

const KEY = "funzone.coach";

/**
 * Spoken coaching cues through the browser's speech synthesis. Quiet when sound is muted
 * or the coach is switched off; never talks over itself, and spaces cues out.
 */
class Coach {
  on = (() => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } })();
  private lastAt = 0;
  private voice: SpeechSynthesisVoice | null = null;

  get supported(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  setOn(on: boolean): void {
    this.on = on;
    try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* ignore */ }
    if (!on) this.stop();
  }

  /** Say a short cue. `urgent` cues cut in; others are skipped if one played in the last `gapS` seconds. */
  say(text: string, { urgent = false, gapS = 3 } = {}): void {
    if (!this.on || isMuted() || !this.supported) return;
    const now = performance.now() / 1000;
    const synth = window.speechSynthesis;
    if (!urgent && (now - this.lastAt < gapS || synth.speaking)) return;
    if (urgent) synth.cancel();
    this.lastAt = now;
    const u = new SpeechSynthesisUtterance(text);
    this.voice ??= synth.getVoices().find((v) => /^en(-|_)/i.test(v.lang)) ?? null;
    if (this.voice) u.voice = this.voice;
    u.rate = 1.08;
    u.pitch = 1.05;
    u.volume = 0.9;
    synth.speak(u);
  }

  stop(): void {
    if (this.supported) window.speechSynthesis.cancel();
  }
}

export const coach = new Coach();
