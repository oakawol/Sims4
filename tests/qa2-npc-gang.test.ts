import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building, createState, migrateLayouts } from '../shared/world';
import { findPath } from '../shared/pathfinding';
import { ensureGangState } from '../shared/gangs';
import { ensureGangWorld, GANGS } from '../shared/gang-world';
import { NightEventsService } from '../shared/night-events';
import { settleGangDay } from '../shared/gang-economy';
import { callMechanicForFuel } from '../shared/vehicle-service';

function town(minutes = 1380) {
  const sim = new Simulation(); sim.addPlayer('observer', 'Patrol observer', 'female');
  sim.state.eventsEnabled = false; sim.state.minutes = minutes;
  for (const npc of Object.values(sim.state.npcs)) { npc.lastMeal = 999; npc.inventory.water = 5; }
  return sim;
}

describe('QA2 B1/B7 police movement', () => {
  it('assigned investigating officer actually walks and identifies the lockpicking thief', () => {
    const sim = town();
    const player = sim.state.players.observer, place = building('grocer')!;
    Object.assign(player, { zone: 'town', ...place.door, inventory: { lockpick: 1 } });
    for (const o of Object.values(sim.state.npcs).filter(n => n.job === 'Police officer'))
      Object.assign(o, { zone: o.home, x: 12, y: 16 });
    const officer = sim.state.npcs.imtiyaz;
    Object.assign(officer, { zone: 'town', x: player.x + 4, y: player.y, facing: 'right', activity: 'Standing' });
    sim.command(player.id, { type: 'breakIn', buildingId: 'grocer', tool: 'lockpick' });
    const startX = officer.x;
    sim.tick(1);
    expect(officer.x).toBeLessThan(startX); // emergency lock must not freeze him
    const incident = sim.state.incidents.find(row => row.suspectId === player.id)!;
    expect(incident.identified).toBe(true);
    expect(incident.status).toBe('pursuit');
  }, 120000);

  it('officer wedged inside the station recovers to the doorway instead of waiting forever', () => {
    const sim = town(600);
    const manav = sim.state.npcs.manav;
    Object.assign(manav, { zone: 'police', x: 20.5, y: 23.9, activity: 'Waiting for a clear route' });
    const internals = sim as any;
    const door = building('police')!.door;
    internals.setGoal(manav, 'town', door, 'Patrolling Civic quarter · Rajwada Police Station');
    expect(manav.activity).toBe('Waiting for a clear route');
    sim.state.minutes += 3; // failed-route retry window passes
    internals.setGoal(manav, 'town', door, 'Patrolling Civic quarter · Rajwada Police Station');
    const spawn = building('police')!.interior.spawn;
    expect(Math.hypot(manav.x - spawn.x, manav.y - spawn.y)).toBeLessThan(2);
    expect(manav.activity).not.toBe('Waiting for a clear route');
    // From the doorway he can path out to patrol.
    internals.setGoal(manav, 'town', door, 'Patrolling Civic quarter · Rajwada Police Station');
    expect(internals.goals.get(manav.id)?.path.length).toBeGreaterThan(0);
  }, 120000);
});

