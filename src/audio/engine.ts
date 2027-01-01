import type { Driver, Output } from '../effects/drivers';
import type { Saved } from '../store/store';
import { Analyser, type Features } from './analysis';
import type { AudioSource } from './sources';
import { StylePlayer } from './styles';

const QUIET: Features = { bass: 0, mids: 0, highs: 0, level: 0, beats: 0, silent: true };

/** Listens to live sound and steers the light. Sound is analysed here and never stored or sent. */
export class MusicEngine implements Driver {
  now: Features = QUIET;
  /** Called if the sound stops for a reason other than `stop`, such as a phone call. */
  onEnded: () => void = () => {};

  private raf = 0;
  private analyser = new Analyser();
  private history: { t: number; f: Features }[] = [];
  private player: StylePlayer;

  static async start(source: AudioSource, saved: Saved): Promise<MusicEngine> {
    // Created before waiting for permission: iPhones only allow sound to start from a tap.
    const ctx = new AudioContext();
    try {
      const stream = await source.open();
      await ctx.resume();
      return new MusicEngine(ctx, stream, saved);
    } catch (e) {
      void ctx.close();
      throw e;
    }
  }

  private constructor(private ctx: AudioContext, private stream: MediaStream, private saved: Saved) {
    this.player = new StylePlayer(saved);
    const node = ctx.createAnalyser();
    node.fftSize = 2048;
    node.smoothingTimeConstant = 0;
    ctx.createMediaStreamSource(stream).connect(node);
    stream.getAudioTracks()[0]?.addEventListener('ended', () => this.onEnded());

    const db = new Float32Array(node.frequencyBinCount);
    const wave = new Float32Array(node.fftSize);
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      node.getFloatFrequencyData(db);
      node.getFloatTimeDomainData(wave);
      const mags = db.map((d) => (d > -200 ? 10 ** (d / 20) : 0));
      const rms = Math.sqrt(wave.reduce((s, x) => s + x * x, 0) / wave.length);
      const t = performance.now() / 1000;
      const release = 0.12 + (this.saved.music.smoothness / 100) * 1.1;
      this.now = this.analyser.next(mags, ctx.sampleRate / node.fftSize, rms, t, release);
      this.history.push({ t, f: this.now });
      while (this.history.length > 1 && t - this.history[0].t > 0.5) this.history.shift();
    };
    loop();
  }

  tick(dt: number, out: Output): void {
    // The newest reading that is at least as old as the chosen delay.
    const cutoff = performance.now() / 1000 - this.saved.music.delay / 1000;
    let f = this.history[0]?.f ?? QUIET;
    for (const h of this.history) if (h.t <= cutoff) f = h.f;
    this.player.step(f, dt, out);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.onEnded = () => {};
    this.stream.getTracks().forEach((t) => t.stop());
    void this.ctx.close();
  }
}
