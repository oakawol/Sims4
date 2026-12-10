import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { gunshotVolume, recordBurst } from '../shared/gunfire';
import { freshNeeds } from '../shared/world';

describe('gunfire audio/visual events', () => {
  it('records a burst with staggered thud-thud delays and honest misses', () => {
    const sim = new Simulation();
    const shooter = Object.values(sim.state.npcs)[0];
    const target = Object.values(sim.state.npcs)[1];
    Object.assign(shooter, { zone: 'town', x: 50, y: 50 });
    Object.assign(target, { zone: 'town', x: 56, y: 50 });
    const shots = recordBurst(sim.state, shooter, target, { shots: 3, hits: 2, damagePerHit: 3, side: 'gang' });
    expect(shots).toHaveLength(3);
    expect(shots.map(s => s.delayMs)).toEqual([0, 135, 270]);
    expect(shots.filter(s => s.hit)).toHaveLength(2);
    expect(shots[2].damage).toBe(0);
    expect(sim.state.gunfire!.shots).toHaveLength(3);
  });

  it('gunshot volume is punchy near, dull far, silent beyond range, muffled indoors', () => {
    expect(gunshotVolume(2)).toBeGreaterThan(0.85);
    expect(gunshotVolume(30)).toBeGreaterThan(0.1);
    expect(gunshotVolume(30)).toBeLessThan(gunshotVolume(5));
    expect(gunshotVolume(80)).toBe(0);
    expect(gunshotVolume(5, true)).toBeLessThan(gunshotVolume(5) * 0.6);
  });

  it('police visibly shoot back in a gang clash, with warning and bursts', () => {
    const sim = new Simulation();
    sim.state.minutes = 1220; sim.state.eventsEnabled = false; sim.state.animals = [];
    sim.state.gangs!.nextClashAt = 1e9;
    const malwa = Object.values(sim.state.npcs).find(a => a.gangResident?.gang === 'malwa')!;
    const sarafa = Object.values(sim.state.npcs).find(a => a.gangResident?.gang === 'sarafa')!;
    const officer = Object.values(sim.state.npcs).find(a => a.job === 'Police officer')!;
    for (const a of [malwa, sarafa]) {
      Object.assign(a, { zone: 'town', needs: freshNeeds(), npcRoster: Array.from({ length: 7 }, () => [1200, 1800]) });
      a.inventory.pistol = 1; a.inventory.ammo = 30;
    }
    Object.assign(malwa, { x: 77, y: 43.8 });
    Object.assign(sarafa, { x: 82, y: 43.8 });
    Object.assign(officer, { zone: 'town', x: 79, y: 49, needs: freshNeeds() });
    sim.state.gangs!.clashes = [{
      id: 'clash-test', night: 0, point: { x: 79.5, y: 43.8 },
      actorIds: [malwa.id, sarafa.id], startedAt: 1210, expiresAt: 1400,
      status: 'fighting', participants: {}, lastStrikeAt: 0,
    }];
    (sim as any).gangCombat.tick(0.25);
    const shots = sim.state.gunfire!.shots;
    const gangShots = shots.filter(s => s.side === 'gang');
    const policeShots = shots.filter(s => s.side === 'police');
    expect(gangShots.length).toBeGreaterThanOrEqual(3);
    expect(policeShots.length).toBeGreaterThanOrEqual(3);
    expect(policeShots.every(s => s.shooterId === officer.id)).toBe(true);
    expect(officer.activity).toContain('firing back');
    expect(officer.speech?.text).toContain('Police!');
    // Police answer after the gang volley, not on the same instant.
    expect(Math.min(...policeShots.map(s => s.delayMs))).toBeGreaterThan(0);
  });
});
