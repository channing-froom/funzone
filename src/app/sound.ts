/**
 * WebAudio sound for Street Runner: synthesised effects and a small step-sequenced music
 * loop that adds layers and speeds up with each stage. Nothing to download. Must be
 * unlocked from a user gesture.
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let sfxBus: GainNode | null = null;
let musicBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
const MUTE_KEY = "funzone.muted";
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } })();

export function unlockAudio(): void {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.9;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp).connect(ctx.destination);
      sfxBus = ctx.createGain();
      sfxBus.connect(master);
      musicBus = ctx.createGain();
      musicBus.gain.value = 0.32;
      musicBus.connect(master);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      // deterministic white noise (no Math.random in the game)
      let s = 1234567;
      for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x7fffffff) * 2 - 1; }
    }
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    ctx = null;
  }
}

export const isMuted = () => muted;
export function setMuted(m: boolean): void {
  muted = m;
  try { localStorage.setItem(MUTE_KEY, m ? "1" : "0"); } catch { /* ignore */ }
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.05);
}

const mtof = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function tone(freq: number, dur: number, type: OscillatorType, gain: number, at = 0, bus = sfxBus, glideTo?: number, attack = 0.005): void {
  if (!ctx || !bus) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(bus);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, gain: number, filter: BiquadFilterType, f0: number, f1 = f0, at = 0, bus = sfxBus, q = 1): void {
  if (!ctx || !bus || !noiseBuf) return;
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(bus);
  src.start(t, (t * 7.3) % 0.8);
  src.stop(t + dur + 0.02);
}

/** Old simple blip, kept for the menus. */
export function blip(freq: number, dur = 0.08, type: OscillatorType = "square", gain = 0.05): void {
  tone(freq, dur, type, gain);
}

export const sfx = {
  /** Each coin in a quick chain climbs a step up the scale. */
  coin(combo: number): void {
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const n = 84 + scale[Math.min(combo - 1, scale.length - 1)];
    tone(mtof(n), 0.09, "square", 0.05);
    tone(mtof(n + 7), 0.14, "triangle", 0.05, 0.05);
  },
  jump(): void { tone(320, 0.16, "triangle", 0.07, 0, sfxBus, 720); noise(0.12, 0.03, "bandpass", 1800, 4000); },
  land(): void { tone(110, 0.12, "sine", 0.14, 0, sfxBus, 55); noise(0.1, 0.06, "lowpass", 900, 200); },
  step(): void { noise(0.05, 0.035, "lowpass", 500, 150); },
  whoosh(): void { noise(0.22, 0.07, "bandpass", 600, 2600, 0, sfxBus, 2.5); },
  slide(): void { noise(0.35, 0.05, "bandpass", 2200, 700, 0, sfxBus, 1.5); },
  hit(): void {
    noise(0.3, 0.22, "lowpass", 2400, 120);
    tone(140, 0.35, "sawtooth", 0.09, 0, sfxBus, 45);
    tone(880, 0.08, "square", 0.04, 0.02, sfxBus, 440);
  },
  lifeUp(): void { [0, 4, 7, 12].forEach((s, i) => tone(mtof(76 + s), 0.16, "triangle", 0.07, i * 0.07)); },
  stage(): void {
    noise(0.7, 0.06, "bandpass", 400, 5000, 0, sfxBus, 3);
    [0, 7, 12].forEach((s, i) => tone(mtof(72 + s), 0.25, "square", 0.04, 0.45 + i * 0.08));
  },
  beep(final: boolean): void { tone(final ? 1046 : 523, final ? 0.35 : 0.12, "square", 0.06); },
  hint(): void { tone(988, 0.1, "triangle", 0.06); tone(1318, 0.14, "triangle", 0.06, 0.09); },
  gameOver(): void { [7, 4, 0, -5].forEach((s, i) => tone(mtof(67 + s), 0.24, "triangle", 0.08, i * 0.16)); },
  newBest(): void { [0, 4, 7, 12, 16].forEach((s, i) => tone(mtof(72 + s), 0.2, "square", 0.05, i * 0.08)); },
  click(): void { tone(660, 0.05, "triangle", 0.05); },
  /** Power-up picked up: a rising sweep and a bright chord. */
  power(kind: "boost" | "smash"): void {
    noise(0.5, 0.08, "bandpass", 500, 6000, 0, sfxBus, 3);
    const root = kind === "boost" ? 74 : 69;
    [0, 7, 12, 16].forEach((s, i) => tone(mtof(root + s), 0.22, "square", 0.05, i * 0.05));
  },
  powerEnd(): void { [12, 7, 0].forEach((s, i) => tone(mtof(72 + s), 0.14, "triangle", 0.06, i * 0.07)); },
  /** Overhead ring grabbed: a bright three-note chime. */
  ring(): void { [0, 4, 7].forEach((s, i) => tone(mtof(84 + s), 0.12, "triangle", 0.05, i * 0.045)); },
  punch(): void { noise(0.12, 0.08, "bandpass", 900, 300); tone(160, 0.08, "square", 0.04, 0, sfxBus, 80); },
  /** A perfect jump or slide: a bright blip that climbs with the streak. */
  perfect(run: number): void {
    const n = 79 + Math.min(run - 1, 7) * 2;
    tone(mtof(n), 0.08, "square", 0.045);
    tone(mtof(n + 12), 0.12, "triangle", 0.04, 0.05);
  },
  /** An obstacle smashed out of the way. */
  smash(): void {
    noise(0.22, 0.18, "lowpass", 3200, 300);
    tone(220, 0.18, "square", 0.06, 0, sfxBus, 90);
    tone(1320, 0.08, "triangle", 0.05, 0.03);
  },
};

