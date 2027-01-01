import type { Rgb } from '../protocol/frames';
import type { CustomEffect, Look, Saved } from '../store/store';
import { APP_EFFECTS, noise, sunrise } from './appEffects';
import { ease, mix, rgb, scale } from './colour';

/** What a running effect may do to the light. */
export interface Output {
  colour(c: Rgb): void;
  pattern(id: number): void;
  speed(pct: number): void;
  off(): void;
}
/** Something that runs in the app and steers the light about 10 times a second. */
export interface Driver {
  /** `dt` is the time since the last call, in seconds. */
  tick(dt: number, out: Output): void;
  stop?(): void;
}

/** Speed slider to time stretch: a quarter at 0, normal at 50, double at 100. */
export const pace = (speed: number) => 2 ** ((speed - 50) / (speed < 50 ? 25 : 50));

/** No full change may come sooner than this, which keeps flashing under 3 times a second. */
const MIN_STEP = 0.35;

export function customFrame(fx: CustomEffect, t: number): Rgb {
  const colours = fx.colours.map(rgb);
  const n = colours.length;
  const hold = fx.style === 'jump' ? Math.max(MIN_STEP, fx.hold) : fx.hold;
  const fade = fx.style === 'jump' ? 0 : Math.max(MIN_STEP, fx.fade);
  const step = hold + fade;
  const i = Math.floor(t / step), into = t - i * step;
  const now = colours[i % n], next = colours[(i + 1) % n];
  switch (fx.style) {
    case 'jump': return now;
    case 'fade': return into < hold ? now : mix(now, next, ease((into - hold) / fade));
    case 'breathe': return scale(now, into < hold ? 1 : 1 - 0.9 * Math.sin((Math.PI * (into - hold)) / fade));
    case 'sparkle': return scale(mix(now, next, into / step), 0.35 + 0.65 * noise(t * 1.6, 4) ** 2);
  }
}

export function createDriver(look: Look, saved: Saved): Driver | null {
  let t = 0, real = 0;
  const clock = (dt: number) => { real += dt; t += dt * pace(saved.speed); };
  switch (look.kind) {
    case 'effect': {
      const fx = APP_EFFECTS.find((e) => e.id === look.id);
      if (!fx) return null;
      const mine = rgb(saved.colour);
      return { tick(dt, out) { clock(dt); out.colour(fx.frame(t, { mine, real, bpm: saved.bpm })); } };
    }
    case 'custom': {
      const fx = saved.custom.find((c) => c.id === look.id);
      if (!fx) return null;
      return {
        tick(dt, out) {
          // A jump is a flash, so the slider may not push it past the limit.
          const k = pace(saved.speed);
          t += dt * (fx.style === 'jump' ? Math.min(k, Math.max(MIN_STEP, fx.hold) / MIN_STEP) : Math.min(k, 2));
          out.colour(customFrame(fx, t));
        },
      };
    }
    case 'playlist': {
      const ids = saved.favourites.filter((k) => k.startsWith('p:')).map((k) => Number(k.slice(2)));
      if (!ids.length) return null;
      let i = -1, left = 0;
      return {
        tick(dt, out) {
          left -= dt;
          if (left > 0) return;
          left = saved.playlist.every;
          i = saved.playlist.shuffle && ids.length > 2
            ? (i + 1 + Math.floor(Math.random() * (ids.length - 1))) % ids.length
            : (i + 1) % ids.length;
          out.pattern(ids[i]);
        },
      };
    }
    // These two follow the clock, so they catch up if the phone pauses the page.
    case 'sunrise':
      return { tick: (_, out) => out.colour(sunrise(1 - (look.at - Date.now()) / (look.minutes * 60000))) };
    case 'sleep': {
      const from = rgb(look.from);
      return {
        tick(_, out) {
          const left = (look.at - Date.now()) / (look.minutes * 60000);
          if (left <= 0) out.off();
          else out.colour(scale(from, left));
        },
      };
    }
    default: return null;
  }
}
