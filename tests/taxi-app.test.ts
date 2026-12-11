import { describe, expect, it } from 'vitest';
import type { Actor, WorldSnapshot } from '../shared/types';
import {
  TAXI_TIERS, TaxiService, activeTaxiRide, getActiveTaxiTracking, settleTaxiFare,
  taxiDriverCoverage, taxiQuote, type TaxiHooks,
} from '../shared/taxis';
import { building, createState, freshNeeds } from '../shared/world';
import { Simulation } from '../shared/sim';
import { createSnapshot } from '../server/snapshot';

/** One rested driver at Patel Motors + one player passenger, noon. */
function fixture() {
  const state = createState(); state.minutes = 720; state.eventsEnabled = false;
  const driver: Actor = { ...structuredClone(state.npcs.rahul), id: 'taxi-app-driver', name: 'App Driver',
    job: 'Taxi driver', workplace: 'garage', zone: 'garage', ...building('garage')!.interior.spawn,
    needs: freshNeeds(), shift: [360, 1320], workdays: 7, npcRoster: undefined, cash: 500, bank: 1000 };
  const passenger: Actor = { ...structuredClone(state.npcs.ananya), id: 'passenger', name: 'Passenger',
    job: 'Unemployed', workplace: '', zone: 'playerhome', home: 'playerhome',
    ...building('playerhome')!.interior.spawn, needs: freshNeeds(), cash: 5000, bank: 5000, online: true };
  state.npcs = { [driver.id]: driver }; state.players = { [passenger.id]: passenger };
  const hooks: TaxiHooks = { goal: () => {}, stop: () => {}, say: () => {},
    transaction: (actor, amount, reason) => { actor.cash += amount; state.ledger.push({ at: state.minutes, actor: actor.id, amount, reason }); },
    settleFare: (fare, ride) => { settleTaxiFare(state, fare, ride); },
    props: zone => state.furniture[zone] || building(zone)?.interior.props || [] };
  const service = new TaxiService(state, hooks);
  const tick = () => { state.minutes += .25; service.tick(.25); };
  return { state, service, driver, passenger, tick };
}

describe('taxi app backend: tiers + OTP', () => {
  it('scales the fare by tier and stores tier/otp on the ride', () => {
    const { state, service, passenger } = fixture();
    const mini = taxiQuote(state, passenger, 'office');
    expect(mini).toMatchObject({ ready: true, tier: 'mini', multiplier: 1 });
    for (const [tier, multiplier] of [['bike', .65], ['auto', .85], ['premier', 1.45]] as const) {
      const quote = taxiQuote(state, passenger, 'office', tier);
      expect(quote.ready, tier).toBe(true);
      expect(quote.tier).toBe(tier);
      expect(quote.multiplier).toBe(multiplier);
      expect(quote.fare).toBe(Math.ceil(mini.fare * multiplier));
      expect(TAXI_TIERS[tier].multiplier).toBe(multiplier);
    }
    expect(taxiQuote(state, passenger, 'office', 'helicopter').ready).toBe(false);
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'office', tier: 'helicopter' }))
      .toContain('valid taxi tier');
    expect(state.taxiRides).toHaveLength(0);

    const premier = taxiQuote(state, passenger, 'office', 'premier');
    const message = service.command(passenger, { type: 'bookTaxi', destinationId: 'office', tier: 'premier' })!;
    expect(message).toContain('Taxi booked (Premier)');
    const ride = state.taxiRides![0];
    expect(ride.tier).toBe('premier');
    expect(ride.fare).toBe(premier.fare);
    expect(ride.paidCash + ride.paidBank).toBe(ride.fare);
    expect(ride.otp).toMatch(/^\d{4}$/);
    expect(message).toContain(`OTP ${ride.otp}`);
  });

  it('tier fare is ceil(displayed Mini fare x multiplier), even under surge', () => {
    // QA regression: cold-day surge (x1.05) playerhome -> office showed
    // Mini ₹96 but Premier ₹139, though ceil(96 x 1.45) = ₹140. The
    // multiplier was applied to the unrounded surged base fare.
    const { passenger } = fixture();
    const state = createState(); state.minutes = 2 * 1440 + 720; // day 2, heat surge x1.1 (season weather)
    state.players = { [passenger.id]: passenger };
    const mini = taxiQuote(state, passenger, 'office');
    expect(mini).toMatchObject({ ready: true, fare: 101 });
    expect(taxiQuote(state, passenger, 'office', 'premier').fare).toBe(147);
    // Premier derives from displayed (surged) Mini; Bike/Auto are open
    // vehicles with no cab surge, so they derive from the unsurged base.
    expect(taxiQuote(state, passenger, 'office', 'bike').fare).toBe(60);
    expect(taxiQuote(state, passenger, 'office', 'auto').fare).toBe(78);
  });

  it('defaults NPC bookings to mini with an OTP (existing behaviour kept)', () => {
    const { state, service, passenger } = fixture();
    const npc: Actor = { ...structuredClone(passenger), id: 'npc-passenger', online: undefined };
    state.npcs[npc.id] = npc;
    expect(service.command(npc, { type: 'bookTaxi', destinationId: 'office' })).toContain('Taxi booked (Mini)');
    const ride = state.taxiRides![0];
    expect(ride.tier).toBe('mini');
    expect(ride.otp).toMatch(/^\d{4}$/);
  });

  it('enforces the OTP only when the client sends one', () => {
    const { state, service, passenger, tick } = fixture();
    service.command(passenger, { type: 'bookTaxi', destinationId: 'office', tier: 'auto' });
    const ride = state.taxiRides![0];
    Object.assign(passenger, { zone: 'town', x: ride.pickup.x, y: ride.pickup.y });
    for (let i = 0; i < 2000 && ride.stage !== 'waiting_pickup'; i++) tick();
    expect(ride.stage).toBe('waiting_pickup');
    const wrong = ride.otp === '0000' ? '1111' : '0000';
    expect(service.command(passenger, { type: 'taxiBoard', otp: wrong })).toContain('Wrong OTP');
    expect(ride.boardedAt).toBeUndefined();
    expect(service.command(passenger, { type: 'taxiBoard', otp: ride.otp })).toContain('On board');
  });
});

