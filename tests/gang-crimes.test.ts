import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { damageVehicle } from '../shared/gang-crimes';
import { freshNeeds } from '../shared/world';

function fixture() {
  const sim = new Simulation(); sim.addPlayer('p1', 'Tester', 'male');
  sim.state.minutes = 1300; sim.state.eventsEnabled = false; sim.state.animals = [];
  const npcs = Object.values(sim.state.npcs);
  const attacker = npcs.find(a => a.gangResident?.gang === 'malwa')!;
  const rival = npcs.find(a => a.gangResident?.gang === 'sarafa')!;
  const civilian = npcs.find(a => !a.gangResident && a.job !== 'Police officer' && a.ageGroup !== 'kid' && a.ageGroup !== 'teen' && (a.age === undefined || a.age >= 18))!;
  for (const a of [attacker, rival, civilian]) Object.assign(a, { zone: 'town', x: 60, y: 50, needs: freshNeeds(), jailUntil: 0, hospitalUntil: 0, vehicle: undefined, gangMission: undefined });
  civilian.cash = 2000; civilian.inventory = { groceries: 2 };
  return { sim, attacker, rival, civilian, crimes: (sim as any).gangCrimes };
}
describe('autonomous gang crimes', () => {
  it('non-fatal critical assault: hospital rescue, saved news, attacker wanted', () => {
    const { sim, attacker, rival, crimes } = fixture();
    const before = Object.keys(sim.state.npcs).length;
    const incident = crimes.criticalAssault(attacker, rival, () => 0.99); // non-fatal roll
    expect(rival.needs.health).toBeGreaterThanOrEqual(8);
    expect(rival.activity).toBe('critical_injury');
    expect(incident).toMatchObject({ kind: 'injury', crimeKind: 'attempted_murder', hospitalTransport: true });
    expect(sim.state.emergencyCalls?.some(c => c.service === 'ambulance' && c.incidentId === incident.id)).toBe(true);
    expect(sim.state.emergencyCalls?.some(c => c.service === 'police' && c.incidentId === incident.id)).toBe(true);
    expect(attacker.wanted).toBeGreaterThanOrEqual(4);
    expect(sim.state.news.some(n => /Critical gang attack/.test(n.title))).toBe(true);
    sim.state.minutes += 46; crimes.tick(1);
    expect(sim.state.npcs[rival.id]).toBe(rival);
    expect(Object.keys(sim.state.npcs).length).toBe(before);
    expect(rival.zone).toBe('hospital');
    expect(rival.hospitalUntil).toBeGreaterThanOrEqual(sim.state.minutes + 239);
    expect(rival.needs.health).toBeGreaterThanOrEqual(35);
    expect(sim.state.news.some(n => /Doctors save/.test(n.title))).toBe(true);
  });
  it('robbery transfers cash/item, alerts police, attacker flees wanted', () => {
    const { sim, attacker, civilian, crimes } = fixture();
    const cash = attacker.cash;
    const incident = crimes.robbery(attacker, civilian);
    expect(civilian.cash).toBeLessThan(2000);
    expect(attacker.cash).toBeGreaterThan(cash);
    expect(incident.crimeKind).toBe('robbery');
    expect(attacker.wanted).toBeGreaterThanOrEqual(2);
    expect(sim.state.news.some(n => /robbery/i.test(n.title))).toBe(true);
  });
  it('tod-fod vandalism damages vehicle into dented/wrecked and alerts police', () => {
    const { sim, attacker, crimes } = fixture();
    const vehicle = sim.state.vehicles.find(v => v.kind !== 'ambulance')!;
    Object.assign(vehicle, { zone: 'town', x: 61, y: 50, health: 100, driver: undefined });
    const incident = crimes.vandalism(attacker, vehicle);
    expect(vehicle.health).toBeLessThan(65);
    expect(['dented', 'wrecked']).toContain(vehicle.damageState);
    expect(incident).toMatchObject({ crimeKind: 'vandalism', vehicleId: vehicle.id });
    expect(attacker.activity).toMatch(/Tod-fod/);
    expect(damageVehicle(vehicle, 60)).toBe('wrecked');
  });
  it('director schedules 35-60 min and old saves backfill state', () => {
    const { sim, crimes } = fixture();
    delete sim.state.gangCrimes;
    sim.state.eventsEnabled = true; sim.state.minutes = 1300;
    crimes.tick(1, () => 0.99);
    expect(sim.state.gangCrimes!.nextAt).toBeGreaterThanOrEqual(1335);
    expect(sim.state.gangCrimes!.nextAt).toBeLessThanOrEqual(1360);
  });

  it('minors are never targets: direct calls skip gracefully without crash or side effects', () => {
    const { sim, attacker, crimes } = fixture();
    const kid = Object.values(sim.state.npcs).find(a => a.ageGroup === 'kid')!;
    const teen = Object.values(sim.state.npcs).find(a => a.ageGroup === 'teen')!;
    for (const minor of [kid, teen]) {
      Object.assign(minor, { zone: 'town', x: 60, y: 50, needs: freshNeeds(), cash: 2000 });
      const incidents = sim.state.incidents.length;
      expect(() => crimes.criticalAssault(attacker, minor, () => 0)).not.toThrow();
      expect(crimes.criticalAssault(attacker, minor, () => 0)).toBeUndefined();
      expect(crimes.robbery(attacker, minor)).toBeUndefined();
      expect(crimes.robbery(attacker, minor, 'theft')).toBeUndefined();
      expect(minor.needs.health).toBe(100);
      expect(minor.cash).toBe(2000);
      expect(sim.state.incidents.length).toBe(incidents);
    }
  });
  it('director never picks a minor rival/civilian and tick does not crash', () => {
    const { sim, attacker, rival, crimes } = fixture();
    // Every rival gang member is a minor: attempted_murder must not throw
    // (regression: rivals pool lacked the minor filter, criticalAssault threw).
    for (const a of Object.values(sim.state.npcs)) {
      if (a.gangResident?.gang === 'sarafa') Object.assign(a, { ageGroup: 'teen', age: 17, zone: 'town', x: 60, y: 50, needs: freshNeeds(), jailUntil: 0, hospitalUntil: 0 });
    }
    expect(() => crimes.trigger('attempted_murder', () => 0)).not.toThrow();
    expect(rival.needs.health).toBe(100);
    expect(sim.state.incidents.some(i => i.actorId === rival.id)).toBe(false);
    sim.state.eventsEnabled = true; sim.state.minutes = 1300;
    if (sim.state.gangCrimes) sim.state.gangCrimes.nextAt = 0;
    expect(() => crimes.tick(1, () => 0)).not.toThrow();
    expect(attacker).toBeTruthy();
  });
});
