/** Continuous engine sound mapping: speed + acceleration -> RPM, pitch,
 *  volume and brightness, per vehicle kind. Pure functions so the mapping
 *  is unit-testable without an AudioContext. */

export type EngineSample = 'scooterDrive' | 'carDrive' | 'carSport';

export interface EngineProfile {
  sample: EngineSample;
  /** Playback rate of the loop at idle. */
  idleRate: number;
  /** Extra playback rate at full speed/acceleration. */
  rateSpan: number;
  /** Synth fundamental (Hz) at idle and at redline. */
  idleHz: number;
  redlineHz: number;
  /** Relative loudness of this kind. */
  gain: number;
  /** Synth layer loudness relative to the sample. */
  synthGain: number;
  /** Tiles/sec treated as "full speed" for this kind. */
  topSpeed: number;
}

const PROFILES: Record<string, EngineProfile> = {
  scooter:    { sample: 'scooterDrive', idleRate: .82, rateSpan: .85, idleHz: 58, redlineHz: 195, gain: .8,  synthGain: .05,  topSpeed: 6 },
  motorcycle: { sample: 'scooterDrive', idleRate: .68, rateSpan: .95, idleHz: 46, redlineHz: 175, gain: 1,   synthGain: .07,  topSpeed: 9 },
  hatchback:  { sample: 'carDrive',     idleRate: .78, rateSpan: .62, idleHz: 38, redlineHz: 135, gain: .9,  synthGain: .045, topSpeed: 8 },
  sedan:      { sample: 'carDrive',     idleRate: .74, rateSpan: .6,  idleHz: 35, redlineHz: 128, gain: .95, synthGain: .05,  topSpeed: 9 },
  suv:        { sample: 'carDrive',     idleRate: .66, rateSpan: .55, idleHz: 30, redlineHz: 112, gain: 1.05, synthGain: .06, topSpeed: 9 },
  sports:     { sample: 'carSport',     idleRate: .8,  rateSpan: .9,  idleHz: 44, redlineHz: 205, gain: 1.1, synthGain: .07,  topSpeed: 12 },
  muscle:     { sample: 'carSport',     idleRate: .58, rateSpan: .8,  idleHz: 27, redlineHz: 118, gain: 1.25, synthGain: .1,  topSpeed: 12 },
  supercar:   { sample: 'carSport',     idleRate: .86, rateSpan: 1.05, idleHz: 48, redlineHz: 245, gain: 1.15, synthGain: .08, topSpeed: 14 },
  police:     { sample: 'carDrive',     idleRate: .76, rateSpan: .68, idleHz: 37, redlineHz: 145, gain: 1,   synthGain: .05,  topSpeed: 10 },
  taxi:       { sample: 'carDrive',     idleRate: .74, rateSpan: .6,  idleHz: 35, redlineHz: 128, gain: .95, synthGain: .05,  topSpeed: 9 },
  van:        { sample: 'carDrive',     idleRate: .64, rateSpan: .5,  idleHz: 29, redlineHz: 105, gain: 1.05, synthGain: .06, topSpeed: 8 },
  ambulance:  { sample: 'carDrive',     idleRate: .62, rateSpan: .52, idleHz: 28, redlineHz: 108, gain: 1.1, synthGain: .065, topSpeed: 10 },
  fireengine: { sample: 'carDrive',     idleRate: .55, rateSpan: .45, idleHz: 24, redlineHz: 88,  gain: 1.2, synthGain: .08,  topSpeed: 8 },
};

export function engineProfile(kind: string): EngineProfile {
  const key = kind.toLowerCase();
  if (PROFILES[key]) return PROFILES[key];
  if (/scooter|moped/.test(key)) return PROFILES.scooter;
  if (/bike|motorcycle/.test(key)) return PROFILES.motorcycle;
  if (/super/.test(key)) return PROFILES.supercar;
  if (/muscle|v8/.test(key)) return PROFILES.muscle;
  if (/sport|coupe/.test(key)) return PROFILES.sports;
  if (/suv/.test(key)) return PROFILES.suv;
  if (/fire/.test(key)) return PROFILES.fireengine;
  if (/ambulance/.test(key)) return PROFILES.ambulance;
  if (/police/.test(key)) return PROFILES.police;
  if (/van|truck/.test(key)) return PROFILES.van;
  if (/taxi|cab/.test(key)) return PROFILES.taxi;
  return PROFILES.sedan;
}

export interface EngineState {
  /** 0 at idle, 1 at redline. */
  rpm: number;
  rate: number;
  /** Sample gain before distance attenuation. */
  volume: number;
  /** Lowpass cutoff: muffled at idle, crisp under acceleration. */
  cutoff: number;
  synthHz: number;
  synthVolume: number;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** speed is tiles/sec, accel is tiles/sec^2 (signed). */
export function engineState(profile: EngineProfile, speed: number, accel: number): EngineState {
  const speedLoad = clamp01(Math.abs(speed) / profile.topSpeed);
  // Throttle blip: accelerating hard raises RPM ahead of road speed,
  // lifting off drops it back toward idle even while still rolling.
  const throttle = clamp01(.5 + accel / 6);
  const rpm = clamp01(speedLoad * .78 + Math.max(0, throttle - .5) * .44 * (1 - speedLoad * .5));
  const driving = Math.abs(speed) > .15;
  return {
    rpm,
    rate: profile.idleRate + profile.rateSpan * rpm,
    volume: profile.gain * (driving ? .34 + .66 * rpm : .3),
    cutoff: 850 + 5650 * rpm,
    synthHz: profile.idleHz + (profile.redlineHz - profile.idleHz) * rpm,
    synthVolume: profile.synthGain * (driving ? .45 + .55 * rpm : .4),
  };
}

/** Smooth distance falloff; audible out to `range` tiles. */
export function engineAttenuation(distanceTiles: number, range = 30): number {
  return (1 - clamp01(distanceTiles / range)) ** 1.6;
}
