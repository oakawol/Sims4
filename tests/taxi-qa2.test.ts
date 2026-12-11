import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import {
  TAXI_FLEET, TAXI_FLEET_SIZE, TaxiService, getActiveTaxiTracking,
  taxiVehicleMatchesTier, type TaxiHooks, type TaxiTierId,
} from '../shared/taxis';
import { building, createState, freshNeeds } from '../shared/world';
import { renderTaxi } from '../client/taxi-ui';
import { occupantVisible } from '../client/vehicle-occupants';

/** Fresh-save noon: real roster drivers where they spawn, player at home. */
function noonFixture() {
  const state = createState(); state.minutes = 720; state.eventsEnabled = false;
  const passenger: Actor = { ...structuredClone(state.npcs.ananya), id: 'passenger', name: 'Passenger',
    job: 'Unemployed', workplace: '', zone: 'playerhome', home: 'playerhome',
    ...building('playerhome')!.interior.spawn, needs: freshNeeds(), cash: 5000, bank: 5000, online: true };
  state.players = { [passenger.id]: passenger };
  const said: string[] = [];
  const hooks: TaxiHooks = { goal: () => {}, stop: () => {}, say: (_id, text) => { said.push(text); },
    transaction: (actor, amount, reason) => { actor.cash += amount; state.ledger.push({ at: state.minutes, actor: actor.id, amount, reason }); },
    props: zone => state.furniture[zone] || building(zone)?.interior.props || [] };
  const service = new TaxiService(state, hooks);
  const tick = () => { state.minutes += .25; service.tick(.25); };
  return { state, service, passenger, tick, said };
}

