import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { createState } from '../shared/world';
import { pruneStateArrays, PRUNE_CAPS } from '../shared/state-pruning';
import { communityAidAppData, createCommunityAid } from '../shared/community-aid';
import { ensureGangWorld } from '../shared/gang-world';
import { ensureGangState } from '../shared/gangs';
import { NightEventsService } from '../shared/night-events';

// 100-day town bugs:
// 1. Injured NPCs stuck 30-48 days awaiting an ambulance. Root cause:
//    npcVehicle() only returned an assigned vehicle for police cars, so
//    ambulances/fire engines were never refuelled. The fleet drained to
//    0% fuel by ~day 10 and dispatch then excluded every ambulance.
// 2. Gang export outsider never came / export always 0 / gangs broke.
// 3. Save grew without bound (306 incidents, unpruned calls/ledgers).

function quietTown(sim: Simulation) {
  sim.state.eventsEnabled = false;
  for (const resident of Object.values(sim.state.npcs)) {
    resident.following = 'fixture';
    for (const need of Object.keys(resident.needs) as (keyof typeof resident.needs)[]) resident.needs[need] = 100;
  }
}

describe('100-day ambulance collapse', () => {
  it('paramedic drives the assigned low-fuel ambulance to the pump and refuels', { timeout: 120000 }, () => {
    const sim = new Simulation();
    sim.addPlayer('p', 'Tester', 'male');
    quietTown(sim);
    sim.state.minutes = 600; // 10:00
    const medic = Object.values(sim.state.npcs).find(a => a.job === 'Paramedic')!;
    delete medic.following;
    medic.cash = 5000; medic.bank = 5000;
    medic.jailUntil = 0; medic.hospitalUntil = 0;
    const ambulance = sim.state.vehicles.find(v => v.kind === 'ambulance')!;
    ambulance.fuel = 25;
    ambulance.assignedTo = medic.id;
    delete ambulance.driver;
    // Medic stands beside the ambulance in its hospital home bay.
    Object.assign(medic, { zone: 'town', x: ambulance.x + 1, y: ambulance.y, vehicle: undefined, urgentNeed: undefined });
    let wentToPump = false;
    for (let i = 0; i < 2400 && ambulance.fuel <= 90; i++) {
      sim.tick(.5);
      if (/Refuelling|Refuelled/.test(medic.activity)) wentToPump = true;
      for (const need of Object.keys(medic.needs) as (keyof typeof medic.needs)[]) medic.needs[need] = 100;
    }
    expect(wentToPump).toBe(true);
    expect(ambulance.fuel).toBeGreaterThan(90);
  });

  it('dispatches even when every ambulance tank is empty (mechanic rescue)', { timeout: 120000 }, () => {
    const sim = new Simulation();
    sim.addPlayer('p', 'Tester', 'male');
    quietTown(sim);
    sim.state.minutes = 600;
    for (const vehicle of sim.state.vehicles.filter(v => v.kind === 'ambulance')) {
      vehicle.fuel = 0;
      delete vehicle.driver;
    }
    const victim = Object.values(sim.state.npcs).find(a => a.job !== 'Paramedic' && !a.gangResident)!;
    delete victim.following;
    Object.assign(victim, { zone: 'town', x: 100, y: 30, jailUntil: 0, hospitalUntil: 0 });
    victim.needs.health = 100;
    (sim as any).injure(victim, 80, 'test injury');
    const incident = sim.state.incidents.find(i => i.kind === 'injury' && i.actorId === victim.id)!;
    expect(incident).toBeTruthy();
    for (let i = 0; i < 40 && !incident.responderId; i++) sim.tick(.5);
    expect(incident.responderId).toBeTruthy();
    expect(incident.vehicleId).toBeTruthy();
    const vehicle = sim.state.vehicles.find(v => v.id === incident.vehicleId)!;
    expect(vehicle.fuel).toBeGreaterThan(0); // mechanic filled it
    expect(vehicle.assignedTo).toBe(incident.responderId);
  });

  it('watchdog re-queues a call whose crew is stuck in one stage', { timeout: 120000 }, () => {
    const sim = new Simulation();
    sim.addPlayer('p', 'Tester', 'male');
    quietTown(sim);
    sim.state.minutes = 600;
    const victim = Object.values(sim.state.npcs).find(a => a.job !== 'Paramedic' && !a.gangResident)!;
    delete victim.following;
    Object.assign(victim, { zone: 'town', x: 100, y: 30, jailUntil: 0, hospitalUntil: 0 });
    victim.needs.health = 100;
    (sim as any).injure(victim, 80, 'test injury');
    const incident = sim.state.incidents.find(i => i.kind === 'injury' && i.actorId === victim.id)!;
    for (let i = 0; i < 40 && !incident.responderId; i++) sim.tick(.5);
    const stuckResponder = incident.responderId!;
    expect(stuckResponder).toBeTruthy();
    // Crew wedged in 'responding' for 200 game-minutes.
    incident.status = 'responding';
    incident.statusTracked = 'responding';
    incident.statusSince = sim.state.minutes - 200;
    sim.tick(.5);
    expect(incident.watchdogResponderId).toBe(stuckResponder);
    // Re-queued, then a fresh crew (not the stuck one) takes the call.
    for (let i = 0; i < 40 && !incident.responderId; i++) sim.tick(.5);
    expect(incident.responderId).toBeTruthy();
    expect(incident.responderId).not.toBe(stuckResponder);
  });
});

