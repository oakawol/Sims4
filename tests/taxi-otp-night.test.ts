import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import {
  TAXI_DRIVER_SPRINT_SPEED, TaxiService, taxiOtpOptions, type TaxiHooks, type TaxiRide,
} from '../shared/taxis';
import { building, createState, freshNeeds } from '../shared/world';
import { renderTaxi } from '../client/taxi-ui';
import { RemoteMovement } from '../client/movement';

/** One rested driver at Patel Motors + one player passenger. */
function fixture(minutes = 720) {
  const state = createState(); state.minutes = minutes; state.eventsEnabled = false;
  const driver: Actor = { ...structuredClone(state.npcs.rahul), id: 'otp-driver', name: 'Otp Driver',
    job: 'Taxi driver', workplace: 'garage', zone: 'garage', ...building('garage')!.interior.spawn,
    needs: freshNeeds(), shift: [0, 1440], workdays: 7, npcRoster: undefined, cash: 500, bank: 1000 };
  const passenger: Actor = { ...structuredClone(state.npcs.ananya), id: 'passenger', name: 'Passenger',
    job: 'Unemployed', workplace: '', zone: 'playerhome', home: 'playerhome',
    ...building('playerhome')!.interior.spawn, needs: freshNeeds(), cash: 5000, bank: 5000, online: true };
  state.npcs = { [driver.id]: driver }; state.players = { [passenger.id]: passenger };
  const said: string[] = [];
  const hooks: TaxiHooks = { goal: () => {}, stop: () => {}, say: (_id, text) => { said.push(text); },
    transaction: (actor, amount, reason) => { actor.cash += amount; state.ledger.push({ at: state.minutes, actor: actor.id, amount, reason }); },
    props: zone => state.furniture[zone] || building(zone)?.interior.props || [] };
  const service = new TaxiService(state, hooks);
  const tick = () => { state.minutes += .25; service.tick(.25); };
  const bookAndWait = () => {
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'office' })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    Object.assign(passenger, { zone: 'town', x: ride.pickup.x, y: ride.pickup.y });
    for (let i = 0; i < 2000 && ride.stage !== 'waiting_pickup'; i++) tick();
    expect(ride.stage).toBe('waiting_pickup');
    return ride;
  };
  return { state, service, driver, passenger, tick, said, bookAndWait };
}

