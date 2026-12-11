import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  abstractTravelMinutes, departureStaggerMinutes, destackSpawnPositions,
  lightBrainBucket, lightBrainDue, pathBudgetForStep, watchdogStaleMinutes,
} from '../shared/town450';

describe('town450 activation: light brain, stagger, budget, watchdog', () => {
  it('light brain never aliases at coarse sim steps', () => {
    // Regression: the old gate compared hash(id)%5 to floor(minutes/2)%5.
    // At fastForward's 10-minute step the residue never changed, so 4/5
    // of distant residents never thought (235 stuck 'Getting ready at
    // home', 278 unmoved after 12 game-hours on a fresh save).
    const ids = Array.from({ length: 450 }, (_, i) => `town450_resident_${i + 1}`);
    for (const step of [0.25, 1, 2, 5, 10, 15, 30, 60]) {
      for (const id of ids) {
        let last: number | undefined;
        let thinks = 0;
        for (let minutes = 480; minutes < 480 + 720; minutes += step) {
          if (lightBrainDue(id, minutes, last)) {
            thinks++;
            last = lightBrainBucket(id, minutes);
          }
        }
        // Everyone activates, roughly once per 10 game minutes
        // (coarse steps cap the cadence at one think per step).
        expect(thinks, `${id} step ${step}`).toBeGreaterThanOrEqual(
          Math.min(60, Math.floor(720 / step) - 1));
      }
    }
    // A never-thought resident is due immediately, whatever the clock.
    expect(lightBrainDue('anyone', 480, undefined)).toBe(true);
  });

  it('departure stagger is deterministic 0-25 and spread out', () => {
    const offsets = Array.from({ length: 450 }, (_, i) =>
      departureStaggerMinutes(`town450_resident_${i + 1}`));
    expect(Math.min(...offsets)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...offsets)).toBeLessThanOrEqual(25);
    expect(new Set(offsets).size).toBeGreaterThanOrEqual(20);
    expect(departureStaggerMinutes('x')).toBe(departureStaggerMinutes('x'));
  });

  it('path budget is 18 per live tick, scaled by step size', () => {
    expect(pathBudgetForStep(0.25)).toBe(18);
    expect(pathBudgetForStep(1)).toBe(72);
    expect(pathBudgetForStep(10)).toBe(450);
    expect(pathBudgetForStep(0)).toBe(18);
  });

  it('abstract commute keeps real walking time', () => {
    expect(abstractTravelMinutes(31)).toBeCloseTo(10);
    expect(abstractTravelMinutes(1)).toBe(2);
  });

  it('watchdog only targets spawn/waiting labels', () => {
    expect(watchdogStaleMinutes('Getting ready at home')).toBe(20);
    expect(watchdogStaleMinutes('Waiting for a clear route')).toBe(15);
    expect(watchdogStaleMinutes('Sleeping')).toBeUndefined();
    expect(watchdogStaleMinutes('Coding at laptop')).toBeUndefined();
  });

  it('fresh save spawns de-stacked: nobody shares an exact tile', () => {
    const s = new Simulation();
    const npcs = Object.values(s.state.npcs);
    expect(npcs).toHaveLength(450);
    const points = new Map<string, number>();
    for (const a of npcs) {
      const key = `${a.zone}:${a.x.toFixed(2)},${a.y.toFixed(2)}`;
      points.set(key, (points.get(key) || 0) + 1);
    }
    // Before the fix: 245/450 residents in exact stacks of 3-12.
    expect(Math.max(...points.values())).toBe(1);
    expect(destackSpawnPositions(s.state)).toBe(0);
  });

  it('de-stacking never teleports a sleeper; awake stack-mates spread', () => {
    const s = new Simulation();
    const [sleeper, awake] = Object.values(s.state.npcs)
      .filter(a => a.zone === a.home && a.zone !== 'town');
    awake.zone = sleeper.zone; awake.home = sleeper.home;
    awake.x = sleeper.x; awake.y = sleeper.y;
    sleeper.activity = 'Sleeping';
    awake.activity = 'Getting ready at home';
    const before = { x: sleeper.x, y: sleeper.y };
    expect(destackSpawnPositions(s.state)).toBeGreaterThanOrEqual(1);
    expect({ x: sleeper.x, y: sleeper.y }).toEqual(before);
    expect(Math.hypot(awake.x - sleeper.x, awake.y - sleeper.y)).toBeGreaterThanOrEqual(0.9);
  });
});
