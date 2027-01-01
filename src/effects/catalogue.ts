import { CLASSIC, PATTERN_GROUPS, SCENES } from '../data/controller';
import type { Look, Saved } from '../store/store';
import { APP_EFFECTS } from './appEffects';

export type Motion = 'slide' | 'slideBack' | 'fade' | 'jump' | 'still';
export interface Item {
  key: string;
  name: string;
  group: string;
  where: 'light' | 'app';
  colours: string[];
  motion: Motion;
  /** May flash quickly. Needs the warning first. */
  flashes: boolean;
  look: Look;
}

const LETTER: Record<string, string> = {
  R: '#ff2a2a', G: '#22e04a', B: '#2a50ff', Y: '#ffd52a', C: '#22dcf0', P: '#b03cff', W: '#fff6ea',
};
const WORD: Record<string, string> = { Red: 'R', Green: 'G', Blue: 'B', Yellow: 'Y', Cyan: 'C', Purple: 'P', Magenta: 'P', White: 'W' };
const SEVEN = [...'RYGCBPW'].map((l) => LETTER[l]);
const DARK = '#1c1622';

/** A rough idea of a pattern's colours, worked out from its name. */
export function coloursOf(name: string): string[] {
  const inside = name.match(/^(.+?)(?:-Dot)? in (\w+)/);
  if (inside) {
    const base = LETTER[WORD[inside[2]]];
    return coloursOf(inside[1]).flatMap((c) => [base, base, c]);
  }
  const to = name.match(/^6-Color to (\w+)/);
  if (to) return [...SEVEN.slice(0, 6), LETTER[WORD[to[1]]], LETTER[WORD[to[1]]]];
  const letters = name.match(/^([RGBYCPW](?:-[RGBYCPW])+)\b/);
  const words = name.split(' ').filter((w) => WORD[w]).map((w) => LETTER[WORD[w]]);
  const found = letters ? letters[1].split('-').map((l) => LETTER[l])
    : /Rgb/.test(name) ? [LETTER.R, LETTER.G, LETTER.B]
    : words.length ? words : SEVEN;
  // Single colours and tails move as lit stretches with dark gaps.
  return found.length === 1 || /Tail|Marquee/.test(name) ? found.flatMap((c) => [c, DARK]) : found;
}

const motionOf = (name: string): Motion =>
  /Gradual|Crossfade/.test(name) ? 'fade'
    : /Jump|Strobe|Blink/.test(name) ? 'jump'
    : /Back|Close/.test(name) ? 'slideBack' : 'slide';

const FLASHY = /Strobe|Blink|Jump|Lightning|Disco|Party|Dazzle|Fireworks|Auto Play/;
const split = (s: string) => s.split(' ').map((c) => `#${c}`);

const PATTERNS: Item[] = Object.entries(PATTERN_GROUPS).flatMap(([group, entries]) => entries.map(([id, name]): Item => ({
  key: `p:${id}`, name, group, where: 'light', colours: coloursOf(name), motion: motionOf(name),
  flashes: FLASHY.test(name), look: { kind: 'pattern', id },
})));
const CLASSICS: Item[] = CLASSIC.map(([id, name]) => ({
  key: `c:${id}`, name, group: 'Classic', where: 'light', colours: coloursOf(name), motion: motionOf(name),
  flashes: FLASHY.test(name), look: { kind: 'classic', id },
}));
const SCENE_ITEMS: Item[] = SCENES.map(([id, name, colours]) => ({
  key: `s:${id}`, name, group: 'Scenes', where: 'light', colours: split(colours), motion: 'fade',
  flashes: FLASHY.test(name), look: { kind: 'scene', id },
}));
const APP: Item[] = APP_EFFECTS.map((e) => ({
  key: `e:${e.id}`, name: e.name, group: e.group, where: e.group === 'Useful' ? 'light' : 'app', colours: split(e.colours),
  motion: e.group === 'Useful' ? 'still' : e.group === 'Party' ? 'jump' : 'fade',
  flashes: false, look: { kind: 'effect', id: e.id },
}));

const FIXED = [...APP, ...SCENE_ITEMS, ...PATTERNS, ...CLASSICS];
const BY_KEY = new Map(FIXED.map((i) => [i.key, i]));

/** Gentle choices, shown first. */
const SOOTHING = [
  ...APP.filter((i) => i.group === 'Calm').map((i) => i.key),
  's:21', 's:16', 's:17', 's:15', 's:8', 's:2', 's:9', 's:4',
  'p:199', 'p:204', 'p:202', 'p:201', 'p:200', 'p:203', 'c:138', 'c:148', 'c:147', 'c:141', 'c:143',
];

export const FILTERS = [
  'Soothing', 'Works when closed', 'Favourites', 'Recent', 'My own', 'Party', 'Useful', 'Scenes', ...Object.keys(PATTERN_GROUPS), 'Classic',
] as const;
export type Filter = (typeof FILTERS)[number] | string;

const customItems = (saved: Saved): Item[] => saved.custom.map((c) => ({
  key: `u:${c.id}`, name: c.name, group: 'My own', where: 'app', colours: c.colours,
  motion: c.style === 'jump' ? 'jump' : 'fade', flashes: false, look: { kind: 'custom', id: c.id },
}));

export const itemFor = (key: string, saved: Saved): Item | undefined =>
  BY_KEY.get(key) ?? (key.startsWith('u:') ? customItems(saved).find((i) => i.key === key) : undefined);

export function browse(filter: Filter, search: string, saved: Saved): Item[] {
  const plain = (t: string) => t.toLowerCase().replace(/colour/g, 'color');
  const words = plain(search).split(/\s+/).filter(Boolean);
  if (words.length) {
    return [...customItems(saved), ...FIXED].filter((i) => {
      const text = plain(`${i.name} ${i.group}`);
      return words.every((w) => text.includes(w));
    });
  }
  const pick = (keys: string[]) => keys.map((k) => itemFor(k, saved)).filter((i) => i !== undefined);
  if (filter === 'Soothing') return pick(SOOTHING);
  if (filter === 'Works when closed') return pick(SOOTHING).filter((i) => i.where === 'light');
  if (filter === 'Favourites') return pick(saved.favourites);
  if (filter === 'Recent') return pick(saved.recents);
  if (filter === 'My own') return customItems(saved);
  return FIXED.filter((i) => i.group === filter);
}

export const PATTERN_COUNT = PATTERNS.length;

export function keyOf(look: Look | { kind: 'music' } | null): string | null {
  switch (look?.kind) {
    case 'pattern': return `p:${look.id}`;
    case 'classic': return `c:${look.id}`;
    case 'scene': return `s:${look.id}`;
    case 'effect': return `e:${look.id}`;
    case 'custom': return `u:${look.id}`;
    default: return null;
  }
}
