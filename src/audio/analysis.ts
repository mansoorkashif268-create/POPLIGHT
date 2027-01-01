/** Turns sound into a few steady numbers. No browser features here, so it can be tested. */

export interface Features {
  bass: number;
  mids: number;
  highs: number;
  level: number;
  /** Goes up by one on every beat. */
  beats: number;
  silent: boolean;
}

const FLOOR = 1e-7;

/** Rescales against the last few seconds, so quiet and loud songs both use the full range. */
export class Normaliser {
  private high = 0;
  private low = 0;
  private started = false;
  constructor(private memory = 5) {}
  next(x: number, dt: number): number {
    if (!this.started) { this.started = true; this.high = x; this.low = x; }
    const k = 1 - Math.exp(-dt / this.memory);
    this.high = Math.max(x, this.high + (x - this.high) * k);
    this.low = Math.min(x, this.low + (x - this.low) * k);
    // Without a minimum spread, steady hiss would be blown up into wild movement.
    const span = Math.max(this.high - this.low, this.high * 0.35, FLOOR);
    return Math.min(1, Math.max(0, (x - this.low) / span));
  }
}

/** Jumps up quickly and sinks slowly: punchy but not jittery. */
export class Envelope {
  value = 0;
  constructor(private attack = 0.03) {}
  next(x: number, dt: number, release: number): number {
    const time = x > this.value ? this.attack : release;
    this.value += (x - this.value) * (1 - Math.exp(-dt / time));
    return this.value;
  }
}

/** Finds sudden rises in the bass (spectral flux) against a threshold that follows the song. */
export class BeatDetector {
  private previous: Float32Array | null = null;
  private history: { t: number; flux: number }[] = [];
  private lastBeat = -Infinity;

  next(bassBins: Float32Array, t: number): boolean {
    const now = bassBins.map((m) => Math.log1p(m * 1000));
    let flux = 0;
    if (this.previous) for (let i = 0; i < now.length; i++) flux += Math.max(0, now[i] - this.previous[i]);
    this.previous = now;
    this.history = this.history.filter((h) => t - h.t < 1.5);
    const n = this.history.length;
    const mean = n ? this.history.reduce((s, h) => s + h.flux, 0) / n : 0;
    const spread = n ? Math.sqrt(this.history.reduce((s, h) => s + (h.flux - mean) ** 2, 0) / n) : 0;
    this.history.push({ t, flux });
    const beat = n > 10 && flux > mean + 1.8 * spread + 0.12 * now.length && t - this.lastBeat >= 0.25;
    if (beat) this.lastBeat = t;
    return beat;
  }
}

const SILENCE_RMS = 0.0015;
const SILENCE_AFTER = 1.5;

export class Analyser {
  private norm = { bass: new Normaliser(), mids: new Normaliser(), highs: new Normaliser(), level: new Normaliser() };
  private env = { bass: new Envelope(), mids: new Envelope(), highs: new Envelope(), level: new Envelope(0.06) };
  private beat = new BeatDetector();
  private beats = 0;
  private lastTime = -1;
  private lastLoud = 0;

  /** `mags` are linear FFT magnitudes, `hzPerBin` their spacing, `t` seconds, `release` seconds. */
  next(mags: Float32Array, hzPerBin: number, rms: number, t: number, release: number): Features {
    const dt = this.lastTime < 0 ? 1 / 60 : Math.min(0.25, Math.max(0.001, t - this.lastTime));
    this.lastTime = t;
    const band = (lo: number, hi: number) =>
      mags.subarray(Math.max(1, Math.round(lo / hzPerBin)), Math.round(hi / hzPerBin) + 1);
    const energy = (b: Float32Array) => Math.sqrt(b.reduce((s, m) => s + m * m, 0) / Math.max(1, b.length));
    const bassBins = band(20, 150);
    if (rms > SILENCE_RMS) this.lastLoud = t;
    const silent = t - this.lastLoud > SILENCE_AFTER;
    if (this.beat.next(bassBins, t) && !silent) this.beats++;
    const run = (k: keyof typeof this.norm, x: number) =>
      this.env[k].next(silent ? 0 : this.norm[k].next(x, dt), dt, release);
    return {
      bass: run('bass', energy(bassBins)),
      mids: run('mids', energy(band(150, 2000))),
      highs: run('highs', energy(band(2000, 10000))),
      level: run('level', rms),
      beats: this.beats,
      silent,
    };
  }
}