describe('taxi OTP: driver asks, player picks from 4 options', () => {
  it('offers 4 unique stable options including the real OTP', () => {
    for (const otp of ['1234', '0000', '9999', '5149']) {
      const ride = { id: `ride-${otp}`, otp };
      const options = taxiOtpOptions(ride);
      expect(options).toHaveLength(4);
      expect(new Set(options).size).toBe(4);
      expect(options).toContain(otp);
      expect(options.every(option => /^\d{4}$/.test(option))).toBe(true);
      expect(taxiOtpOptions(ride)).toEqual(options); // stable across re-renders
    }
  });

  it('never auto-boards the player; wrong pick retries, correct pick starts the ride', () => {
    const { state, service, passenger, tick, said, bookAndWait } = fixture();
    const ride = bookAndWait();
    // Standing right beside the cab for a while: still not boarded,
    // the driver is asking for the OTP instead.
    for (let i = 0; i < 20; i++) tick();
    expect(ride.stage).toBe('waiting_pickup');
    expect(ride.boardedAt).toBeUndefined();
    expect(said.some(text => /OTP batao/.test(text))).toBe(true);
    // No OTP at all: prompted, not boarded.
    expect(service.command(passenger, { type: 'taxiBoard' })).toContain('OTP pooch raha hai');
    expect(ride.boardedAt).toBeUndefined();
    // Wrong pick: retry message, attempts counted, ride untouched.
    const wrong = taxiOtpOptions(ride).find(option => option !== ride.otp)!;
    expect(service.command(passenger, { type: 'taxiBoard', otp: wrong })).toContain('Wrong OTP');
    expect(service.command(passenger, { type: 'taxiBoard', otp: wrong })).toContain('Dobara');
    expect(ride.otpAttempts).toBe(2);
    expect(ride.stage).toBe('waiting_pickup');
    expect(passenger.ridingVehicleId).toBeUndefined();
    // Correct pick: ride starts.
    expect(service.command(passenger, { type: 'taxiBoard', otp: ride.otp })).toContain('On board');
    expect(ride.stage).toBe('to_destination');
    expect(passenger.ridingVehicleId).toBe(ride.vehicleId);
    expect(state.taxiRides).toHaveLength(1);
  });

  it('NPC passengers still auto-board without an OTP pick', () => {
    const { state, service, passenger, tick } = fixture();
    const npc: Actor = { ...structuredClone(passenger), id: 'npc-passenger', online: undefined,
      zone: 'cafe', ...building('cafe')!.interior.spawn };
    state.npcs[npc.id] = npc;
    expect(service.command(npc, { type: 'bookTaxi', destinationId: 'office' })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    Object.assign(npc, { zone: 'town', x: ride.pickup.x, y: ride.pickup.y });
    for (let i = 0; i < 2000 && ride.boardedAt === undefined; i++) tick();
    expect(ride.boardedAt).toBeDefined();
    expect(ride.stage).toBe('to_destination');
  });

  it('taxi app shows the driver asking with 4 tappable OTP options at pickup', () => {
    const { state, passenger, bookAndWait } = fixture();
    const ride = bookAndWait();
    const html = renderTaxi(state, passenger, true);
    expect(html).toContain('data-taxi-otp-ask');
    expect(html).toContain('OTP pooch raha hai');
    const options = [...html.matchAll(/data-taxi-otp-option="(\d{4})"/g)].map(match => match[1]);
    expect(options).toHaveLength(4);
    expect(new Set(options).size).toBe(4);
    expect(options).toContain(ride.otp);
    expect(html).toContain('data-action="taxi-otp"');
  });
});

describe('taxi 24/7 + sprint + no circling', () => {
  it('driver sprints to the cab at full run speed', () => {
    const { state, service, driver, passenger } = fixture();
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'office' })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    expect(ride.stage).toBe('collecting_driver');
    expect(driver.activity).toContain('Sprinting');
    let prev = { x: driver.x, y: driver.y }, prevZone = driver.zone, peak = 0;
    for (let i = 0; i < 400 && ride.stage === 'collecting_driver'; i++) {
      state.minutes += .05; service.tick(.05);
      // Indoor -> door exit is a zone change, not sprint distance.
      if (driver.zone === prevZone)
        peak = Math.max(peak, Math.hypot(driver.x - prev.x, driver.y - prev.y) / .05);
      prev = { x: driver.x, y: driver.y }; prevZone = driver.zone;
    }
    expect(peak).toBeGreaterThan(TAXI_DRIVER_SPRINT_SPEED - .3);
    expect(peak).toBeLessThan(TAXI_DRIVER_SPRINT_SPEED + .3);
  });

  it('night rescue: sleeping/hungry driver and dry dented cabs still serve a player at 03:17', () => {
    const { state, service, driver, passenger } = fixture(197);
    driver.activity = 'Sleeping';
    driver.needs = { ...freshNeeds(), energy: 5, hunger: 5, water: 5 };
    driver.urgentNeed = { kind: 'rest', startedAt: 190 };
    driver.shift = [360, 720]; driver.npcRoster = Array(7).fill(null);
    for (const cab of state.vehicles.filter(v => v.companyId === 'taxi')) { cab.health = 10; cab.fuel = 0; }
    const till = state.stock.garage.cash || 0;
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'office' })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    // Assigned immediately, not queued till morning.
    expect(ride.stage).not.toBe('queued');
    expect(ride.driverId).toBe(driver.id);
    expect(driver.activity).toContain('Sprinting');
    const cab = state.vehicles.find(v => v.id === ride.vehicleId)!;
    expect(cab.fuel).toBeGreaterThan(0); // emergency fuel, paid from till
    expect(state.stock.garage.cash).toBeLessThan(till);
    Object.assign(passenger, { zone: 'town', x: ride.pickup.x, y: ride.pickup.y });
    for (let i = 0; i < 2000 && ride.stage !== 'waiting_pickup'; i++) { state.minutes += .25; service.tick(.25); }
    expect(ride.stage).toBe('waiting_pickup');
  });

  it('a cab orbiting a waypoint escapes instead of circling forever', () => {
    const { state, service, driver, passenger } = fixture();
    const cab = state.vehicles.find(v => v.companyId === 'taxi')!;
    Object.assign(driver, { zone: 'town', x: cab.x, y: cab.y, vehicle: cab.id });
    cab.driver = driver.id;
    Object.assign(passenger, { zone: 'town', x: cab.x + 2, y: cab.y, ridingVehicleId: cab.id });
    const bay = { x: 114, y: 76, facing: 'right', road: { x: 114, y: 76 } };
    const ride: TaxiRide = { id: 'loop-ride', passengerId: passenger.id, driverId: driver.id, vehicleId: cab.id,
      destinationId: 'college', pickup: bay, dropoff: bay, fare: 50, paidCash: 50, paidBank: 0,
      distance: 20, stage: 'to_destination', bookedAt: 720, stageAt: 720, deadline: 1200,
      lastProgressAt: 720, boardedAt: 720, otp: '1234' };
    state.taxiRides = [ride]; passenger.taxiRideId = ride.id;
    // Inject a leg that circles a tiny ring around the cab forever.
    const ring = Array.from({ length: 24 }, (_, i) => {
      const a = i / 24 * Math.PI * 2;
      return { point: { x: cab.x + Math.cos(a) * 2.2, y: cab.y + Math.sin(a) * 2.2 }, speed: 7.5 };
    });
    (service as any).legs.set(ride.id, { key: `${bay.x}:${bay.y}`, points: [...ring, ...ring, ...ring] });
    const start = { x: cab.x, y: cab.y };
    for (let i = 0; i < 600 && ride.stage === 'to_destination'; i++) { state.minutes += .05; service.tick(.05); }
    // Either it broke out toward the destination or finished: it must
    // not still be circling the starting ring.
    const net = Math.hypot(cab.x - start.x, cab.y - start.y);
    expect(ride.stage === 'dropping_off' || net > 6).toBe(true);
  });

  it('client rendering stays smooth under packet jitter and drops', () => {
    const m = new RemoteMovement();
    let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const rendered: { t: number; x: number }[] = [];
    let packetAt = 0, nextPacket = 0, serverX = 0;
    for (let frame = 0; frame < 60 * 20; frame++) {
      const t = frame * 1000 / 60;
      while (nextPacket <= t) {
        serverX += .375; // 7.5 tiles/s at 20 Hz
        const arrival = Math.max(packetAt + 5, nextPacket + (rnd() * 24 - 12));
        if (rnd() > .06) m.receive([{ id: 'cab', x: serverX, y: 0, zone: 'town', facing: 'right' }], arrival, 'v:');
        packetAt = arrival;
        nextPacket += 50;
      }
      rendered.push({ t, x: m.position({ id: 'cab', x: serverX, y: 0, zone: 'town', facing: 'right' }, t, 'v:').x });
    }
    const vels = rendered.slice(60).map((p, i, rows) =>
      i === 0 ? 0 : (p.x - rows[i - 1].x) / ((p.t - rows[i - 1].t) / 1000)).slice(1);
    // No doubling/halving of rendered speed from jitter or a drop.
    expect(Math.max(...vels)).toBeLessThan(7.5 * 1.35);
    expect(Math.min(...vels)).toBeGreaterThan(7.5 * .45);
  });
});