/* ------------------------------------------------------------------ music */

const PROG = [[48, 52, 55], [43, 47, 50], [45, 48, 52], [41, 45, 48]]; // C, G, Am, F
const BPM = [104, 112, 120, 128];

class Music {
  private timer: number | null = null;
  private step = 0;
  private next = 0;
  level = 0;
  /** Faster tempo while boosting. */
  fast = false;

  start(): void {
    if (!ctx || this.timer !== null) return;
    this.step = 0;
    this.next = ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 25);
    musicBus?.gain.setTargetAtTime(0.32, ctx.currentTime, 0.2);
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.fast = false;
    this.timer = null;
  }

  duck(on: boolean): void {
    if (ctx && musicBus) musicBus.gain.setTargetAtTime(on ? 0.12 : 0.32, ctx.currentTime, 0.15);
  }

  private schedule(): void {
    if (!ctx) return;
    const sixteenth = 60 / (BPM[this.level] * (this.fast ? 1.2 : 1)) / 4;
    while (this.next < ctx.currentTime + 0.12) {
      this.play(this.step, this.next - ctx.currentTime);
      this.next += sixteenth;
      this.step = (this.step + 1) % 64;
    }
  }

  private play(step: number, at: number): void {
    const s = step % 16, bar = Math.floor(step / 16), chord = PROG[bar], L = this.level, bus = musicBus;
    // kick
    if (s % 8 === 0 || (L >= 2 && s === 10)) tone(150, 0.18, "sine", 0.5, at, bus, 45);
    // snare
    if (L >= 1 && (s === 4 || s === 12)) noise(0.14, L >= 3 ? 0.22 : 0.16, "bandpass", 1800, 1200, at, bus, 0.8);
    // hats
    if (s % 4 === 2 || (L >= 1 && s % 2 === 1 && L >= 2)) noise(0.04, s % 4 === 2 ? 0.07 : 0.035, "highpass", 7000, 7000, at, bus);
    // bass
    if ([0, 3, 6, 8, 11, 14].includes(s)) tone(mtof(chord[0] - 12 + (s === 14 && L >= 1 ? 7 : 0)), 0.16, "triangle", 0.28, at, bus);
    // chord stabs
    if (L >= 1 && (s === 2 || s === 10)) chord.forEach((n) => tone(mtof(n + 12), 0.18, "square", 0.025, at, bus));
    // arpeggio lead
    if (L >= 2 && s % 2 === 0) {
      const n = chord[(s / 2) % 3] + 24 + (s >= 8 && L >= 3 ? 12 : 0);
      tone(mtof(n), 0.1, "square", 0.022, at, bus);
    }
  }
}

export const music = new Music();
