import { describe, expect, it } from 'vitest';
import { engineAttenuation, engineProfile, engineState } from '../client/engine-audio';

describe('engine audio mapping', () => {
  it('gives every vehicle kind its own profile and sample', () => {
    expect(engineProfile('scooter').sample).toBe('scooterDrive');
    expect(engineProfile('motorcycle').idleHz).toBeLessThan(engineProfile('scooter').idleHz);
    expect(engineProfile('muscle').idleHz).toBeLessThan(engineProfile('sedan').idleHz);
    expect(engineProfile('supercar').redlineHz).toBeGreaterThan(engineProfile('sports').redlineHz);
    expect(engineProfile('ambulance').gain).toBeGreaterThan(engineProfile('hatchback').gain);
    expect(engineProfile('fireengine').idleHz).toBeLessThan(engineProfile('ambulance').idleHz);
    expect(engineProfile('suv').sample).toBe('carDrive');
    expect(engineProfile('police').redlineHz).toBeGreaterThan(engineProfile('taxi').redlineHz);
    expect(engineProfile('unknown-thing').sample).toBe('carDrive');
  });

  it('pitch, volume and brightness rise continuously with speed', () => {
    const profile = engineProfile('sedan');
    const idle = engineState(profile, 0, 0);
    const slow = engineState(profile, 3, 0);
    const fast = engineState(profile, 9, 0);
    expect(idle.rpm).toBe(0);
    expect(slow.rate).toBeGreaterThan(idle.rate);
    expect(fast.rate).toBeGreaterThan(slow.rate);
    expect(fast.volume).toBeGreaterThan(idle.volume);
    expect(fast.cutoff).toBeGreaterThan(slow.cutoff);
    expect(fast.synthHz).toBeGreaterThan(slow.synthHz);
    expect(fast.rpm).toBeLessThanOrEqual(1);
  });

  it('acceleration blips RPM ahead of road speed, lift-off drops it', () => {
    const profile = engineProfile('motorcycle');
    const cruising = engineState(profile, 4, 0);
    const accelerating = engineState(profile, 4, 4);
    const lifting = engineState(profile, 4, -4);
    expect(accelerating.rpm).toBeGreaterThan(cruising.rpm);
    expect(lifting.rpm).toBeLessThanOrEqual(cruising.rpm);
    expect(accelerating.rate).toBeGreaterThan(cruising.rate);
  });

  it('distance attenuation is smooth and silent at range', () => {
    expect(engineAttenuation(0)).toBe(1);
    expect(engineAttenuation(15)).toBeGreaterThan(0);
    expect(engineAttenuation(15)).toBeLessThan(engineAttenuation(5));
    expect(engineAttenuation(30)).toBe(0);
    expect(engineAttenuation(60)).toBe(0);
  });
});
