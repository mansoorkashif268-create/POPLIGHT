import type { Look, Saved } from '../store/store';
import { rgb, toWheel } from './colour';

/** What the light should do by itself once the app can no longer steer it. */
export type Handover =
  | { kind: 'pattern'; id: number; speed: number }
  | { kind: 'mic' }
  | { kind: 'offAfter'; seconds: number };

const RED_YELLOW = 200, RED_PURPLE = 201, GREEN_CYAN = 202, GREEN_YELLOW = 203, BLUE_PURPLE = 204, ALL = 199;

const BY_EFFECT: Record<string, number> = {
  aurora: GREEN_CYAN, ocean: GREEN_CYAN, lava: RED_PURPLE, candle: RED_YELLOW, fireplace: RED_YELLOW, sunset: RED_YELLOW,
  rainbow: ALL, neon: ALL, jump: ALL, police: RED_PURPLE, lightning: BLUE_PURPLE,
};
const SLOW = 15;

/** The slow two-colour blend closest to a colour. */
export function nearestBlend(colour: string): number {
  const { hue, sat } = toWheel(rgb(colour));
  if (sat < 0.15) return ALL;
  if (hue < 65) return RED_YELLOW;
  if (hue < 110) return GREEN_YELLOW;
  if (hue < 205) return GREEN_CYAN;
  return hue < 300 ? BLUE_PURPLE : RED_PURPLE;
}

/** Null means the light already keeps doing the right thing. */
export function handoverFor(look: Look | { kind: 'music' } | null, saved: Saved): Handover | null {
  switch (look?.kind) {
    case 'music': return { kind: 'mic' };
    case 'effect': {
      if (look.id === 'focus' || look.id === 'movie') return null;
      return { kind: 'pattern', id: BY_EFFECT[look.id] ?? nearestBlend(saved.colour), speed: SLOW };
    }
    case 'custom': {
      const first = saved.custom.find((c) => c.id === look.id)?.colours[0];
      return first ? { kind: 'pattern', id: nearestBlend(first), speed: SLOW } : null;
    }
    case 'sleep': return { kind: 'offAfter', seconds: Math.max(1, Math.round((look.at - Date.now()) / 1000)) };
    default: return null;
  }
}
