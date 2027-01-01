/** Pure functions that build the bytes for each command. Nothing here talks to Bluetooth. */

export type Frame = Uint8Array;
export interface Rgb { r: number; g: number; b: number }

export const NAME_PREFIX = 'MELK';
export const SERVICE_UUID = '0000fff0-0000-1000-8000-00805f9b34fb';
export const WRITE_UUID = '0000fff3-0000-1000-8000-00805f9b34fb';

const START = 0x7e;
const END = 0xef;

const clamp = (n: number, min: number, max: number): number =>
  Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : min;
const byte = (n: number) => clamp(n, 0, 255);
const percent = (n: number) => clamp(n, 0, 100);
const loHi = (n: number): [number, number] => [n & 0xff, n >> 8];

type Params = [number, number, number, number, number];
const frame = (len: number, cmd: number, p: Params): Frame =>
  Uint8Array.from([START, len, cmd, ...p, END]);

// --- Start-up and power ---

export const powerOn = (): Frame => frame(0x07, 0x04, [0xff, 0x01, 0x01, 0x02, 0x01]);
export const powerOnAlt = (): Frame => frame(0x04, 0x04, [0xf0, 0x00, 0x01, 0xff, 0x00]);
export const powerOff = (): Frame => frame(0x07, 0x04, [0x00, 0x01, 0x00, 0x02, 0x01]);
export const powerOffAlt = (): Frame => frame(0x00, 0x04, [0x00, 0x00, 0x00, 0xff, 0x00]);

/** Sent after every connection. The second message also turns the light on. */
export const startup = (): Frame[] => [Uint8Array.from([START, 0x07, 0x83]), powerOnAlt()];

// --- Colour, brightness, speed ---

export const solid = ({ r, g, b }: Rgb): Frame =>
  frame(0x07, 0x05, [0x03, byte(r), byte(g), byte(b), 0x10]);

export const brightness = (pct: number): Frame =>
  frame(0x07, 0x01, [percent(pct), 0xff, 0xff, 0xff, 0x00]);
/** The form bombpersons/lotus-lamp-rs confirmed on a MELK-OA10. */
export const brightnessAlt = (pct: number): Frame => frame(0x00, 0x01, [percent(pct), 0, 0, 0, 0]);

export const speed = (pct: number): Frame =>
  frame(0x04, 0x02, [percent(pct), 0xff, 0xff, 0xff, 0x00]);
/** The form bombpersons/lotus-lamp-rs confirmed on a MELK-OA10. */
export const speedAlt = (pct: number): Frame => frame(0x00, 0x02, [percent(pct), 0, 0, 0, 0]);

// --- Command 03 means three different things depending on P1, so it gets three functions. ---

export const pattern = (id: number): Frame =>
  frame(0x07, 0x03, [clamp(id, 0, 212), 0x06, 0xff, 0xff, 0x00]);
export const patternAlt = (id: number): Frame =>
  frame(0x07, 0x03, [clamp(id, 0, 212), 0xff, 0xff, 0xff, 0x00]);

export const classicEffect = (id: number): Frame =>
  frame(0x07, 0x03, [clamp(id, 0x87, 0x9c), 0x03, 0xff, 0xff, 0x00]);
export const classicEffectAlt = (id: number): Frame =>
  frame(0x00, 0x03, [clamp(id, 0x87, 0x9c), 0x03, 0x00, 0x00, 0x00]);

export const micMode = (id: number): Frame =>
  frame(0x07, 0x03, [clamp(id, 0x80, 0x87), 0x04, 0xff, 0xff, 0x00]);

// --- Scenes and the strip's own microphone ---

export const scene = (id: number): Frame => frame(0x07, 0x31, [byte(id), 0xff, 0xff, 0xff, 0x00]);
export const mic = (on: boolean): Frame =>
  frame(0x07, 0x07, [on ? 0x01 : 0x00, 0xff, 0xff, 0xff, 0x00]);
export const micSensitivity = (pct: number): Frame =>
  frame(0x07, 0x06, [percent(pct), 0xff, 0xff, 0xff, 0x00]);

// --- Timers ---

export const offAfter = (seconds: number): Frame =>
  frame(0x07, 0x76, [...loHi(clamp(seconds, 0, 0xffff)), 0xff, 0xff, 0x00]);

/** The controller counts Monday = 1 to Sunday = 7. JavaScript counts Sunday = 0. */
export const setClock = (d: Date): Frame =>
  frame(0x06, 0x83, [d.getHours(), d.getMinutes(), d.getSeconds(), d.getDay() || 7, 0x00]);

/** `days` uses 0 = Monday to 6 = Sunday. */
export const weekdayBits = (enabled: boolean, days: readonly number[]): number =>
  days.reduce((bits, d) => (d >= 0 && d <= 6 ? bits | (1 << d) : bits), enabled ? 0x80 : 0);

export interface Timer {
  hour: number;
  minute: number;
  turns: 'on' | 'off';
  enabled: boolean;
  days: readonly number[];
}
export const timer = (t: Timer): Frame =>
  frame(0x07, 0x82, [
    clamp(t.hour, 0, 23),
    clamp(t.minute, 0, 59),
    0x00,
    t.turns === 'on' ? 0x00 : 0x01,
    weekdayBits(t.enabled, t.days),
  ]);

// --- Saved permanently in the controller. Always confirm with the user first. ---

export type ColourOrder = 'RGB' | 'RBG' | 'GRB' | 'GBR' | 'BRG' | 'BGR';
export const colourOrder = (order: ColourOrder): Frame => {
  const [a, b, c] = [...order].map((ch) => 'RGB'.indexOf(ch) + 1);
  return frame(0x07, 0x81, [a, b, c, 0xff, 0x00]);
};
export const ledCount = (count: number): Frame =>
  frame(0x07, 0x21, [...loHi(clamp(count, 10, 1000)), 0x00, 0xff, 0x00]);

export const toHex = (f: Frame): string =>
  [...f].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
