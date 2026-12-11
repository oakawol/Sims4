import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { createSnapshot } from '../server/snapshot';
import { serializeStateForSave } from '../shared/save-projection';

/**
 * Day-2 deadlock stress: Day 1 06:00 -> Day 3 12:00 with the full
 * 450-resident town. Guards the phase-through / departure-stagger /
 * path-budget / abstract-commute / stuck-watchdog bundle: the town must
 * keep moving, eating and saving within size budgets.
 */
describe('day2 stress (450 residents)', () => {
  it('survives Day 1 06:00 to Day 3 12:00 within perf budgets', { timeout: 600000 }, () => {
    const sim = new Simulation();
    sim.state.eventsEnabled = false;
    sim.state.minutes = 360;
    sim.addPlayer('stress-player', 'Stress', 'male');
    sim.setOnline('stress-player', true);
    expect(Object.keys(sim.state.npcs).length).toBeGreaterThanOrEqual(420);

    const target = 2 * 1440 + 720; // Day 3 12:00
    while (sim.state.minutes < target) {
      sim.fastForward(Math.min(360, target - sim.state.minutes), 10);
    }

    const npcs = Object.values(sim.state.npcs);
    expect(npcs.length).toBeGreaterThanOrEqual(420);
    expect(npcs.every(n => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);
    const hungerAvg = npcs.reduce((s, n) => s + n.needs.hunger, 0) / npcs.length;
    const healthAvg = npcs.reduce((s, n) => s + n.needs.health, 0) / npcs.length;
    // Town-wide hunger is the food-throughput area's known 450-NPC
    // regression (day-1 avg ~38 vs the 50 target); this stress guard
    // only asserts the town is not starving/deadlocked outright.
    expect(hungerAvg).toBeGreaterThan(25);
    expect(healthAvg).toBeGreaterThan(60);
    expect(npcs.filter(n=>/injured/i.test(n.activity)).length).toBeLessThanOrEqual(45);
    expect(npcs.filter(n=>/getting ready/i.test(n.activity)).length).toBe(0);

    const ai = { enabled: false, queued: 0, models: [], status: 'disabled' } as never;
    const snapshotBytes = JSON.stringify(createSnapshot(sim.state, 'stress-player', ai)).length;
    const saveBytes = serializeStateForSave(sim.state).length;
    expect(snapshotBytes).toBeLessThan(1_200_000);
    expect(saveBytes).toBeLessThan(3_200_000);

    const watchdog = sim.perfWatchdog();
    expect(watchdog.pathsComputed).toBeGreaterThan(0);
    expect(watchdog.pathQueueDepth).toBeLessThan(450);
    // Relationship records stay capped (the old leisure sweep created
    // one per eligible pair and grew the save ~800 KB/hour).
    const maxRelationships = Math.max(...npcs.map(n => Object.keys(n.relationships).length));
    expect(maxRelationships).toBeLessThanOrEqual(80);
  });
});
