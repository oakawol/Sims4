import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { freshNeeds, STREET_PROPS } from '../shared/world';
import { findPath, isOpen } from '../shared/pathfinding';

// Screenshot bug: Aparna Nair (police, home Surya Residency) stood in the
// hedge west of Surya Residency on "Collecting patrol car" and never moved.
function fixture(officerStart: { zone: string; x: number; y: number }) {
  const sim = new Simulation();
  const player = sim.addPlayer('p1', 'Suspect', 'male');
  sim.state.minutes = 643; sim.state.eventsEnabled = false;
  Object.assign(player, { zone: 'town', x: 50, y: 58, rentDue: 1e9, needs: freshNeeds(), wanted: 5 });
  for (const n of Object.values(sim.state.npcs)) {
    n.lastMeal = 1e9;
    if (n.job === 'Police officer' && n.id !== 'aparna')
      Object.assign(n, { zone: 'police', x: 10, y: 10, jailUntil: 99999 });
  }
  const officer = sim.state.npcs.aparna;
  Object.assign(officer, {
    ...officerStart, needs: freshNeeds(),
    npcRoster: Array.from({ length: 7 }, () => [0, 1440]),
  });
  delete officer.vehicle;
  return { sim, player, officer };
}

describe('police foot pathing around Surya Residency hedge', () => {
  it('hedge strip west of a home is solid and routes go around it', () => {
    // Surya Residency plot x=115..125, y=33..41; hedge at x≈113.1..113.4.
    expect(isOpen('town', 113.25, 36.5, STREET_PROPS)).toBe(false);
    expect(isOpen('town', 112, 36.5, STREET_PROPS)).toBe(true); // road
    expect(isOpen('town', 114, 36.5, STREET_PROPS)).toBe(true); // side path
    const path = findPath('town', { x: 112, y: 36 }, { x: 114, y: 36 }, STREET_PROPS);
    expect(path.length).toBeGreaterThan(0);
    for (const p of path) expect(isOpen('town', p.x, p.y, STREET_PROPS)).toBe(true);
    // No waypoint inside the hedge strip; the route detours north/south.
    expect(path.some(p => p.x > 113 && p.x < 113.5 && p.y > 33 && p.y < 41)).toBe(false);
  });

  it('officer standing in the hedge egresses and collects a patrol car', () => {
    const { sim, officer } = fixture({ zone: 'town', x: 113.25, y: 36.5 });
    let stuckAt = { x: officer.x, y: officer.y }, stuckSince = sim.state.minutes, maxStuck = 0;
    for (let i = 0; i < 160 && !officer.vehicle; i++) {
      sim.tick(0.25);
      if (Math.hypot(officer.x - stuckAt.x, officer.y - stuckAt.y) > 0.6) {
        stuckAt = { x: officer.x, y: officer.y }; stuckSince = sim.state.minutes;
      } else maxStuck = Math.max(maxStuck, sim.state.minutes - stuckSince);
    }
    expect(officer.vehicle).toBeTruthy();
    expect(maxStuck).toBeLessThan(6);
  });

  it('officer indoors at Surya Residency exits home and collects a patrol car', () => {
    const { sim, officer } = fixture({ zone: 'home_station', x: 10, y: 14 });
    for (let i = 0; i < 240 && !officer.vehicle; i++) sim.tick(0.25);
    expect(officer.zone).toBe('town');
    expect(officer.vehicle).toBeTruthy();
  });
});
