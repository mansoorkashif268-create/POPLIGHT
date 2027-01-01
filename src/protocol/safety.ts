import type { Frame } from './frames';

const FORBIDDEN = new Map([
  [0x87, 'a factory reset'],
  [0x24, 'the protection code'],
]);

/** Why a frame must not be sent, or null if it is fine. Checked for every write, not only the Lab. */
export function whyUnsafe(f: Frame): string | null {
  if (f[0] !== 0x7e) return 'Commands must start with 7E.';
  const isStartup = f.length === 3 && f[1] === 0x07 && f[2] === 0x83;
  // Exact length, so a blocked command cannot be tacked on behind a harmless one.
  if (!isStartup && (f.length !== 9 || f[8] !== 0xef)) {
    return 'Commands must be 9 bytes long and end with EF.';
  }
  const what = FORBIDDEN.get(f[2]);
  return what ? `Blocked: this command is ${what}.` : null;
}

/** Things worth confirming before sending a hand-typed command. */
export function rawWarning(f: Frame): string | null {
  if (f[2] === 0x81 || f[2] === 0x21) {
    return 'This setting is saved permanently in the controller. Write down what Lotus Lamp X shows first. Send it anyway?';
  }
  if (f[1] === 0x00 && (f[2] === 0x05 || f[2] === 0x06)) {
    return 'This version can freeze some controllers. If that happens, unplug the light for 10 seconds. Send it anyway?';
  }
  return null;
}

export function parseHex(text: string): Frame | null {
  const clean = text.replace(/0x/gi, '').replace(/[\s,:-]/g, '');
  if (!clean || clean.length % 2 || /[^0-9a-f]/i.test(clean)) return null;
  return Uint8Array.from(clean.match(/../g)!, (h) => parseInt(h, 16));
}
