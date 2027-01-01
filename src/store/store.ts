import { DEFAULT_VERSIONS, type Chosen } from '../protocol/versions';
import type { Rgb } from '../protocol/frames';

export type Look =
  | { kind: 'solid'; rgb: Rgb }
  | { kind: 'pattern' | 'classic' | 'scene'; id: number }
  | { kind: 'mic'; mode: number }
  | { kind: 'effect' | 'custom'; id: string }
  | { kind: 'playlist' }
  | { kind: 'sunrise'; at: number; minutes: number }
  | { kind: 'sleep'; at: number; minutes: number; from: string };

export interface CustomEffect {
  id: string;
  name: string;
  colours: string[];
  style: 'fade' | 'jump' | 'breathe' | 'sparkle';
  hold: number;
  fade: number;
}
export interface SavedTimer { enabled: boolean; hour: number; minute: number; days: number[] }
export const MUSIC_STYLES = ['chill', 'drift', 'pulse', 'spectrum', 'beat', 'live'] as const;
export type MusicStyle = (typeof MUSIC_STYLES)[number];

export interface Saved {
  versions: Chosen;
  name: string;
  /** The browser's own id for the light used last. */
  device: string;
  fullScreen: boolean;
  /** Best guess at what the light shows. It cannot tell us, and the remote can change it. */
  look: Look | null;
  /** What to go back to when music mode stops. */
  back: Look | null;
  /** The last plain colour chosen, as on screen. */
  colour: string;
  brightness: number;
  speed: number;
  bpm: number;
  sensitivity: number;
  micMode: number;
  colourFavourites: string[];
  favourites: string[];
  recents: string[];
  custom: CustomEffect[];
  playlist: { every: number; shuffle: boolean };
  music: { source: string; style: MusicStyle; palette: string; intensity: number; smoothness: number; delay: number };
  timers: { on: SavedTimer; off: SavedTimer };
  onConnect: 'last' | 'nothing';
  keepAwake: boolean;
  /** Correct colours so the light looks like the screen. */
  matchScreen: boolean;
  flashOk: boolean;
}

export const defaults = (): Saved => ({
  versions: { ...DEFAULT_VERSIONS },
  name: '', device: '', fullScreen: true, look: null, back: null, colour: '#ffb46e',
  brightness: 100, speed: 50, bpm: 70, sensitivity: 50, micMode: 0x82,
  colourFavourites: [], favourites: [], recents: [], custom: [],
  playlist: { every: 30, shuffle: false },
  music: { source: 'strip', style: 'chill', palette: 'Aurora', intensity: 60, smoothness: 60, delay: 0 },
  timers: {
    on: { enabled: false, hour: 18, minute: 30, days: [0, 1, 2, 3, 4, 5, 6] },
    off: { enabled: false, hour: 23, minute: 30, days: [0, 1, 2, 3, 4, 5, 6] },
  },
  onConnect: 'last', keepAwake: true, matchScreen: true, flashOk: false,
});

const KEY = 'melk-light.v1';
type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (lo: number, hi: number) => (v: unknown) => typeof v === 'number' && v >= lo && v <= hi;
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const oneOf = (...xs: unknown[]) => (v: unknown) => xs.includes(v);
const listOf = (ok: (v: unknown) => boolean, v: unknown, max = 500): unknown[] =>
  (Array.isArray(v) ? v.filter(ok).slice(0, max) : []);

