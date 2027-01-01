import type { Rgb } from '../protocol/frames';
import { DEFAULT_VERSIONS, type Chosen, type Versioned } from '../protocol/versions';

export type Look =
  | { kind: 'solid'; rgb: Rgb }
  | { kind: 'pattern'; id: number }
  | { kind: 'classic'; id: number }
  | { kind: 'mic'; mode: number };

export interface Answer { ok: boolean; version?: string; saw?: string }

export interface Saved {
  versions: Chosen;
  /** Best guess at what the light shows. It cannot tell us, and the remote can change it. */
  look: Look | null;
  brightness: number;
  speed: number;
  sensitivity: number;
  answers: Record<string, Answer>;
}

const KEY = 'melk-light.v1';
const defaults = (): Saved => ({
  versions: { ...DEFAULT_VERSIONS }, look: null, brightness: 100, speed: 50, sensitivity: 60, answers: {},
});

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isPercent = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 100;

function readLook(v: unknown): Look | null {
  if (!isObject(v)) return null;
  const isNum = (x: unknown) => typeof x === 'number';
  if (v.kind === 'solid' && isObject(v.rgb) && [v.rgb.r, v.rgb.g, v.rgb.b].every(isNum)) return v as Look;
  if ((v.kind === 'pattern' || v.kind === 'classic') && isNum(v.id)) return v as Look;
  if (v.kind === 'mic' && isNum(v.mode)) return v as Look;
  return null;
}

/** Saves to this browser. If storage is blocked, everything still works until the page closes. */
export class Store {
  readonly data: Saved = defaults();
  persistent = true;

  constructor(private storage: () => Storage = () => localStorage) {
    try {
      const raw: unknown = JSON.parse(this.storage().getItem(KEY) ?? 'null');
      if (isObject(raw)) this.load(raw);
    } catch { /* unreadable: keep the defaults */ }
    this.save();
  }

  save(): void {
    try {
      this.storage().setItem(KEY, JSON.stringify(this.data));
      this.persistent = true;
    } catch {
      this.persistent = false;
    }
  }

  private load(raw: Record<string, unknown>): void {
    const d = this.data;
    d.look = readLook(raw.look);
    for (const k of ['brightness', 'speed', 'sensitivity'] as const) {
      const v = raw[k];
      if (isPercent(v)) d[k] = v;
    }
    if (isObject(raw.versions)) {
      for (const k of Object.keys(d.versions) as Versioned[]) {
        const v = raw.versions[k];
        if (v === 'A' || v === 'B') d.versions[k] = v;
      }
    }
    if (isObject(raw.answers)) {
      for (const [k, v] of Object.entries(raw.answers)) {
        if (isObject(v) && typeof v.ok === 'boolean') d.answers[k] = v as unknown as Answer;
      }
    }
  }
}
