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

// Confirmed on the owner's MELK-OA10 F0. Classic effects were not in that test; B is the form
// lotus-lamp-rs confirmed on the same model.
export const DEFAULT_VERSIONS: Chosen = {
  powerOn: 'A', powerOff: 'A', brightness: 'B', speed: 'B', pattern: 'A', classic: 'B',
};