describe('100-day save pruning', () => {
  it('caps finished history, never drops active work, folds aid totals', () => {
    const state = createState();
    state.minutes = 50 * 1440 + 600;
    const done = (n: number) => Array.from({ length: n }, (_, i) => ({
      id: `inc-${i}`, kind: 'injury' as const, zone: 'town', x: 1, y: 1,
      status: 'treated', identified: false, progress: 0, at: i,
    }));
    const active = Array.from({ length: 5 }, (_, i) => ({
      id: `active-${i}`, kind: 'injury' as const, zone: 'town', x: 1, y: 1,
      status: 'reported', identified: false, progress: 0, at: state.minutes,
    }));
    state.incidents = [...done(306), ...active] as never;
    state.emergencyCalls = [
      ...Array.from({ length: 200 }, (_, i) => ({ id: `call-${i}`, callerId: 'x', service: 'ambulance', zone: 'town', point: { x: 1, y: 1 }, at: i, status: 'resolved', incidentId: `inc-${i}`, severity: 50 })),
      { id: 'call-live', callerId: 'x', service: 'ambulance', zone: 'town', point: { x: 1, y: 1 }, at: state.minutes, status: 'queued', incidentId: 'active-0', severity: 80 },
    ] as never;
    const aid = createCommunityAid();
    aid.ledger = Array.from({ length: 1000 }, (_, i) => ({
      day: Math.floor(i / 100), source: 'x', destination: 'community-aid',
      amount: 1, reason: 'Salary tax retained',
    }));
    // Today's support entry must survive (duplicate-payment guard).
    aid.ledger.push({ day: 50, source: 'community-aid', destination: 'someone', amount: 400, reason: 'Unemployed support' });
    state.communityAid = aid;
    (state as any).heistRuns = {
      'malwa:1': { gang: 'malwa', day: 1, settled: true },
      'malwa:50': { gang: 'malwa', day: 50, settled: false },
    };
    const actor = Object.values(state.npcs)[0];
    actor.relationships = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [
      `other-${i}`, { trust: 35, affection: 5, attraction: 0, status: 'acquaintance', memories: Array(40).fill('m'), history: [] },
    ]));
    actor.relationships.spouse = { trust: 90, affection: 90, attraction: 50, status: 'married', memories: [], history: [] };
    actor.crimeMemory = Array.from({ length: 120 }, (_, i) => ({
      id: `case-${i}`, kind: 'drug sale', at: i * 100, identified: true,
      witnessIds: Array(30).fill('w'),
    })) as never;

    pruneStateArrays(state);

    expect(state.incidents.filter(i => i.status === 'reported')).toHaveLength(5);
    expect(state.incidents.length).toBeLessThanOrEqual(5 + PRUNE_CAPS.resolvedIncidents);
    expect((state.emergencyCalls as any[]).some(c => c.id === 'call-live')).toBe(true);
    expect((state.emergencyCalls as any[]).length).toBeLessThanOrEqual(1 + PRUNE_CAPS.resolvedEmergencyCalls);
    expect(aid.ledger.length).toBeLessThanOrEqual(PRUNE_CAPS.aidLedger + 1);
    expect(aid.ledger.some(e => e.reason === 'Unemployed support' && e.day === 50)).toBe(true);
    // Lifetime total is exact despite pruning.
    expect(communityAidAppData(aid).salaryTax).toBe(1000);
    expect((state as any).heistRuns['malwa:1']).toBeUndefined();
    expect((state as any).heistRuns['malwa:50']).toBeTruthy();
    expect(Object.keys(actor.relationships).length).toBeLessThanOrEqual(PRUNE_CAPS.relationshipsPerActor);
    expect(actor.relationships.spouse).toBeTruthy();
    expect((actor.crimeMemory as any[]).length).toBeLessThanOrEqual(PRUNE_CAPS.crimeMemoryPerActor);
    expect((actor.crimeMemory as any[]).every((m: any) => m.witnessIds.length <= PRUNE_CAPS.crimeWitnesses)).toBe(true);
  });
});

describe('100-day gang export', () => {
  it('outsider export still completes at dawn if he never reached the base, and lastExport is not reset at spawn', () => {
    const state = createState();
    ensureGangWorld(state);
    state.speed = 1;
    state.eventsEnabled = false;
    const faction = ensureGangState(state).factions.malwa;
    faction.stock = 20;
    faction.budget = 5000;
    faction.lastExport = 12; // yesterday's export, shown in the gang app
    const service = new NightEventsService(state, {
      goal: (actor, _zone, point, activity) => { actor.target = point; actor.activity = activity; },
      stop: () => {}, say: () => {},
      crime: () => false,
      heat: (gang, amount) => { ensureGangState(state).factions[gang].heat += amount; },
      transaction: (actor, amount) => { actor.cash += amount; },
    });
    state.minutes = 20 * 60 + 31; // Malwa outsider due 20:30
    service.tick(1);
    const visit = state.nightEvents!.outsiders.malwa!;
    expect(visit).toBeTruthy();
    expect(visit.reserved).toBeGreaterThanOrEqual(10);
    // Spawn must not blank yesterday's export figure in the app.
    expect(faction.lastExport).toBe(12);
    // He never reaches the base (stuck/injured/jailed en route): keep him
    // at the town edge and jump to morning cleanup.
    const outsider = state.npcs[visit.actorId];
    Object.assign(outsider, { zone: 'town', x: 237, y: 76 });
    const budgetBefore = faction.budget;
    state.minutes = 1440 + 7 * 60; // next day 07:00
    service.tick(1);
    expect(visit.stage).toBe('done');
    expect(visit.paid).toBeGreaterThanOrEqual(10 * 600);
    expect(faction.budget).toBe(budgetBefore + visit.paid!);
    expect(faction.lastExport).toBeGreaterThanOrEqual(10);
    expect(state.npcs[visit.actorId]).toBeUndefined();
  });
});
