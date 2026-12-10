import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import { NPC_TAXI_MAX_WAIT_MINUTES, TAXI_FLEET_SIZE, TaxiService, type TaxiHooks, type TaxiRide } from '../shared/taxis';
import { building, createState, freshNeeds } from '../shared/world';
import { insideBuildingFootprint } from '../shared/pathfinding';
import { Simulation } from '../shared/sim';

function fixture(minutes = 720) {
  const state = createState(); state.minutes = minutes; state.eventsEnabled = false;
  const mk = (id: string, job: string, zone: string): Actor => ({
    ...structuredClone(state.npcs.rahul), id, name: id, job, workplace: job === 'Taxi driver' ? 'garage' : '',
    zone, ...(zone === 'town' ? { x: 90, y: 76 } : building(zone)!.interior.spawn),
    needs: freshNeeds(), cash: 500, bank: 500, online: true, vehicle: undefined, ridingVehicleId: undefined, taxiRideId: undefined,
  } as Actor);
  const goals: string[] = [];
  const hooks = (): TaxiHooks => ({
    goal: (a, zone) => { goals.push(`${a.id}:${zone}`); }, stop: () => {}, say: () => {},
    transaction: (actor, amount, reason) => { actor.cash += amount; state.ledger.push({ at: state.minutes, actor: actor.id, amount, reason }); },
    props: zone => state.furniture[zone] || building(zone)?.interior.props || [],
  });
  return { state, mk, hooks, goals };
}

describe('taxi arrival: fleet, dispatch, ETA, max wait', () => {
  it('fleet is sized for evening demand', () => {
    const { state, mk, hooks } = fixture();
    state.npcs = { d1: mk('d1', 'Taxi driver', 'garage') }; state.players = {};
    new TaxiService(state, hooks());
    expect(state.vehicles.filter(v => v.companyId === 'taxi')).toHaveLength(TAXI_FLEET_SIZE);
    expect(TAXI_FLEET_SIZE).toBeGreaterThanOrEqual(6);
  });

  it('rested off-duty driver is called in instead of ETA 123', () => {
    const { state, mk, hooks } = fixture(23 * 60);
    const driver = mk('driver', 'Taxi driver', 'garage');
    driver.shift = [360, 840]; driver.workdays = 7; driver.npcRoster = undefined;
    driver.needs.energy = 90; driver.activity = 'Relaxing on sofa';
    const passenger = mk('passenger', 'Unemployed', 'pub');
    state.npcs = { driver }; state.players = { passenger };
    const service = new TaxiService(state, hooks());
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'playerhome' })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    // Player waited 5 minutes with a free cab + rested driver: call-in.
    state.minutes += 5; service.tick(.25);
    expect(ride.driverId).toBe('driver');
    expect(ride.etaMinutes).toBeLessThan(30);
  });

  it('NPC passenger gives up after max wait, refunded, walks to destination', () => {
    const { state, mk, hooks, goals } = fixture();
    const passenger = mk('npc-passenger', 'Unemployed', 'pub');
    state.npcs = { [passenger.id]: passenger }; state.players = {};
    const service = new TaxiService(state, hooks());
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'playerhome' })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    expect(ride.stage).toBe('queued'); // no drivers at all
    const cashAfterBook = passenger.cash + passenger.bank;
    state.minutes += NPC_TAXI_MAX_WAIT_MINUTES + 1;
    service.tick(.25);
    expect(ride.stage).toBe('cancelled');
    expect(ride.refundedAt).toBeDefined();
    expect(passenger.cash + passenger.bank).toBeGreaterThan(cashAfterBook);
    expect(passenger.taxiRideId).toBeUndefined();
    expect(goals).toContain('npc-passenger:playerhome');
  });

  it('two taxis head-on on one road both pass, no damage, no roof', () => {
    const { state, mk, hooks } = fixture();
    const d1 = mk('d1', 'Taxi driver', 'town'); const d2 = mk('d2', 'Taxi driver', 'town');
    const p1 = mk('p1', 'Unemployed', 'town'); const p2 = mk('p2', 'Unemployed', 'town');
    for (const d of [d1, d2]) { d.shift = [0, 1440]; d.workdays = 7; d.npcRoster = undefined; }
    state.npcs = { d1, d2 }; state.players = { p1, p2 };
    const service = new TaxiService(state, hooks());
    const cabs = state.vehicles.filter(v => v.companyId === 'taxi');
    const [cab1, cab2] = cabs;
    // Same narrow road (y=59), facing each other, pickups at opposite ends.
    Object.assign(cab1, { x: 92, y: 76, facing: 'right', driver: 'd1', health: 100, fuel: 100 });
    Object.assign(cab2, { x: 112, y: 76, facing: 'left', driver: 'd2', health: 100, fuel: 100 });
    Object.assign(d1, { x: 92, y: 76, vehicle: cab1.id, facing: 'right' });
    Object.assign(d2, { x: 112, y: 76, vehicle: cab2.id, facing: 'left' });
    Object.assign(p1, { x: 114, y: 74 }); Object.assign(p2, { x: 90, y: 74 });
    const bay = (x: number) => ({ x, y: 76, facing: 'right', road: { x, y: 76 } });
    const ride = (id: string, passengerId: string, driverId: string, vehicleId: string, pickupX: number): TaxiRide => ({
      id, passengerId, driverId, vehicleId, destinationId: 'garage',
      pickup: bay(pickupX), dropoff: bay(102), fare: 50, paidCash: 50, paidBank: 0, distance: 20,
      stage: 'to_pickup', bookedAt: state.minutes, stageAt: state.minutes, deadline: state.minutes + 180,
      lastProgressAt: state.minutes,
    });
    state.taxiRides = [ride('r1', 'p1', 'd1', cab1.id, 114), ride('r2', 'p2', 'd2', cab2.id, 90)];
    p1.taxiRideId = 'r1'; p2.taxiRideId = 'r2';
    let minGap = Infinity;
    for (let i = 0; i < 400 && state.taxiRides.some(r => r.stage === 'to_pickup'); i++) {
      state.minutes += .25; service.tick(.25);
      minGap = Math.min(minGap, Math.hypot(cab1.x - cab2.x, cab1.y - cab2.y));
      expect(insideBuildingFootprint(cab1)).toBe(false);
      expect(insideBuildingFootprint(cab2)).toBe(false);
    }
    // Both reached their pickup (waiting/boarded) within 100 game-minutes.
    expect(state.taxiRides.every(r => r.stage !== 'to_pickup')).toBe(true);
    expect(cab1.health).toBe(100); expect(cab2.health).toBe(100);
    expect(minGap).toBeGreaterThan(.5);
  });
});

describe('roof rescue audit', () => {
  it('NPC stranded on Nagar Taproom roof is rescued to street/door', () => {
    const sim = new Simulation();
    sim.addPlayer('p', 'Tester', 'male');
    const pub = building('pub')!;
    const npc = Object.values(sim.state.npcs).find(n => n.name === 'Deepak Yadav') || Object.values(sim.state.npcs)[0];
    Object.assign(npc, { zone: 'town', x: pub.x + pub.w / 2, y: pub.y + pub.h / 2, vehicle: undefined, ridingVehicleId: undefined });
    expect(insideBuildingFootprint(npc)).toBe(true);
    (sim as any).roofAudit();
    expect(insideBuildingFootprint(npc)).toBe(false);
  });
});