describe('QA2 taxi bug 9: tier vehicles, staged fleet, prompt pickup, gender text', () => {
  it('fleet contains real bike/auto/mini/premier vehicles staged across town', () => {
    const { state } = noonFixture();
    const fleet = state.vehicles.filter(v => v.companyId === 'taxi');
    expect(fleet).toHaveLength(TAXI_FLEET_SIZE);
    for (const spec of TAXI_FLEET) {
      const vehicle = fleet.find(v => v.id === spec.id)!;
      expect(vehicle, spec.id).toBeDefined();
      expect(vehicle.kind).toBe(spec.kind);
      expect(taxiVehicleMatchesTier(vehicle, spec.tier)).toBe(true);
      const door = building(spec.stand)!.door;
      expect(Math.hypot(vehicle.x - door.x, vehicle.y - door.y), `${spec.id} at ${spec.stand}`).toBeLessThan(30);
    }
    // A bike is staged on the west side near playerhome, not only at the
    // far-east garage (the 88-minute noon pickup).
    const westBike = fleet.find(v => v.id === 'city-bike-1')!;
    expect(westBike.x).toBeLessThan(40);
    // Occupant visibility: bike rider visible, auto/car occupants hidden.
    expect(occupantVisible({ vehicle: westBike.id }, westBike.kind)).toBe(true);
    const auto = fleet.find(v => v.kind === 'auto')!;
    expect(occupantVisible({ vehicle: auto.id }, auto.kind)).toBe(false);
    const premier = fleet.find(v => v.kind === 'suv')!;
    expect(occupantVisible({ vehicle: premier.id }, premier.kind)).toBe(false);
  });

  it('fresh noon Bike playerhome->office: motorcycle, honest ETA, pickup well under 30 game-min', () => {
    const { state, service, passenger, tick } = noonFixture();
    const bookedAt = state.minutes;
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'office', tier: 'bike' })).toContain('Taxi booked (Bike)');
    const ride = state.taxiRides![0];
    expect(ride.tier).toBe('bike');
    expect(ride.driverId).toBeDefined();
    const vehicle = state.vehicles.find(v => v.id === ride.vehicleId)!;
    expect(vehicle.kind).toBe('motorcycle');
    expect(ride.etaMinutes).toBeLessThanOrEqual(25);
    Object.assign(passenger, { zone: 'town', x: ride.pickup.x, y: ride.pickup.y });
    for (let i = 0; i < 400 && ride.stage !== 'waiting_pickup'; i++) tick();
    expect(ride.stage).toBe('waiting_pickup');
    expect(state.minutes - bookedAt).toBeLessThan(30);
  });

  it.each([
    ['auto', 'auto'], ['mini', 'sedan'], ['premier', 'suv'],
  ] as [TaxiTierId, string][])('%s tier dispatches a %s, never a sedan substitute', (tier, kind) => {
    const { state, service, passenger } = noonFixture();
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'office', tier })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    const vehicle = state.vehicles.find(v => v.id === ride.vehicleId)!;
    expect(vehicle.kind).toBe(kind);
    expect(taxiVehicleMatchesTier(vehicle, tier)).toBe(true);
  });

  it('female driver OTP text is feminine everywhere (command, tracking, app)', () => {
    const { state, service, passenger, tick, said } = noonFixture();
    // Only Reshma Ali (female) is available, at the garage.
    for (const driver of Object.values(state.npcs).filter(n => n.job === 'Taxi driver' && n.id !== 'taxi_day2'))
      driver.needs.health = 10;
    const reshma = state.npcs.taxi_day2;
    expect(reshma.gender).toBe('female');
    Object.assign(reshma, { zone: 'garage', ...building('garage')!.interior.spawn, needs: freshNeeds(), shift: [0, 1440], workdays: 7, npcRoster: undefined });
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'office', tier: 'mini' })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    expect(ride.driverId).toBe('taxi_day2');
    Object.assign(passenger, { zone: 'town', x: ride.pickup.x, y: ride.pickup.y });
    for (let i = 0; i < 2000 && ride.stage !== 'waiting_pickup'; i++) tick();
    expect(ride.stage).toBe('waiting_pickup');
    expect(said.some(text => text.includes('OTP poochegi'))).toBe(true);
    const prompt = service.command(passenger, { type: 'taxiBoard' })!;
    expect(prompt).toContain('OTP pooch rahi hai');
    expect(prompt).not.toContain('raha hai');
    const wrong = ride.otp === '0000' ? '1111' : '0000';
    const retry = service.command(passenger, { type: 'taxiBoard', otp: wrong })!;
    expect(retry).toContain('bol rahi hai');
    expect(retry).not.toContain('bol raha hai');
    const tracking = getActiveTaxiTracking(state, passenger.id)!;
    expect(tracking.headline).toContain('pooch rahi hai');
    expect(tracking.headline).not.toContain('raha hai');
    const html = renderTaxi(state, passenger, true);
    expect(html).toContain('OTP pooch rahi hai');
    expect(html).not.toContain('pooch raha hai');
    // Correct OTP still boards and the ride completes for an NPC-style flow.
    expect(service.command(passenger, { type: 'taxiBoard', otp: ride.otp })).toContain('On board');
  });

  it('on-shift driver standby-goals to their fleet stand, not Patel Motors', () => {
    const state = createState(); state.minutes = 720; state.eventsEnabled = false;
    const goals: { id: string; zone: string; x: number; y: number; activity: string }[] = [];
    const hooks: TaxiHooks = { goal: (a, zone, point, activity) => { goals.push({ id: a.id, zone, x: point.x, y: point.y, activity }); },
      stop: () => {}, say: () => {}, transaction: () => {},
      props: zone => state.furniture[zone] || building(zone)?.interior.props || [] };
    const service = new TaxiService(state, hooks);
    const hina = state.npcs.taxi_night2; // E shift 06:00-14:00, sedan at Rajwada stand
    hina.shift = [360, 840]; hina.workdays = 7; hina.npcRoster = undefined;
    expect(service.think(hina)).toBe(true);
    expect(goals).toHaveLength(1);
    expect(goals[0].activity).toContain('Waiting for taxi fares');
    expect(goals[0].activity).toContain('Rajwada');
    const rajwada = building('rajwada')!.door;
    expect(Math.hypot(goals[0].x - rajwada.x, goals[0].y - rajwada.y)).toBeLessThan(2);
  });

  it('driver standing beside the cab boards it at once (no collecting stall)', () => {
    const { state, service, passenger, tick } = noonFixture();
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'office', tier: 'bike' })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    const driver = state.npcs[ride.driverId!];
    const vehicle = state.vehicles.find(v => v.id === ride.vehicleId)!;
    ride.stage = 'collecting_driver';
    Object.assign(driver, { zone: 'town', x: vehicle.x + 1, y: vehicle.y, vehicle: undefined });
    delete vehicle.driver;
    tick(); tick();
    expect(ride.stage).toBe('to_pickup');
    expect(driver.vehicle).toBe(vehicle.id);
  });
});
