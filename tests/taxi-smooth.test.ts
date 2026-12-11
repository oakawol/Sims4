import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import { TaxiService, type TaxiHooks, type TaxiRide } from '../shared/taxis';
import { building, createState, freshNeeds } from '../shared/world';
import { pedestrianAvoidance, separationSteering } from '../shared/vehicle-traffic';
import { RemoteMovement } from '../client/movement';

/**
 * Taxi atak-atak regression: speed used to snap 7.5 -> 4.1 -> 0 -> 7.5
 * tiles/min between 20 Hz packets (stepped braking factors, no accel
 * model, heading snapped per grid waypoint), and the client re-stamped
 * stale positions for entities dropped from a movement packet.
 */
describe('taxi smooth movement', () => {
  it('accelerates and brakes gradually, never lurching stop-start', () => {
    const state = createState(); state.minutes = 720; state.eventsEnabled = false;
    const mk = (id: string, job: string): Actor => ({
      ...structuredClone(state.npcs.rahul), id, name: id, job, workplace: 'garage',
      zone: 'town', x: 90, y: 76, needs: freshNeeds(), cash: 500, bank: 500, online: true,
      vehicle: undefined, ridingVehicleId: undefined, taxiRideId: undefined,
      shift: [0, 1440], workdays: 7, npcRoster: undefined,
    } as Actor);
    const driver = mk('d1', 'Taxi driver'), passenger = mk('p1', 'Unemployed');
    state.npcs = { d1: driver }; state.players = { p1: passenger };
    const hooks = (): TaxiHooks => ({
      goal: () => {}, stop: () => {}, say: () => {},
      transaction: (actor, amount) => { actor.cash += amount; },
      props: zone => state.furniture[zone] || building(zone)?.interior.props || [],
    });
    const service = new TaxiService(state, hooks());
    const cab = state.vehicles.find(v => v.companyId === 'taxi')!;
    Object.assign(driver, { x: cab.x, y: cab.y, vehicle: cab.id });
    cab.driver = 'd1';
    Object.assign(passenger, { x: 114, y: 74 });
    const bay = (x: number, y: number) => ({ x, y, facing: 'right', road: { x, y: 76 } });
    const ride: TaxiRide = {
      id: 'r1', passengerId: 'p1', driverId: 'd1', vehicleId: cab.id, destinationId: 'college',
      pickup: bay(114, 76), dropoff: bay(149, 154), fare: 50, paidCash: 50, paidBank: 0,
      distance: 20, stage: 'to_pickup', bookedAt: 720, stageAt: 720, deadline: 900, lastProgressAt: 720,
    };
    state.taxiRides = [ride]; passenger.taxiRideId = 'r1';
    const speeds: number[] = [];
    let prev = { x: cab.x, y: cab.y };
    for (let i = 0; i < 4000 && ride.stage === 'to_pickup'; i++) {
      state.minutes += .05; service.tick(.05);
      speeds.push(Math.hypot(cab.x - prev.x, cab.y - prev.y) / .05);
      prev = { x: cab.x, y: cab.y };
    }
    expect(ride.stage).toBe('waiting_pickup');
    // No instant jumps: accel/decel limits bound per-tick speed change.
    for (let i = 1; i < speeds.length; i++) {
      expect(Math.abs(speeds[i] - speeds[i - 1])).toBeLessThan(1.6);
    }
    // And it does not sit frozen mid-route on a clear road.
    expect(speeds.filter(s => s < .2).length).toBeLessThan(speeds.length * .05);
    expect(Math.max(...speeds)).toBeGreaterThan(6);
  });

  it('pedestrian braking is a continuous curve, not 0/0.25/0.55 steps', () => {
    const factors = [3.6, 3.2, 2.8, 2.4, 2.0, 1.7].map(dist =>
      pedestrianAvoidance({ x: 0, y: 0 }, 1, 0, [{ id: 'p', x: dist, y: 0 }]).speedFactor);
    for (let i = 1; i < factors.length; i++) {
      expect(factors[i]).toBeLessThan(factors[i - 1]);
      expect(factors[i - 1] - factors[i]).toBeLessThan(.45);
    }
    expect(factors[0]).toBeGreaterThan(.9);
    // Still a hard stop for someone right in front of the bonnet.
    expect(pedestrianAvoidance({ x: 0, y: 0 }, 1, 0, [{ id: 'p', x: 1.4, y: 0 }]).speedFactor).toBe(0);
  });

  it('parked cars beside the lane do not brake passing traffic', () => {
    const self = { id: 'cab', kind: 'sedan', name: 'Taxi', x: 0, y: 0 };
    const parked = { id: 'parked', kind: 'sedan', name: 'Car', x: 2, y: 1.2, zone: 'town', facing: 'right' } as any;
    expect(separationSteering(self, 1, 0, [parked]).speedFactor).toBe(1);
  });

  it('client vehicle extrapolation glides with decaying velocity', () => {
    const m = new RemoteMovement();
    const cab = (x: number) => ({ id: 'cab', x, y: 0, zone: 'town', facing: 'right' });
    // 20 Hz samples at 7.5 tiles/s... in tiles/ms: 0.375 tile per 50 ms.
    for (let i = 0; i <= 6; i++) m.receive([cab(i * .375)], i * 50, 'v:');
    const last = 6 * .375;
    const p1 = m.position(cab(last), 300 + RemoteMovement.BUFFER_MS + 50, 'v:');
    const p2 = m.position(cab(last), 300 + RemoteMovement.BUFFER_MS + 150, 'v:');
    const p3 = m.position(cab(last), 300 + RemoteMovement.BUFFER_MS + 400, 'v:');
    // Keeps moving past the last packet (no freeze), but decelerates.
    expect(p1.x).toBeGreaterThan(last);
    expect(p2.x).toBeGreaterThan(p1.x);
    expect(p3.x - p2.x).toBeLessThan(p2.x - p1.x);
    // Bounded: never flings far past the authoritative position.
    expect(p3.x - last).toBeLessThan(1.6);
  });
});