describe('taxi app backend: 24/7 duty coverage', () => {
  it('keeps at least 3 drivers on call/duty at every minute of the week', () => {
    const sim = new Simulation();
    for (let at = 0; at < 7 * 1440; at += 15) {
      const coverage = taxiDriverCoverage(sim.state, at);
      expect(coverage.onCall.length, `onCall at ${at}`).toBeGreaterThanOrEqual(3);
      expect(coverage.duty.length, `duty at ${at}`).toBeGreaterThanOrEqual(3);
    }
    // 03:17 deep night: a night-owl driver is in the duty pool.
    const night = taxiDriverCoverage(sim.state, 197);
    expect(night.duty.some(id => night.nightOwls.includes(id))).toBe(true);
    expect(night.nightOwls).toEqual(expect.arrayContaining(['taxi_night1', 'aangan_taxi']));
  }, 60000);

  it('assigns a driver instantly at 03:17 instead of instant unavailable', () => {
    const sim = new Simulation();
    sim.state.eventsEnabled = false; sim.state.speed = 1;
    const player = sim.addPlayer('night-owl-passenger', 'Night Passenger', 'female');
    sim.state.minutes = 197; // 03:17, day 0
    player.cash = 5000; player.bank = 5000; player.needs = freshNeeds();
    const tillBefore = sim.state.stock.garage.cash || 0;
    const cafeTillBefore = sim.state.stock.cafe?.cash || 0;
    Object.assign(player, { zone: 'cafe', ...building('cafe')!.interior.spawn });
    const message = sim.command(player.id, { type: 'bookTaxi', destinationId: 'office', tier: 'bike' })!;
    expect(message).toContain('Taxi booked (Bike)');
    const ride = sim.state.taxiRides!.find(r => r.passengerId === player.id)!;
    // No queued "driver unavailable" instant: a real driver + cab now.
    expect(ride.stage).not.toBe('queued');
    expect(ride.driverId).toBeDefined();
    expect(ride.vehicleId).toBeDefined();
    expect(ride.tier).toBe('bike');
    expect(ride.otp).toMatch(/^\d{4}$/);
    // Reservation is escrow: no till is credited until completion.
    expect(sim.state.stock.garage.cash || 0).toBe(tillBefore);
    expect(sim.state.stock.cafe?.cash || 0).toBe(cafeTillBefore);
    expect(Object.values(sim.state.businessRevenue || {}).reduce((a: number, b) => a + Number(b), 0)).toBe(0);
    // Snapshot telemetry carries the assigned taxi/driver coordinates.
    const tracking = getActiveTaxiTracking(sim.state, player.id)!;
    expect(tracking.driverId).toBe(ride.driverId);
    expect(tracking.driverX).toBeTypeOf('number');
    expect(tracking.vehicleX).toBeTypeOf('number');
    expect(tracking.otp).toBe(ride.otp);
    expect(tracking.driversOnDuty).toBeGreaterThanOrEqual(3);
  }, 60000);
});

