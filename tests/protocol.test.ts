import { describe, expect, it } from 'vitest';
import * as f from '../src/protocol/frames';
import { parseHex, rawWarning, whyUnsafe } from '../src/protocol/safety';

const cases: [string, f.Frame, string][] = [
  ['power on', f.powerOn(), '7E 07 04 FF 01 01 02 01 EF'],
  ['power on, alternative', f.powerOnAlt(), '7E 04 04 F0 00 01 FF 00 EF'],
  ['power off', f.powerOff(), '7E 07 04 00 01 00 02 01 EF'],
  ['power off, alternative', f.powerOffAlt(), '7E 00 04 00 00 00 FF 00 EF'],
  ['solid colour', f.solid({ r: 1, g: 2, b: 255 }), '7E 07 05 03 01 02 FF 10 EF'],
  ['brightness', f.brightness(100), '7E 07 01 64 FF FF FF 00 EF'],
  ['speed', f.speed(60), '7E 04 02 3C FF FF FF 00 EF'],
  ['pattern', f.pattern(212), '7E 07 03 D4 06 FF FF 00 EF'],
  ['pattern, alternative', f.patternAlt(1), '7E 07 03 01 FF FF FF 00 EF'],
  ['classic effect', f.classicEffect(0x87), '7E 07 03 87 03 FF FF 00 EF'],
  ['classic effect, alternative', f.classicEffectAlt(0x9c), '7E 00 03 9C 03 00 00 00 EF'],
  ['microphone mode', f.micMode(0x82), '7E 07 03 82 04 FF FF 00 EF'],
  ['scene', f.scene(154), '7E 07 31 9A FF FF FF 00 EF'],
  ['microphone on', f.mic(true), '7E 07 07 01 FF FF FF 00 EF'],
  ['microphone off', f.mic(false), '7E 07 07 00 FF FF FF 00 EF'],
  ['sensitivity', f.micSensitivity(50), '7E 07 06 32 FF FF FF 00 EF'],
  ['off after 30 minutes', f.offAfter(1800), '7E 07 76 08 07 FF FF 00 EF'],
  ['clock, Friday', f.setClock(new Date(2027, 0, 1, 23, 5, 9)), '7E 06 83 17 05 09 05 00 EF'],
  ['clock, Sunday', f.setClock(new Date(2027, 0, 3, 0, 0, 0)), '7E 06 83 00 00 00 07 00 EF'],
  ['colour order', f.colourOrder('GRB'), '7E 07 81 02 01 03 FF 00 EF'],
  ['LED count', f.ledCount(300), '7E 07 21 2C 01 00 FF 00 EF'],
  ['timer', f.timer({ hour: 7, minute: 30, turns: 'off', enabled: true, days: [0, 6] }), '7E 07 82 07 1E 00 01 C1 EF'],
];

describe('commands', () => {
  it.each(cases)('%s', (_, frame, hex) => {
    expect(f.toHex(frame)).toBe(hex);
    expect(whyUnsafe(frame)).toBeNull();
  });

  it('builds the start-up sequence', () => {
    expect(f.startup().map(f.toHex)).toEqual(['7E 07 83', '7E 04 04 F0 00 01 FF 00 EF']);
    f.startup().forEach((x) => expect(whyUnsafe(x)).toBeNull());
  });

  it('keeps values in range', () => {
    expect(f.brightness(250)[3]).toBe(100);
    expect(f.speed(-5)[3]).toBe(0);
    expect(f.brightness(NaN)[3]).toBe(0);
    expect(f.pattern(300)[3]).toBe(212);
    expect(f.toHex(f.ledCount(5000))).toBe('7E 07 21 E8 03 00 FF 00 EF');
  });
});

describe('weekday bits', () => {
  it('uses bit 0 for Monday, bit 6 for Sunday and bit 7 for enabled', () => {
    for (let d = 0; d < 7; d++) expect(f.weekdayBits(false, [d])).toBe(1 << d);
    expect(f.weekdayBits(true, [])).toBe(0x80);
    expect(f.weekdayBits(true, [0, 1, 2, 3, 4])).toBe(0x9f);
    expect(f.weekdayBits(true, [0, 0, 7, -1])).toBe(0x81);
  });
});

describe('safety', () => {
  const check = (hex: string) => whyUnsafe(parseHex(hex)!);
  it('blocks factory reset and the protection code', () => {
    expect(check('7E 07 87 FF FF FF FF 00 EF')).toMatch(/factory reset/);
    expect(check('7E 00 24 00 00 00 00 00 EF')).toMatch(/protection/);
  });
  it('allows an effect whose ID is 87', () => {
    expect(check('7E 07 03 87 04 FF FF 00 EF')).toBeNull();
  });
  it('rejects anything that is not one whole command', () => {
    expect(check('7E 07 87')).not.toBeNull();
    expect(check('7E 07 05 03 FF 00 00 10 EF 7E 07 87 FF FF FF FF 00 EF')).not.toBeNull();
  });
  it('warns about saved settings', () => {
    expect(rawWarning(f.ledCount(60))).toMatch(/permanently/);
    expect(rawWarning(f.solid({ r: 0, g: 0, b: 0 }))).toBeNull();
  });
  it('reads hex typed in different ways', () => {
    expect(parseHex('0x7e,0xEF')).toEqual(Uint8Array.from([0x7e, 0xef]));
    for (const bad of ['', '7', 'zz', '7E 0G']) expect(parseHex(bad)).toBeNull();
  });
});
