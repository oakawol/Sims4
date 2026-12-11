import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import { Simulation } from '../shared/sim';
import { TaxiService, activeTaxiRide, type TaxiHooks } from '../shared/taxis';
import { building, createState, freshNeeds } from '../shared/world';

// QA bugs 2+3 (deploy-018): ambulance van stuck on dispatch in the full
// town, and 6 simultaneous taxi bookings mostly never completing.
describe('QA ambulance dispatch + multi-taxi completion', () => {
  it('full-town ambulance actually moves, picks the patient up and treats them', { timeout: 240000 }, () => {
    const sim = new Simulation(), player = sim.addPlayer('caller', 'Caller', 'male');
    sim.state.minutes = 600; sim.state.eventsEnabled = false;
    Object.assign(player, { zone: 'town', x: 50, y: 58, rentDue: 1e9, needs: freshNeeds() });
    player.needs.health = 29;
    for (const n of Object.values(sim.state.npcs)) n.lastMeal = 1e9;
    if (sim.state.gangs) sim.state.gangs.nextClashAt = 1e9;
    expect(sim.command(player.id, { type: 'emergencyCall', service: 'ambulance' })).toMatch(/dispatch|queue/i);
    const incident = sim.state.incidents.find(i => i.actorId === player.id)!;
    const stages = new Set<string>();
    let vanMoved = false, medicMoved = false, medicStart: { zone: string; x: number; y: number } | undefined;
    for (let t = 0; t < 960 && incident.status !== 'treated'; t++) { // 240 game-minutes
      sim.tick(.25); stages.add(incident.status);
      const medic = incident.responderId ? sim.state.npcs[incident.responderId] : undefined;
      const van = sim.state.vehicles.find(v => v.id === incident.vehicleId);
      if (medic && !medicStart) medicStart = { zone: medic.zone, x: medic.x, y: medic.y };
      if (medic && medicStart && (medic.zone !== medicStart.zone || Math.hypot(medic.x - medicStart.x, medic.y - medicStart.y) > 2)) medicMoved = true;
      if (van && Math.hypot(van.x - 94.5, van.y - 20.6) > 2) vanMoved = true;
    }
    // Regression: the emergency duty lock froze the assigned medic in
    // place, so the incident sat in 'dispatching' forever.
    expect(medicMoved).toBe(true);
    expect(vanMoved).toBe(true);
    expect(stages.has('responding')).toBe(true);
    expect(stages.has('transporting')).toBe(true);
    expect(incident.status).toBe('treated');
    expect(player.zone).toBe('hospital');
  });

  function taxiFixture() {
    const state = createState(); state.minutes = 720; state.eventsEnabled = false;
    const mk = (id: string, job: string, zone: string, x?: number, y?: number): Actor => ({
      ...structuredClone(state.npcs.rahul), id, name: id, job,
      workplace: job === 'Taxi driver' ? 'garage' : '', zone,
      ...(zone === 'town' ? { x, y } : building(zone)!.interior.spawn),
      needs: freshNeeds(), cash: 5000, bank: 5000, online: true,
      vehicle: undefined, ridingVehicleId: undefined, taxiRideId: undefined,
      shift: [0, 1440], workdays: 7, npcRoster: undefined,
    } as Actor);
    state.npcs = {}; state.players = {};
    const hooks: TaxiHooks = {
      goal: () => {}, stop: () => {}, say: () => {},
      transaction: (actor, amount, reason) => { actor.cash += amount; state.ledger.push({ at: state.minutes, actor: actor.id, amount, reason }); },
      props: zone => state.furniture[zone] || building(zone)?.interior.props || [],
    };
    return { state, mk, hooks };
  }

  it('six simultaneous NPC taxi bookings all complete', { timeout: 120000 }, () => {
    const { state, mk, hooks } = taxiFixture();
    for (let i = 0; i < 7; i++) state.npcs['d' + i] = mk('d' + i, 'Taxi driver', 'garage');
    const spots: [number, number][] = [[50, 58], [60, 58], [40, 58], [50, 70], [70, 58], [30, 58]];
    const dests = ['office', 'hospital', 'cafe', 'grocer', 'garage', 'pharmacy'];
    const passengers = spots.map((s, i) => { const p = mk('p' + i, 'Unemployed', 'town', s[0], s[1]); state.npcs[p.id] = p; return p; });
    const service = new TaxiService(state, hooks);
    passengers.forEach((p, i) => expect(service.command(p, { type: 'bookTaxi', destinationId: dests[i] })).toContain('Taxi booked'));
    // Regression: a flat 30-minute unboarded cancel killed 5 of 6 rides
    // while their cabs were still driving to the pickup.
    for (let t = 0; t < 1200 && state.taxiRides!.some(activeTaxiRide); t++) { state.minutes += .25; service.tick(.25); }
    expect(state.taxiRides!.map(r => r.stage)).toEqual(Array(6).fill('completed'));
  });

  it('later bookings do not leapfrog older queued rides for a far driver', () => {
    const { state, mk, hooks } = taxiFixture();
    const driver = mk('d0', 'Taxi driver', 'town', 18, 92); // far from every cab at the garage
    state.npcs[driver.id] = driver;
    const passengers = [0, 1, 2].map(i => { const p = mk('p' + i, 'Unemployed', 'town', 50 + i * 5, 58); state.npcs[p.id] = p; return p; });
    const service = new TaxiService(state, hooks);
    passengers.forEach(p => expect(service.command(p, { type: 'bookTaxi', destinationId: 'office' })).toContain('Taxi booked'));
    state.minutes += .25; service.tick(.25);
    // Tier fleet now stages across town, so the far driver may collect
    // immediately — but only for the OLDEST booking; later bookings must
    // not leapfrog it for the same driver.
    const [first, ...rest] = state.taxiRides!;
    expect(first.driverId).toBe(driver.id);
    expect(rest.every(r => r.stage === 'queued' && !r.driverId)).toBe(true);
  });
});