describe('QA2 B4/B5 gang heat and economy', () => {
  it('outsider reserves packets, pays both gangs, and dawn settlement keeps lastExport/revenue', () => {
    const state = createState(); ensureGangWorld(state); state.speed = 1; state.minutes = 20 * 60 + 29;
    const service = new NightEventsService(state, {
      goal: (actor, _z, point, activity) => { actor.target = point; actor.activity = activity; },
      stop: () => {}, say: () => {}, crime: () => false,
      heat: (gang, amount) => { ensureGangState(state).factions[gang].heat += amount; },
      transaction: (actor, amount) => { actor.cash += amount; },
    });
    for (const gang of ['malwa', 'sarafa'] as const) {
      const f = ensureGangState(state).factions[gang]; f.stock = 24; f.budget = 12000; f.heat = 0;
    }
    state.minutes += 2; service.tick(2); // malwa outsider spawns, reserves
    const visit = state.nightEvents!.outsiders.malwa!;
    expect(visit.reserved).toBe(visit.quantity);
    expect(ensureGangState(state).factions.malwa.stock).toBe(24 - visit.quantity);
    const outsider = state.npcs[visit.actorId];
    Object.assign(outsider, { zone: 'town', ...GANGS.malwa.entrance });
    state.minutes += 1; service.tick(1);
    state.minutes += 9; service.tick(9);
    expect(visit.stage).toBe('leaving');
    expect(visit.paid).toBe(visit.quantity * 600);
    const faction = ensureGangState(state).factions.malwa;
    expect(faction.budget).toBe(12000 + visit.paid!);
    expect(faction.lastExport).toBe(visit.quantity);
    expect(faction.heat).toBeLessThanOrEqual(10); // routine export: low heat
    // Dawn settlement must not wipe the export back to 0.
    const members = Object.values(state.npcs).filter(a => a.gangResident?.gang === 'malwa');
    const buyers = Array.from({ length: 20 }, (_, i) => ({ id: 'b' + i, cash: 5000 }));
    const result = settleGangDay('malwa', faction as any, members, buyers, 0,
      (a: any, amt: number) => { a.cash += amt; }, undefined,
      { exportHandled: true, exportSold: faction.lastExport })!;
    expect(result.exportSold).toBe(0); // not sold twice at dawn
    expect(result.totalExportSold).toBe(visit.quantity);
    expect(faction.lastExport).toBe(visit.quantity);
    expect(faction.lastRevenue).toBe(result.revenue);
    expect(result.revenue).toBeGreaterThanOrEqual(visit.paid!);
    expect(result.wages).toBe(8 * 1400);
    // Sustainable day: local + export revenue covers wages.
    expect(result.revenue).toBeGreaterThan(result.wages);
  });

  it('stuck outsider still reaches the base and pays instead of vanishing unpaid', () => {
    const state = createState(); ensureGangWorld(state); state.speed = 1; state.minutes = 20 * 60 + 29;
    const service = new NightEventsService(state, {
      goal: () => {}, stop: () => {}, say: () => {}, crime: () => false,
      heat: () => {}, transaction: (actor, amount) => { actor.cash += amount; },
    });
    ensureGangState(state).factions.malwa.stock = 24;
    state.minutes += 2; service.tick(2);
    const visit = state.nightEvents!.outsiders.malwa!;
    // He never moves (blocked route) for 95 minutes.
    state.minutes += 95; service.tick(1);
    const outsider = state.npcs[visit.actorId];
    expect(Math.hypot(outsider.x - GANGS.malwa.entrance.x, outsider.y - GANGS.malwa.entrance.y)).toBeLessThan(3);
    state.minutes += 1; service.tick(1);
    state.minutes += 9; service.tick(9);
    expect(visit.paid).toBe(visit.quantity * 600);
  });
});

