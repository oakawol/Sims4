import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { freshNeeds } from '../shared/world';
import { desiredOfficers, searchOfficers } from '../shared/wanted';
import { closestOnRoad } from '../shared/pathfinding';
import { vehicleInServiceHomeBay } from '../shared/parking';

function fixture() {
  const sim = new Simulation();
  const player = sim.addPlayer('p1', 'Suspect', 'male');
  sim.state.minutes = 600; sim.state.eventsEnabled = false;
  Object.assign(player, { zone: 'town', x: 50, y: 58, rentDue: 1e9, needs: freshNeeds() });
  const officers = Object.values(sim.state.npcs).filter(n => n.job === 'Police officer');
  officers.forEach((n, i) => Object.assign(n, {
    zone: 'town', x: 20 + i * 0.5, y: 40, needs: freshNeeds(),
    npcRoster: Array.from({ length: 7 }, () => [0, 1440]),
  }));
  for (const n of Object.values(sim.state.npcs)) n.lastMeal = 1e9;
  return { sim, player, officers };
}

describe('last-known-location search scaling', () => {
  it('officer counts scale 2 / 4 / 6 / 20 / 20 by stars', () => {
    expect([1, 2, 3, 4, 5].map(searchOfficers)).toEqual([2, 4, 6, 20, 20]);
    expect([1, 2, 3, 4, 5].map(w => desiredOfficers(w))).toEqual([1, 1, 2, 4, 6]);
  });

  it.each([[1, 2], [2, 4], [3, 6], [4, 20], [5, 20]])(
    '%i-star unseen suspect gets %i searching officers in a grid sweep',
    (stars, count) => {
      const { sim, player, officers } = fixture();
      expect(officers.length).toBeGreaterThanOrEqual(20);
      player.wanted = stars;
      player.zone = player.home; // unseen: last-known search, not a chase
      player.wantedState = {
        radioAt: sim.state.minutes - 1, unseenMinutes: 0,
        lastKnown: { zone: 'town', x: 50, y: 58, at: sim.state.minutes },
      };
      sim.tick(0.25);
      const team = sim.state.policeTeams!.find(t => t.suspectId === player.id)!;
      expect(team).toBeTruthy();
      expect(team.officerIds.length).toBe(count);
      const searchers = team.officerIds.map(id => sim.state.npcs[id]);
      expect(searchers.some(o => /Searching last known location/.test(o.activity))).toBe(true);
      // Sectors spread around the last-known point, not one clump.
      const targets = new Set(searchers.map(o => `${Math.round(o.target?.x ?? o.x)},${Math.round(o.target?.y ?? o.y)}`));
      expect(targets.size).toBeGreaterThanOrEqual(Math.min(count, 3));
    },
  );
});

describe('pursuit stability', () => {
  it('officer chasing a slightly-moving suspect does not wobble, and arrests when he stops', () => {
    const { sim, player, officers } = fixture();
    const officer = officers[0];
    officers.slice(1).forEach(o => Object.assign(o, { zone: 'police', x: 10, y: 10 }));
    Object.assign(officer, { x: player.x + 7, y: player.y, facing: 'left' });
    player.wanted = 1;
    let flips = 0; let lastFacing = officer.facing;
    const startDistance = Math.hypot(officer.x - player.x, officer.y - player.y);
    for (let i = 0; i < 40; i++) {
      // Suspect shuffles side to side (the screenshot wobble trigger).
      player.x = 50 + Math.sin(i / 2) * 0.4;
      player.y = 58 + Math.cos(i / 3) * 0.3;
      sim.tick(0.1);
      if (officer.facing !== lastFacing) { flips++; lastFacing = officer.facing; }
    }
    expect(flips).toBeLessThanOrEqual(4);
    expect(Math.hypot(officer.x - player.x, officer.y - player.y)).toBeLessThan(startDistance);
    // Suspect stops: officer closes in, handcuffs, jail.
    for (let i = 0; i < 80 && (player.jailUntil || 0) <= sim.state.minutes; i++) sim.tick(0.25);
    expect(player.jailUntil).toBeGreaterThan(sim.state.minutes);
    expect(player.wanted).toBe(0);
  });
});

describe('service vehicle return', () => {
  it('chase ends: officer drives the police car back to its station bay, no dinner first', () => {
    const { sim, player, officers } = fixture();
    const officer = officers[0];
    const car = sim.state.vehicles.find(v => v.kind === 'police')!;
    const road = closestOnRoad({ x: 50, y: 58 });
    Object.assign(car, { x: road.x, y: road.y, zone: 'town', driver: officer.id, pursuit: true });
    Object.assign(officer, { x: road.x, y: road.y, zone: 'town', vehicle: car.id });
    officer.needs.hunger = 30; // dinner is tempting, vehicle comes first
    const incident = {
      id: 'crime-test', kind: 'crime' as const, x: road.x, y: road.y, zone: 'town',
      status: 'resolved', suspectId: player.id, identified: true,
      responderId: officer.id, crimeKind: 'theft', progress: 0, at: sim.state.minutes,
    };
    sim.state.incidents.push(incident as any);
    sim.state.policeTeams = [{
      suspectId: player.id, incidentId: incident.id,
      officerIds: [officer.id], vehicleIds: [car.id], desiredOfficers: 1,
    }];
    player.wanted = 0; // stars cleared, chase over
    sim.tick(0.25);
    expect(officer.activity).toMatch(/Returning police car to station/);
    expect(car.driver).toBe(officer.id);
    for (let i = 0; i < 240 && !vehicleInServiceHomeBay(car); i++) sim.tick(1);
    expect(vehicleInServiceHomeBay(car)).toBe(true);
    expect(car.driver).toBeUndefined();
  });

  it('ambulance crew also returns the vehicle to its hospital bay on release', () => {
    const { sim } = fixture();
    const medic = Object.values(sim.state.npcs).find(n => n.job === 'Paramedic')!;
    const ambulance = sim.state.vehicles.find(v => v.kind === 'ambulance')!;
    const road = closestOnRoad({ x: 50, y: 58 });
    Object.assign(ambulance, { x: road.x, y: road.y, zone: 'town', driver: medic.id });
    Object.assign(medic, { x: road.x, y: road.y, zone: 'town', vehicle: ambulance.id, needs: freshNeeds() });
    (sim as any).releaseResponder(medic);
    expect(medic.activity).toMatch(/Returning ambulance to hospital/);
    for (let i = 0; i < 240 && !vehicleInServiceHomeBay(ambulance); i++) sim.tick(1);
    expect(vehicleInServiceHomeBay(ambulance)).toBe(true);
  });
});
