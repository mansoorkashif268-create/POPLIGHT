import { describe, expect, it } from 'vitest';
import { Analyser, Normaliser } from '../src/audio/analysis';
import { LIVE_DEFAULT, StylePlayer } from '../src/audio/styles';
import { defaults, MUSIC_STYLES } from '../src/store/store';

const RATE = 44100, SIZE = 2048;
const COS = Float64Array.from({ length: SIZE }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE));
const SIN = Float64Array.from({ length: SIZE }, (_, i) => Math.sin((2 * Math.PI * i) / SIZE));

/** Plays generated audio through the analyser at 60 frames a second. Only low bins are needed. */
function play(seconds: number, sound: (t: number) => number) {
  const a = new Analyser();
  const beats: number[] = [];
  const frames = [];
  const buf = new Float64Array(SIZE);
  for (let n = 0; n < seconds * 60; n++) {
    const t = n / 60;
    let sq = 0;
    for (let i = 0; i < SIZE; i++) {
      const x = sound(Math.max(0, t - (SIZE - i) / RATE));
      sq += x * x;
      buf[i] = x * (0.5 - 0.5 * COS[i]);
    }
    const mags = new Float32Array(SIZE / 2);
    for (let k = 1; k <= 24; k++) {
      let re = 0, im = 0;
      for (let i = 0; i < SIZE; i++) { re += buf[i] * COS[(i * k) % SIZE]; im += buf[i] * SIN[(i * k) % SIZE]; }
      mags[k] = Math.hypot(re, im) / SIZE;
    }
    const f = a.next(mags, RATE / SIZE, Math.sqrt(sq / SIZE), t, 0.3);
    if (f.beats > beats.length) beats.push(t);
    frames.push(f);
  }
  return { beats, frames };
}
const kick = (bpm: number, volume: number) => (t: number) => {
  const into = t % (60 / bpm);
  return volume * (Math.sin(2 * Math.PI * 60 * into) * Math.exp(-into * 14) + 0.12 * Math.sin(2 * Math.PI * 440 * t));
};

describe('beat detector', () => {
  it.each([[120, 0.8], [120, 0.02], [75, 0.5]])('finds the beats at %i BPM and volume %f', (bpm, volume) => {
    const { beats } = play(8, kick(bpm, volume));
    const expected = (8 * bpm) / 60;
    expect(beats.length).toBeGreaterThanOrEqual(expected - 2);
    expect(beats.length).toBeLessThanOrEqual(expected + 1);
    for (const b of beats) {
      const off = b % (60 / bpm);
      expect(Math.min(off, 60 / bpm - off)).toBeLessThan(0.08);
    }
  });
  it('never fires twice within 250 ms', () => {
    const { beats } = play(6, kick(400, 0.8));
    for (let i = 1; i < beats.length; i++) expect(beats[i] - beats[i - 1]).toBeGreaterThanOrEqual(0.249);
  });
  it('finds none in a steady tone', () => {
    expect(play(5, (t) => 0.5 * Math.sin(2 * Math.PI * 80 * t)).beats.length).toBeLessThanOrEqual(1);
  });
  it('notices silence and settles to nothing', () => {
    const last = play(5, (t) => (t < 1 ? kick(120, 0.5)(t) : 0)).frames[299];
    expect(last.silent).toBe(true);
    expect(last.bass).toBeLessThan(0.01);
  });
});

it('levels out loud and quiet songs', () => {
  const peak = (volume: number) => {
    const n = new Normaliser();
    return Math.max(...Array.from({ length: 600 }, (_, i) => n.next(volume * (1 + Math.sin(i / 10)), 1 / 60)).slice(300));
  };
  expect(peak(1)).toBeCloseTo(peak(0.01), 2);
});

describe('music styles', () => {
  const features = (i: number) => ({ bass: i % 3 / 2, mids: 0.5, highs: 0.2, level: i % 80 < 40 ? 0 : 1, beats: i, silent: false });
  const run = (style: (typeof MUSIC_STYLES)[number], ticks: number) => {
    const saved = defaults();
    saved.music.style = style;
    const p = new StylePlayer(saved);
    const colours: number[] = [], patterns: [number, number][] = [];
    for (let i = 0; i < ticks; i++) {
      p.step(features(i), 0.1, {
        colour: (c) => { expect([c.r, c.g, c.b].every(Number.isFinite)).toBe(true); colours.push(c.r + c.g + c.b); },
        pattern: (id) => patterns.push([i / 10, id]), speed: (s) => { expect(s).toBeGreaterThanOrEqual(0); expect(s).toBeLessThanOrEqual(110); }, off: () => {},
      });
    }
    return { colours, patterns };
  };
  it.each(MUSIC_STYLES.filter((s) => s !== 'live'))('%s always gives a valid colour', (s) => {
    expect(run(s, 300).colours.length).toBe(300);
  });
  it('chill has no sudden jumps', () => {
    const c = run('chill', 400).colours;
    for (let i = 1; i < c.length; i++) expect(Math.abs(c[i] - c[i - 1])).toBeLessThan(40);
  });
  it('live patterns start at once and wait at least 8 seconds between switches', () => {
    const { patterns } = run('live', 900);
    expect(patterns[0]).toEqual([0, LIVE_DEFAULT[0]]);
    expect(patterns.length).toBeGreaterThan(3);
    for (let i = 1; i < patterns.length; i++) expect(patterns[i][0] - patterns[i - 1][0]).toBeGreaterThanOrEqual(7.99);
  });
});