function isLook(v: unknown): v is Look {
  if (!isObject(v)) return false;
  switch (v.kind) {
    case 'solid': return isObject(v.rgb) && [v.rgb.r, v.rgb.g, v.rgb.b].every(num(0, 255));
    case 'pattern': case 'classic': case 'scene': return num(0, 255)(v.id);
    case 'mic': return num(0x80, 0x87)(v.mode);
    case 'effect': case 'custom': return typeof v.id === 'string';
    case 'playlist': return true;
    case 'sunrise': return num(0, 1e14)(v.at) && num(1, 600)(v.minutes);
    case 'sleep': return num(0, 1e14)(v.at) && num(1, 600)(v.minutes) && isHex(v.from);
    default: return false;
  }
}
const isCustom = (v: unknown): boolean =>
  isObject(v) && typeof v.id === 'string' && typeof v.name === 'string' && Array.isArray(v.colours) &&
  v.colours.length >= 2 && v.colours.length <= 8 && v.colours.every(isHex) &&
  oneOf('fade', 'jump', 'breathe', 'sparkle')(v.style) && num(0, 60)(v.hold) && num(0, 60)(v.fade);

const RANGES: Record<string, (v: unknown) => boolean> = {
  look: (v) => v === null || isLook(v), back: (v) => v === null || isLook(v), colour: isHex,
  name: (v) => typeof v === 'string' && v.length <= 40,
  brightness: num(0, 100), speed: num(0, 100), sensitivity: num(0, 100), bpm: num(40, 180), micMode: num(0x80, 0x87),
  onConnect: oneOf('last', 'nothing'),
  every: num(5, 600), style: oneOf(...MUSIC_STYLES), source: oneOf('strip', 'phone', 'tab'),
  intensity: num(0, 100), smoothness: num(0, 100), delay: num(0, 300), hour: num(0, 23), minute: num(0, 59),
  powerOn: oneOf('A', 'B'), powerOff: oneOf('A', 'B'), pattern: oneOf('A', 'B'), classic: oneOf('A', 'B'),
  'versions.brightness': oneOf('A', 'B'), 'versions.speed': oneOf('A', 'B'),
  'timers.on': isObject, 'timers.off': isObject,
};

/** Copies over only what is valid, so damaged or hand-edited data cannot break the app. */
function merge(into: Obj, from: Obj, path = ''): void {
  for (const k of Object.keys(into)) {
    const v = from[k], old = into[k];
    if (v === undefined) continue;
    if (k === 'favourites' || k === 'recents') into[k] = listOf((x) => typeof x === 'string', v);
    else if (k === 'colourFavourites') into[k] = listOf(isHex, v, 60);
    else if (k === 'custom') into[k] = listOf(isCustom, v, 100);
    else if (k === 'days') into[k] = listOf(num(0, 6), v, 7);
    else if (k !== 'look' && k !== 'back' && isObject(old)) { if (isObject(v)) merge(old, v, `${k}.`); }
    else {
      const ok = RANGES[path + k] ?? RANGES[k] ?? ((x: unknown) => typeof x === typeof old);
      if (ok(v)) into[k] = v;
    }
  }
}

/** Saves to this browser. If storage is blocked, everything still works until the page closes. */
export class Store {
  data: Saved = defaults();
  persistent = true;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private storage: () => Storage = () => localStorage) {
    try {
      const raw: unknown = JSON.parse(this.storage().getItem(KEY) ?? 'null');
      if (isObject(raw)) merge(this.data as unknown as Obj, raw);
    } catch { /* unreadable: keep the defaults */ }
    this.flush();
  }

  /** Waits a moment, so dragging does not write to storage on every movement. */
  save(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 300);
  }
  flush(): void {
    clearTimeout(this.timer);
    try {
      this.storage().setItem(KEY, JSON.stringify(this.data));
      this.persistent = true;
    } catch {
      this.persistent = false;
    }
  }

  backup(): string { return JSON.stringify({ app: 'poplight', ...this.data }, null, 1); }

  /** Returns false if the text is not one of our backups. */
  restore(text: string): boolean {
    try {
      const raw: unknown = JSON.parse(text);
      if (!isObject(raw) || raw.app !== 'poplight') return false;
      const fresh = defaults();
      merge(fresh as unknown as Obj, raw);
      // Keep the same object: running parts of the app hold on to it.
      Object.assign(this.data, fresh);
      this.flush();
      return true;
    } catch { return false; }
  }
}
