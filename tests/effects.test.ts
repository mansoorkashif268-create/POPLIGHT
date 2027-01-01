import { describe, expect, it } from 'vitest';
import { APP_EFFECTS, sunrise } from '../src/effects/appEffects';
import { browse, coloursOf, FILTERS, itemFor, PATTERN_COUNT } from '../src/effects/catalogue';
import { fromOklch, fromWheel, hex, mix, readHex, rgb, toLed, toOklch, toWheel } from '../src/effects/colour';
import { customFrame, pace } from '../src/effects/drivers';
import { defaults } from '../src/store/store';

describe('catalogue', () => {
  const saved = defaults();
  it('has all 213 patterns, 22 classic effects and 29 scenes', () => {
    const n = (kind: string) => new Set(FILTERS.flatMap((f) => browse(f, '', saved)).filter((i) => i.look.kind === kind).map((i) => i.key)).size;
    expect(PATTERN_COUNT).toBe(213);
    expect([n('pattern'), n('classic'), n('scene')]).toEqual([213, 22, 29]);
  });
  it('every pattern can be found by searching its name', () => {
    for (let id = 0; id < 213; id++) {
      const item = itemFor(`p:${id}`, saved)!;
      expect(browse('Soothing', item.name, saved)).toContain(item);
    }
  });
  it('accepts British spelling', () => expect(browse('', '7-colour wave', saved).length).toBe(2));
  it('the soothing list is complete and free of flashing', () => {
    const list = browse('Soothing', '', saved);
    expect(list.length).toBe(27);
    expect(list.some((i) => i.flashes)).toBe(false);
  });
  it('works out preview colours', () => {
    for (let id = 0; id < 213; id++) expect(itemFor(`p:${id}`, saved)!.colours.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
    expect(coloursOf('R-G Water')).toEqual(['#ff2a2a', '#22e04a']);
  });
});

describe('colour', () => {
  it('survives conversion both ways', () => {
    for (const c of ['#ff0000', '#12b8c8', '#ffffff', '#000000']) expect(hex(fromOklch(toOklch(rgb(c))))).toBe(c);
    const { hue, sat } = toWheel(rgb('#ff8040'));
    expect(hex(fromWheel(hue, sat))).toBe('#ff8040');
  });
  it('blends without going grey', () => {
    expect(toOklch(mix(rgb('#ff0000'), rgb('#0000ff'), 0.5)).c).toBeGreaterThan(0.2);
  });
  it('keeps full colours full for the light', () => {
    expect(toLed({ r: 255, g: 0, b: 128 })).toEqual({ r: 255, g: 0, b: 56 });
  });
  it('reads typed colours', () => {
    expect([readHex('#F80'), readHex('12b8c8'), readHex('nope')]).toEqual(['#ff8800', '#12b8c8', null]);
  });
});

describe('effects in the app', () => {
  const ctx = (real: number, bpm = 180) => ({ mine: rgb('#ffffff'), real, bpm });
  /** Counts bright-dark swings the way flashing guidelines do: pairs of large opposite changes. */
  const flashes = (at: (t: number) => { r: number; g: number; b: number }, seconds: number) => {
    let lo = Infinity, hi = -Infinity, dir = 0, swings = 0;
    for (let t = 0; t < seconds; t += 0.1) {
      const c = at(t), y = (0.3 * c.r + 0.59 * c.g + 0.11 * c.b) / 255;
      if (dir <= 0 && y > lo + 0.1) { swings++; dir = 1; hi = y; }
      else if (dir >= 0 && y < hi - 0.1) { swings++; dir = -1; lo = y; }
      hi = Math.max(hi, y); lo = Math.min(lo, y);
      if (dir > 0) lo = y < lo ? y : lo; 
      if (dir > 0) { hi = Math.max(hi, y); lo = Infinity; }
      if (dir < 0) { lo = Math.min(lo, y); hi = -Infinity; }
    }
    return swings / 2 / seconds;
  };
  it.each(APP_EFFECTS.map((e) => [e.name, e] as const))('%s stays valid and under 3 flashes a second at top speed', (_, e) => {
    const rate = flashes((t) => {
      const c = e.frame(t * pace(100), ctx(t));
      expect([c.r, c.g, c.b].every((v) => v >= 0 && v <= 255)).toBe(true);
      return c;
    }, 30);
    expect(rate).toBeLessThanOrEqual(3.05);
  });
  it('a custom jump cannot be faster than the limit', () => {
    const fx = { id: 'x', name: 'x', colours: ['#000000', '#ffffff'], style: 'jump' as const, hold: 0, fade: 0 };
    let changes = 0, last = -1;
    for (let t = 0; t < 10; t += 0.01) { const r = customFrame(fx, t).r; if (r !== last) changes++; last = r; }
    expect(changes).toBeLessThanOrEqual(30);
  });
  it('sunrise goes from dark to bright', () => {
    expect(hex(sunrise(-1))).toBe('#000000');
    const light = (p: number) => toOklch(sunrise(p)).l;
    for (let p = 0; p < 1; p += 0.05) expect(light(p + 0.05)).toBeGreaterThanOrEqual(light(p));
  });
});
