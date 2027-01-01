import type { Rgb } from '../protocol/frames';
import { along, ease, mix, rgb, scale } from './colour';

export interface FrameContext {
  /** The last plain colour the user chose. */
  mine: Rgb;
  /** Real seconds since start, not affected by the speed slider. */
  real: number;
  bpm: number;
}
export interface AppEffect {
  id: string;
  name: string;
  group: 'Calm' | 'Party' | 'Useful';
  colours: string;
  /** `t` is seconds, stretched by the speed slider (between a quarter and double speed). */
  frame: (t: number, ctx: FrameContext) => Rgb;
}

const list = (s: string) => s.split(' ').map(rgb);

/** Smooth random values from 0 to 1 that change about once per unit of `x`. */
export function noise(x: number, seed = 0): number {
  const at = (n: number) => { const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x);
  return at(i) + (at(i + 1) - at(i)) * ease(x - i);
}
const wave = (t: number, period: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / period);

const loop = (colours: string, seconds: number, low = 1, breath = 9) => {
  const c = list(colours);
  return (t: number) => scale(along(c, t / seconds), low + (1 - low) * wave(t, breath));
};

/** Flashes are kept to 3 a second or fewer even at the top speed. */
export const APP_EFFECTS: AppEffect[] = [
  { id: 'aurora', name: 'Aurora', group: 'Calm', colours: '1fe08a 12b8c8 3f5cff 9a4dff 2a8cff',
    frame: loop('1fe08a 12b8c8 3f5cff 9a4dff 2a8cff', 7, 0.6, 11) },
  { id: 'ocean', name: 'Ocean', group: 'Calm', colours: '0a3fb8 0c8fd6 19cfc4 0f6fd0',
    frame: loop('0a3fb8 0c8fd6 19cfc4 0f6fd0', 6, 0.55, 8) },
  { id: 'lava', name: 'Lava lamp', group: 'Calm', colours: 'ff3a1f ff7a1f ff2f6e c02fd0',
    frame: loop('ff3a1f ff7a1f ff2f6e c02fd0', 9, 0.8, 13) },
  { id: 'candle', name: 'Candle', group: 'Calm', colours: 'ff8a2a ffb050',
    frame: (t) => scale(mix(rgb('ff7a1e'), rgb('ffb050'), noise(t * 1.3)), 0.62 + 0.25 * noise(t * 2.2, 3) + 0.13 * noise(t * 5, 7)) },
  { id: 'fireplace', name: 'Fireplace', group: 'Calm', colours: 'ff3a0c ff7a1a ffa53a',
    frame: (t) => scale(mix(rgb('ff340a'), rgb('ffa038'), noise(t * 1.8)), 0.5 + 0.3 * noise(t * 2.6, 2) + 0.2 * noise(t * 4.5, 5)) },
  { id: 'sunset', name: 'Sunset', group: 'Calm', colours: 'ffb04a ff6f4a ff4f7e 8f4fd8',
    frame: loop('ffb04a ff6f4a ff4f7e 8f4fd8 ff4f7e ff6f4a', 12) },
  { id: 'breathing', name: 'Breathing', group: 'Calm', colours: 'ffb46e 5a3f2a',
    frame: (t, { mine }) => scale(mine, 0.12 + 0.88 * ease(wave(t, 9))) },
  { id: 'rainbow', name: 'Slow rainbow', group: 'Calm', colours: 'ff4040 ffd040 40e070 40b0ff a060ff',
    frame: loop('ff3030 ffc830 38e068 30b0ff 9858ff', 14) },

  { id: 'neon', name: 'Neon club', group: 'Party', colours: 'ff1fa8 1fe0ff 8a2fff',
    frame: loop('ff1fa8 1fe0ff 8a2fff ff3f5f', 1.4, 0.7, 2) },
  { id: 'pulse', name: 'Beat pulse', group: 'Party', colours: 'ff5f7e 401820',
    frame: (_, { mine, real, bpm }) => {
      const beat = (real * Math.min(bpm, 180)) / 60;
      return scale(mine, 0.25 + 0.75 * Math.exp(-2.6 * (beat % 1)));
    } },
  { id: 'jump', name: 'Colour jump', group: 'Party', colours: 'ff3030 ffd030 30e060 30a0ff c040ff',
    frame: (t) => list('ff3030 ffd030 30e060 30a0ff c040ff')[Math.floor(t / 0.9) % 5] },
  { id: 'police', name: 'Police', group: 'Party', colours: 'ff1020 1030ff',
    frame: (t) => (t % 1.4 < 0.7 ? rgb('ff1020') : rgb('1030ff')) },
  { id: 'lightning', name: 'Lightning', group: 'Party', colours: '1a2a70 e8f0ff 1a2a70 243a90',
    frame: (t) => {
      const strike = Math.floor(t / 6), into = t - strike * 6 - 4 * noise(strike + 0.5, 9);
      const flash = Math.max(into >= 0 ? Math.exp(-into * 5) : 0, into >= 0.8 ? 0.7 * Math.exp(-(into - 0.8) * 4) : 0);
      return mix(rgb('141f58'), rgb('e8f0ff'), flash);
    } },

  { id: 'focus', name: 'Focus light', group: 'Useful', colours: 'f4f8ff', frame: () => rgb('f4f8ff') },
  { id: 'movie', name: 'Movie light', group: 'Useful', colours: '6a3a1c 3a2450', frame: () => rgb('6a3a1c') },
];

const SUNRISE = list('000000 3a0a08 a8300c ff8a2a ffd9a0');

/** `p` runs from 0 (dark) to 1 (morning). */
export const sunrise = (p: number): Rgb => {
  const x = Math.min(1, Math.max(0, p)) * (SUNRISE.length - 1);
  const i = Math.min(SUNRISE.length - 2, Math.floor(x));
  return mix(SUNRISE[i], SUNRISE[i + 1], x - i);
};
