import type { Rgb } from '../protocol/frames';
import { along, mix, rgb, scale } from '../effects/colour';
import type { Output } from '../effects/drivers';
import type { MusicStyle, Saved } from '../store/store';
import type { Features } from './analysis';

export const PALETTES: Record<string, string[]> = {
  Aurora: ['#1fe08a', '#12b8c8', '#3f5cff', '#9a4dff'],
  Ocean: ['#0a3fb8', '#0c8fd6', '#19cfc4'],
  Ember: ['#ff3a1f', '#ff8a2a', '#ffb866'],
  Lavender: ['#8f6fff', '#d07fff', '#ff9fc8'],
  Forest: ['#1f9f4a', '#a8d050', '#19b89a'],
  Dusk: ['#ffb04a', '#ff5f6e', '#8f4fd8'],
  Neon: ['#ff1fa8', '#1fe0ff', '#8a2fff', '#f8ff3a'],
};

export const STYLE_INFO: Record<MusicStyle, { name: string; about: string }> = {
  chill: { name: 'Chill', about: 'Slow and soft, never flashes' },
  drift: { name: 'Drift', about: 'Colours wander, louder is brighter' },
  pulse: { name: 'Pulse', about: 'Your colour breathes with the bass' },
  spectrum: { name: 'Spectrum', about: 'Bass, voice and treble mix the colour' },
  beat: { name: 'Beat colours', about: 'A new colour on each beat' },
  live: { name: 'Live patterns', about: 'Moving patterns that follow the energy' },
};

/** Gentle built-in patterns for Live patterns when there are no favourites yet. */
export const LIVE_DEFAULT = [83, 199, 39, 204, 87, 202, 43];
const MIN_SWITCH = 8;
/** Fewer than 3 colour changes a second, even for very fast songs. */
const MIN_BEAT = 0.34;

/** Turns music into light, one step at a time. */
export class StylePlayer {
  private pos = 0;
  private quiet = 0;
  private slow = 0;
  private fast = 0;
  private seenBeats = 0;
  private sinceBeat = 9;
  private from: Rgb | null = null;
  private index = 0;
  private sinceSwitch = Infinity;
  private sinceSpeed = 9;
  private live = -1;

  constructor(private saved: Saved) {}

  step(f: Features, dt: number, out: Output): void {
    const m = this.saved.music;
    this.slow += (f.level - this.slow) * (1 - Math.exp(-dt / 4));
    this.fast += (f.level - this.fast) * (1 - Math.exp(-dt / 0.8));
    if (m.style === 'live') { this.stepLive(f, dt, out); return; }
    this.sinceSwitch = Infinity; // Coming back to Live patterns starts one straight away.

    const palette = (PALETTES[m.palette] ?? PALETTES.Aurora).map(rgb);
    const amount = m.intensity / 100;
    // Ease into a calm glow when the music stops, and come back a little faster.
    this.quiet += ((f.silent ? 1 : 0) - this.quiet) * (1 - Math.exp(-dt / (f.silent ? 1.2 : 0.4)));
    const colour = this.colour(f, dt, palette, amount);
    out.colour(mix(colour, scale(palette[0], 0.3), this.quiet));
  }

  private colour(f: Features, dt: number, palette: Rgb[], amount: number): Rgb {
    const { style, smoothness } = this.saved.music;
    const dimmed = (x: number, most: number) => 1 - most * amount * (1 - x);
    switch (style) {
      case 'pulse': return scale(rgb(this.saved.colour), dimmed(f.bass, 0.9));
      case 'spectrum': {
        const parts = [f.bass, f.mids, f.highs].map((x) => 0.04 + x ** (1 + amount));
        const total = parts[0] + parts[1] + parts[2];
        const lead = mix(palette[0], palette[1], parts[1] / (parts[0] + parts[1]));
        return scale(mix(lead, palette[2], parts[2] / total), dimmed(Math.max(f.bass, f.mids, f.highs), 0.75));
      }
      case 'beat': {
        this.sinceBeat += dt;
        if (f.beats !== this.seenBeats && this.sinceBeat >= MIN_BEAT) {
          this.from = palette[this.index % palette.length];
          this.index++;
          this.sinceBeat = 0;
        }
        this.seenBeats = f.beats;
        const to = palette[this.index % palette.length];
        const blend = this.from ? mix(this.from, to, this.sinceBeat / (0.08 + smoothness * 0.007)) : to;
        return scale(blend, dimmed(Math.exp(-this.sinceBeat * 2), 0.5));
      }
      case 'drift':
        this.pos += dt / (5 + smoothness * 0.12);
        return scale(along(palette, this.pos), dimmed(f.level, 0.7));
      default: // chill
        this.pos += dt / (10 + smoothness * 0.2);
        return scale(along(palette, this.pos), dimmed(this.slow * 0.5 + this.fast * 0.5, 0.45));
    }
  }

  private stepLive(f: Features, dt: number, out: Output): void {
    const favourites = this.saved.favourites.filter((k) => k.startsWith('p:')).map((k) => Number(k.slice(2)));
    const set = favourites.length > 1 ? favourites : LIVE_DEFAULT;
    this.sinceSwitch += dt;
    this.sinceSpeed += dt;
    const changed = Math.abs(this.fast - this.slow) > 0.22;
    if (this.sinceSwitch >= MIN_SWITCH && (changed || this.sinceSwitch > 60)) {
      this.live = (this.live + 1) % set.length;
      this.sinceSwitch = 0;
      out.pattern(set[this.live]);
    }
    if (this.sinceSpeed >= 0.6) {
      this.sinceSpeed = 0;
      const top = 30 + this.saved.music.intensity * 0.65;
      out.speed(f.silent ? 8 : Math.round((10 + this.fast * top) / 5) * 5);
    }
  }
}
