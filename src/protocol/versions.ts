import * as f from './frames';

/** Commands whose exact bytes are disputed. The user picks the version that works on their light. */
export const VERSIONS = {
  powerOn: { A: f.powerOn, B: f.powerOnAlt },
  powerOff: { A: f.powerOff, B: f.powerOffAlt },
  brightness: { A: f.brightness, B: f.brightnessAlt },
  speed: { A: f.speed, B: f.speedAlt },
  pattern: { A: f.pattern, B: f.patternAlt },
  classic: { A: f.classicEffect, B: f.classicEffectAlt },
} as const;

export type Versioned = keyof typeof VERSIONS;
export type VersionId = 'A' | 'B';
export type Chosen = Record<Versioned, VersionId>;

// Classic effects default to B, the only framing someone has confirmed on a MELK-OA10.
export const DEFAULT_VERSIONS: Chosen = {
  powerOn: 'A', powerOff: 'A', brightness: 'A', speed: 'A', pattern: 'A', classic: 'B',
};
