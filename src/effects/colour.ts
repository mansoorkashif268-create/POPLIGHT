import type { Rgb } from '../protocol/frames';

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.replace('#', ''), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
};
export const hex = (c: Rgb): string =>
  '#' + [c.r, c.g, c.b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');

/** Accepts "#f80", "ff8800" and so on. Returns null for anything else. */
export function readHex(text: string): string | null {
  const t = text.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(t)) return '#' + [...t].map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/.test(t) ? '#' + t : null;
}

/** Hue 0-360, saturation 0-1, at full value. */
export function fromWheel(hue: number, sat: number): Rgb {
  const f = (n: number) => {
    const k = (n + hue / 60) % 6;
    return 255 * (1 - sat * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return { r: f(5), g: f(3), b: f(1) };
}
export function toWheel({ r, g, b }: Rgb): { hue: number; sat: number } {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return { hue: 0, sat: 0 };
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: h * 60, sat: d / max };
}

const toLinear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const fromLinear = (c: number) => 255 * clamp01(c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

export interface Oklch { l: number; c: number; h: number }

export function toOklch(col: Rgb): Oklch {
  const r = toLinear(col.r), g = toLinear(col.g), b = toLinear(col.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(a, bb), h: Math.atan2(bb, a) };
}
export function fromOklch({ l: L, c, h }: Oklch): Rgb {
  const a = c * Math.cos(h), b = c * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

/** Blends the way the eye sees it, going the short way round the hue circle. */
export function mix(from: Rgb, to: Rgb, t: number): Rgb {
  const k = clamp01(t);
  if (k === 0) return from;
  if (k === 1) return to;
  const a = toOklch(from), b = toOklch(to);
  // Greys have no real hue, so borrow the other colour's.
  const ah = a.c < 0.02 ? b.h : a.h, bh = b.c < 0.02 ? ah : b.h;
  const turn = ((bh - ah + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  return fromOklch({ l: a.l + (b.l - a.l) * k, c: a.c + (b.c - a.c) * k, h: ah + turn * k });
}

export const ease = (t: number) => t * t * (3 - 2 * t);
export const scale = (c: Rgb, k: number): Rgb => {
  const s = clamp01(k);
  return { r: c.r * s, g: c.g * s, b: c.b * s };
};

/** A position on an endless loop of colours; 1 is one colour further. */
export function along(colours: readonly Rgb[], pos: number): Rgb {
  const n = colours.length, i = Math.floor(pos);
  return mix(colours[((i % n) + n) % n], colours[(((i + 1) % n) + n) % n], ease(pos - i));
}

/** Screens brighten along a curve but LEDs do not, so without this, colours look washed out. */
export const toLed = (c: Rgb): Rgb => {
  const f = (v: number) => (v <= 0 ? 0 : Math.max(1, Math.round(255 * clamp01(v / 255) ** 2.2)));
  return { r: f(c.r), g: f(c.g), b: f(c.b) };
};
export const fromLed = (v: number) => 255 * (v / 255) ** (1 / 2.2);
