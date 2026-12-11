import { describe, expect, it } from 'vitest';
import { PathBudget, PerfWatchdog, SpatialGrid, departureStaggerMinutes, staggerSlot } from '../shared/perf-budget';
import { furnitureDelta, furniturePropDelta, expandFurniturePropDelta, backfillFurniture } from '../shared/furniture-delta';
import { Simulation } from '../shared/sim';
import { createSnapshot } from '../server/snapshot';
import { serializeStateForSave } from '../shared/save-projection';

describe('perf budget primitives', () => {
  it('spatial grid returns only neighbours within radius', () => {
    const grid = new SpatialGrid<{ id: string; x: number; y: number }>(4);
    grid.rebuild([
      { id: 'a', x: 10, y: 10 }, { id: 'b', x: 11, y: 10 },
      { id: 'c', x: 100, y: 100 }, { id: 'd', x: 13, y: 14 },
    ]);
    expect(grid.near({ x: 10, y: 10 }, 2).map(v => v.id).sort()).toEqual(['a', 'b']);
    expect(grid.near({ x: 10, y: 10 }, 5).map(v => v.id).sort()).toEqual(['a', 'b', 'd']);
  });

  it('path budget caps routine routes at 18/step and queues the rest staggered', () => {
    const budget = new PathBudget<string>(18);
    budget.beginStep();
    for (let i = 0; i < 18; i++) expect(budget.tryAcquire(false)).toBe(true);
    expect(budget.tryAcquire(false)).toBe(false);
    expect(budget.tryAcquire(true)).toBe(true); // urgent bypass
    expect(budget.enqueue({ key: 'a', urgent: false, queuedAt: 100, readyAt: 110, payload: 'a' })).toBe(true);
    expect(budget.enqueue({ key: 'a', urgent: false, queuedAt: 100, readyAt: 110, payload: 'a' })).toBe(false);
    budget.beginStep();
    expect(budget.drain(18, 105)).toHaveLength(0); // departure stagger not ready
    expect(budget.drain(18, 110)).toHaveLength(1);
    expect(budget.queueDepth).toBe(0);
  });

  it('stagger slots are deterministic and spread', () => {
    expect(staggerSlot('npc-1', 5)).toBe(staggerSlot('npc-1', 5));
    const slots = new Set(Array.from({ length: 450 }, (_, i) => departureStaggerMinutes(`npc-${i}`, 1, 26)));
    expect(slots.size).toBeGreaterThan(20);
    for (const slot of slots) expect(slot).toBeLessThanOrEqual(25);
  });

  it('watchdog reports rolling tick stats', () => {
    const watchdog = new PerfWatchdog(50);
    for (const ms of [10, 20, 30, 100]) watchdog.recordTick(ms);
    const snap = watchdog.snapshot();
    expect(snap.ticks).toBe(4);
    expect(snap.tickMsAvg).toBe(40);
    expect(snap.tickMsMax).toBe(100);
    expect(snap.overBudgetTicks).toBe(1);
  });
});

describe('snapshot/save projection', () => {
  it('furniture delta expands back to the authoritative furniture', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'P', 'male');
    const delta = furniturePropDelta(sim.state.furniture);
    expect(JSON.stringify(delta).length).toBeLessThan(JSON.stringify(sim.state.furniture).length / 2);
    expect(expandFurniturePropDelta(delta)).toEqual(sim.state.furniture);
    const zoneDelta = furnitureDelta(sim.state.furniture);
    const restored = structuredClone(sim.state);
    restored.furniture = zoneDelta;
    backfillFurniture(restored);
    expect(restored.furniture).toEqual(sim.state.furniture);
  });

  it('snapshot and save stay within budget on a fresh 450 town', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'P', 'male');
    for (let i = 0; i < 30; i++) sim.tick(.1);
    const ai = { enabled: false, queued: 0, models: [], status: 'disabled' } as never;
    const snapshot = JSON.stringify(createSnapshot(sim.state, 'p1', ai));
    expect(snapshot.length).toBeLessThan(1_100_000);
    const save = serializeStateForSave(sim.state);
    expect(save.length).toBeLessThan(2_200_000);
    // Deterministic DilSe profiles are rebuilt on load, not stored.
    const parsed = JSON.parse(save);
    expect(Object.keys(parsed.dating.profiles).length).toBeLessThan(10);
    const reloaded = new Simulation(parsed);
    expect(Object.keys(reloaded.state.dating!.profiles).length).toBeGreaterThanOrEqual(420);
    expect(reloaded.state.furniture).toEqual(sim.state.furniture);
  });
});