describe('taxi app backend: duty lock + payout + nudge', () => {
  it('driver does not sleep/cancel mid-ride when shift ends and needs come due', () => {
    const { state, service, driver, passenger, tick } = fixture();
    service.command(passenger, { type: 'bookTaxi', destinationId: 'office' });
    const ride = state.taxiRides![0];
    expect(ride.driverId).toBe(driver.id);
    Object.assign(passenger, { zone: 'town', x: ride.pickup.x, y: ride.pickup.y });
    for (let i = 0; i < 2000 && ride.stage !== 'waiting_pickup'; i++) tick();
    expect(service.command(passenger, { type: 'taxiBoard', otp: ride.otp })).toContain('On board');
    // Shift over, rest window, urgent rest need, even set to Sleeping:
    // the ride must keep its driver and keep moving.
    driver.shift = [0, 60]; driver.npcRoster = Array(7).fill(null);
    driver.urgentNeed = { kind: 'rest', startedAt: state.minutes };
    driver.activity = 'Sleeping'; driver.needs.energy = 5;
    const before = { x: driver.x, y: driver.y };
    for (let i = 0; i < 40; i++) tick();
    expect(activeTaxiRide(ride)).toBe(true);
    expect(ride.driverId).toBe(driver.id);
    expect(driver.activity).not.toBe('Sleeping');
    expect(Math.hypot(driver.x - before.x, driver.y - before.y)).toBeGreaterThan(0);
  });

  it('pays the driver 70% on completion, 30% till, exactly once', () => {
    const { state, service, driver, passenger, tick } = fixture();
    service.command(passenger, { type: 'bookTaxi', destinationId: 'office', tier: 'premier' });
    const ride = state.taxiRides![0];
    Object.assign(passenger, { zone: 'town', x: ride.pickup.x, y: ride.pickup.y });
    const driverBank = driver.bank, till = state.stock.garage.cash || 0;
    for (let i = 0; i < 4000 && ride.stage !== 'waiting_pickup'; i++) tick();
    expect(service.command(passenger, { type: 'taxiBoard', otp: ride.otp })).toContain('On board');
    for (let i = 0; i < 4000 && ride.stage !== 'completed'; i++) tick();
    expect(ride.stage).toBe('completed');
    const driverShare = Math.round(ride.fare * .7), companyShare = ride.fare - driverShare;
    expect(ride.driverShare).toBe(driverShare);
    expect(ride.companyShare).toBe(companyShare);
    const driverTax = Math.round(driverShare * (state.communityAid?.salaryTaxRate ?? .05));
    expect(driver.bank).toBe(driverBank + driverShare - driverTax);
    expect(state.stock.garage.cash).toBe(till + companyShare);
    expect(state.ledger.some(l => l.actor === driver.id && l.amount === driverShare - driverTax
      && /Taxi fare earnings \(70% driver share/.test(l.reason))).toBe(true);
    expect(state.ledger.some(l => l.actor === 'garage' && l.amount === companyShare
      && /Taxi fare company share/.test(l.reason))).toBe(true);
    // Settling again (reload/retry) pays nobody twice.
    expect(settleTaxiFare(state, ride.fare, ride)).toEqual({ driverShare, companyShare });
    expect(driver.bank).toBe(driverBank + driverShare - driverTax);
    expect(state.stock.garage.cash).toBe(till + companyShare);
  });

  it('nudge pings the driver with a cooldown and re-dispatches a queued ride', () => {
    const { state, service, driver, passenger } = fixture();
    service.command(passenger, { type: 'bookTaxi', destinationId: 'office' });
    const ride = state.taxiRides![0];
    expect(service.command(passenger, { type: 'taxiNudge' })).toContain(driver.name);
    expect(ride.nudgeCount).toBe(1);
    expect(service.command(passenger, { type: 'taxiNudge' })).toContain('abhi ping kiya tha');
    state.minutes += 3;
    expect(service.command(passenger, { type: 'taxiNudge' })).toContain('ping bhej diya');
    expect(ride.nudgeCount).toBe(2);
  });
});

describe('taxi app backend: snapshot telemetry', () => {
  it('always carries active taxi/driver coords and redacts other OTPs', () => {
    const { state, service, passenger } = fixture();
    const other: Actor = { ...structuredClone(passenger), id: 'other-player', name: 'Other' };
    state.players[other.id] = other;
    service.command(passenger, { type: 'bookTaxi', destinationId: 'office', tier: 'auto' });
    const ride = state.taxiRides![0];
    const vehicle = state.vehicles.find(v => v.id === ride.vehicleId)!;
    const ai: WorldSnapshot['ai'] = { enabled: false, queued: 0, models: [] };

    const mine = createSnapshot(state, passenger.id, ai).state;
    expect(mine.taxiTracking).toMatchObject({
      rideId: ride.id, tier: 'auto', otp: ride.otp, driverId: ride.driverId,
      vehicleId: vehicle.id, vehicleX: Math.round(vehicle.x * 100) / 100,
      pickupX: Math.round(ride.pickup.x * 100) / 100,
    });
    expect(mine.taxiTracking!.driverX).toBeTypeOf('number');
    expect(mine.taxiTracking!.driverY).toBeTypeOf('number');
    expect(mine.taxiRides![0].otp).toBe(ride.otp);

    const theirs = createSnapshot(state, other.id, ai).state;
    expect(theirs.taxiTracking).toBeUndefined();
    expect(theirs.taxiRides![0].otp).toBeUndefined();
    expect(theirs.taxiRides![0].paidCash).toBe(0);
  });
});