describe('QA2 B8 Community Aid toilets', () => {
  it('fresh layout has 36 beds and 6 reachable toilets', () => {
    const state = createState();
    const props = state.furniture.community_aid;
    expect(props.filter(p => p.kind === 'bed')).toHaveLength(36);
    const toilets = props.filter(p => p.kind === 'toilet');
    expect(toilets.length).toBeGreaterThanOrEqual(6);
    const spawn = building('community_aid')!.interior.spawn;
    for (const toilet of toilets) {
      const stand = { x: toilet.x + .5, y: toilet.y + 1.8 };
      expect(findPath('community_aid', spawn, stand, props).length, toilet.id).toBeGreaterThan(0);
    }
  });

  it('old save with 2 toilets migrates to 6, beds preserved, idempotent', () => {
    const state = createState();
    // Rebuild the legacy east wall: 2 washrooms + 4 lockers.
    const props = state.furniture.community_aid.filter(p =>
      !/:(toilet|sink|locker|shower|wash-)/.test(p.id));
    const legacy: any[] = [];
    [2, 7, 17, 27].forEach((y, i) => legacy.push(
      { id: `community_aid:locker${i + 1}`, kind: 'wardrobe', name: 'Resident lockers', x: 20.5, y, w: 2, h: 2 }));
    [12, 22].forEach((y, i) => {
      const n = i + 1;
      legacy.push(
        { id: `community_aid:toilet${n}`, kind: 'toilet', name: 'Toilet', x: 20, y, w: 1, h: 1 },
        { id: `community_aid:sink${n}`, kind: 'sink', name: 'Wash hands', x: 21.4, y, w: 1, h: 1 },
        { id: `community_aid:shower${n}`, kind: 'shower', name: 'Shower', x: 20, y: y + 2, w: 2, h: 2 },
        { id: `community_aid:wash-top${n}`, kind: 'wall', name: 'Washroom wall', x: 19.6, y: y - .4, w: 4, h: .35 },
        { id: `community_aid:wash-outer${n}`, kind: 'wall', name: 'Washroom wall', x: 23.25, y: y - .4, w: .35, h: 4.8 },
        { id: `community_aid:wash-bottom${n}`, kind: 'wall', name: 'Washroom wall', x: 19.6, y: y + 4.05, w: 4, h: .35 },
        { id: `community_aid:wash-wall${n}`, kind: 'wall', name: 'Washroom wall', x: 19.6, y: y - .4, w: .35, h: 1.4 },
        { id: `community_aid:wash-door${n}`, kind: 'door', name: 'Washroom doorway', x: 19.6, y: y + 1, w: .35, h: 2 },
        { id: `community_aid:wash-wall-lower${n}`, kind: 'wall', name: 'Washroom wall', x: 19.6, y: y + 3, w: .35, h: 1.4 });
    });
    state.furniture.community_aid = [...props, ...legacy];
    expect(state.furniture.community_aid.filter(p => p.kind === 'toilet')).toHaveLength(2);
    migrateLayouts(state);
    const after = state.furniture.community_aid;
    expect(after.filter(p => p.kind === 'toilet').length).toBeGreaterThanOrEqual(6);
    expect(after.filter(p => p.kind === 'bed')).toHaveLength(36);
    const spawn = building('community_aid')!.interior.spawn;
    for (const toilet of after.filter(p => p.kind === 'toilet'))
      expect(findPath('community_aid', spawn, { x: toilet.x + .5, y: toilet.y + 1.8 }, after).length, toilet.id).toBeGreaterThan(0);
    const snapshot = JSON.stringify(state.furniture.community_aid);
    migrateLayouts(state);
    expect(JSON.stringify(state.furniture.community_aid)).toBe(snapshot);
  });
});

describe('QA2 round1 bug6 emergency fuel', () => {
  it('low cash + low garage till: full charge via bank/debt, till credited in full', () => {
    const state = createState(); state.minutes = 23 * 60; // night
    const actor = Object.values(state.npcs)[0];
    Object.assign(actor, { zone: 'town', x: 60, y: 60, cash: 50, bank: 100, debt: 0 });
    const vehicle = state.vehicles[0]; vehicle.fuel = 0;
    state.stock.garage.cash = 10; // till almost empty
    const cost = callMechanicForFuel(state, actor, vehicle);
    expect(cost).toBeGreaterThan(150);
    expect(vehicle.fuel).toBe(50);
    expect(actor.cash).toBe(0);
    expect(actor.bank).toBe(0);
    expect(actor.debt).toBe(cost - 150); // shortfall is debt, never free fuel
    expect(state.stock.garage.cash).toBe(10 + cost);
    expect(state.ledger.some(e => e.actor === actor.id && e.amount === -cost)).toBe(true);
  });
});
