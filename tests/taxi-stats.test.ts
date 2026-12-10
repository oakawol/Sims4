import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import { TaxiService, activeTaxiRide, type TaxiHooks } from '../shared/taxis';
import { taxiStats } from '../shared/taxi-stats';
import { building, createState, freshNeeds } from '../shared/world';
import { renderTaxi } from '../client/taxi-ui';
import { PLAY_STORE_APPS } from '../shared/play-store';
import { readFileSync } from 'node:fs';

function town(passengers = 6) {
  const state = createState(); state.minutes = 720; state.eventsEnabled = false;
  const mk = (id: string, job: string, zone: string): Actor => ({
    ...structuredClone(state.npcs.rahul), id, name: id, job, workplace: job === 'Taxi driver' ? 'garage' : '',
    zone, home: 'playerhome', ...building(zone)!.interior.spawn, needs: freshNeeds(),
    cash: 500, bank: 0, online: true, shift: [0, 1439], workdays: 7, npcRoster: undefined,
  } as Actor);
  state.npcs = Object.fromEntries([1,2,3,4,5,6].map(i => [`d${i}`, mk(`d${i}`, 'Taxi driver', 'garage')]));
  state.players = {};
  const spots = ['playerhome', 'hospital', 'cafe', 'garage', 'grocer', 'bank'];
  for (let i = 0; i < passengers; i++) {
    const zone = building(spots[i % spots.length]) ? spots[i % spots.length] : 'office';
    state.npcs[`p${i}`]! = mk(`p${i}`, 'Unemployed', zone);
  }
  const hooks: TaxiHooks = { goal: () => {}, stop: () => {}, say: () => {},
    transaction: (a, amount) => { a.cash += amount; },
    props: zone => state.furniture[zone] || building(zone)?.interior.props || [] };
  const service = new TaxiService(state, hooks);
  const tick = (mins = .5) => { state.minutes += mins; service.tick(mins); };
  return { state, service, tick };
}

describe('taxi stats + reliability', () => {
  it('mass commute: queued rides do not expire, most complete', () => {
    const { state, service, tick } = town(6);
    const dests = ['office', 'playerhome', 'bank', 'hospital', 'cafe', 'office'];
    let booked = 0;
    for (let i = 0; i < 6; i++) if (service.command(state.npcs[`p${i}`]!, { type: 'bookTaxi', destinationId: dests[i]! })?.includes('Taxi booked')) booked++;
    expect(booked).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < 2400 && state.taxiRides!.some(activeTaxiRide); i++) tick();
    const done = state.taxiRides!.filter(r => r.stage === 'completed').length;
    const failed = state.taxiRides!.filter(r => r.stage === 'failed' || r.stage === 'cancelled').length;
    expect(done).toBeGreaterThanOrEqual(Math.ceil(booked * .8));
    expect(failed).toBeLessThanOrEqual(1);
    const stats = taxiStats(state);
    expect(stats.today.rides).toBe(done);
    expect(stats.today.passengers).toBeGreaterThan(0);
    expect(stats.today.earnings).toBeGreaterThan(0);
    expect(stats.drivers.length).toBeGreaterThan(0);
    expect(stats.last7Days).toHaveLength(7);
  }, 120000);

  it('driver unavailable reassigns another taxi instead of cancelling', () => {
    const { state, service, tick } = town(1);
    expect(service.command(state.npcs.p0, { type: 'bookTaxi', destinationId: 'office' })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    const firstDriver = ride.driverId!;
    state.npcs[firstDriver].jailUntil = state.minutes + 600;
    tick();
    expect(activeTaxiRide(ride)).toBe(true);
    expect(ride.reassignments).toBeGreaterThanOrEqual(1);
    expect(ride.driverId).not.toBe(firstDriver);
  });

  it('stats UI shows today count, cancelled reasons, leaderboard, chart, live', () => {
    const { state } = town(1);
    state.taxiStats = [
      { rideId: 'a', day: 0, at: 700, passengerId: 'p0', driverId: 'd1', outcome: 'completed', fare: 100, waitMinutes: 10 },
      { rideId: 'b', day: 0, at: 710, passengerId: 'p0', driverId: 'd1', outcome: 'completed', fare: 60, waitMinutes: 20 },
      { rideId: 'c', day: 0, at: 720, passengerId: 'x', outcome: 'failed', fare: 0, waitMinutes: 30, category: 'Missed pickup' },
    ];
    const stats = taxiStats(state);
    expect(stats.today).toMatchObject({ rides: 2, passengers: 1, earnings: 160, avgFare: 80, avgWait: 15, cancelled: 1 });
    expect(stats.cancelReasons).toEqual([{ reason: 'Missed pickup', count: 1 }]);
    const html = renderTaxi(state, state.npcs.p0);
    expect(html).toContain('data-taxi-stats');
    expect(html).toContain('logon ne taxi li');
    expect(html).toContain('Missed pickup ×1');
    expect(html).toContain('Driver leaderboard');
    expect(html).toContain('Pichhle 7 din');
    expect(html).toContain('Live taxis');
  });
});

describe('Taxi app rename', () => {
  it('display name Taxi, installed id travel preserved, no destinations list', () => {
    const app = PLAY_STORE_APPS.find(a => a.id === 'travel')!;
    expect(app.name).toBe('Taxi');
    const ui = readFileSync('client/ui.ts', 'utf8');
    expect(ui).toContain("label: 'Taxi'");
    expect(ui).not.toContain('Route guide');
    expect(ui).not.toContain('<h3>Destinations</h3>');
  });
});
