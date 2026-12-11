import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';
import { assignedBed } from '../shared/beds';
import { commuteChoice } from '../shared/transport';
import { taxiDriverCoverage, TAXI_FLEET, TAXI_TIER_IDS } from '../shared/taxis';
import { IBUS_FARE, IBUS_HEADWAY_MINUTES, ibusStops, nextIbusDeparture } from '../shared/ibus';
import {
  buildingZone, criticalActor, fullSimActor, tickTown450, town450Stats,
  TOWN450_MAX, TOWN450_MIN,
} from '../shared/town450';
import { aiEligibleNpcIds } from '../shared/ai-quota';
import { laneIndexForVehicle, laneOffsetForVehicle, laneOffsetPoint } from '../shared/vehicle-traffic';
import { MOVEMENT_PACKET_MAX_BYTES } from '../shared/movement-sync';

describe('Phase 3: 450 NPC town', () => {
  it('seeds ~450 named Indian residents with family, dual income and students', () => {
    const s = new Simulation();
    const stats = town450Stats(s.state);
    expect(stats.population).toBeGreaterThanOrEqual(TOWN450_MIN);
    expect(stats.population).toBeLessThanOrEqual(TOWN450_MAX);
    expect(stats.population).toBe(450);
    const names = Object.values(s.state.npcs).map(a => a.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every(name => name.trim().split(/\s+/).length >= 2)).toBe(true);
    // 75% family households, >=70% married dual income.
    expect(stats.familyShare).toBeGreaterThanOrEqual(0.75);
    expect(stats.marriedCouples).toBeGreaterThan(80);
    expect(stats.dualIncomeShare).toBeGreaterThanOrEqual(0.70);
    // ~50 school (5-17) and ~50 college (18-22).
    expect(stats.school).toBeGreaterThanOrEqual(45);
    expect(stats.school).toBeLessThanOrEqual(55);
    expect(stats.college).toBeGreaterThanOrEqual(45);
    expect(stats.college).toBeLessThanOrEqual(55);
    const schoolAged = Object.values(s.state.npcs)
      .filter(a => a.job === 'School student' && (a.age ?? 0) >= 5 && (a.age ?? 99) <= 17);
    const collegeAged = Object.values(s.state.npcs)
      .filter(a => a.job === 'College student' && (a.age ?? 0) >= 18 && (a.age ?? 99) <= 22);
    expect(schoolAged.length).toBeGreaterThanOrEqual(45);
    expect(collegeAged.length).toBeGreaterThanOrEqual(45);
    // Established services are not inflated: police stay 20, riders 15-20.
    expect(Object.values(s.state.npcs).filter(a => a.job === 'Police officer')).toHaveLength(20);
    expect(stats.deliveryRiders).toBeGreaterThanOrEqual(15);
    expect(stats.deliveryRiders).toBeLessThanOrEqual(20);
  });

  it('everyone has a bed, couples share the assigned bed, beds cover residents', () => {
    const s = new Simulation();
    const npcs = Object.values(s.state.npcs);
    for (const a of npcs) {
      expect(assignedBed(a, s.state.furniture[a.home] || [], npcs), a.id).toBeTruthy();
    }
    const byHome = new Map<string, typeof npcs>();
    for (const a of npcs) byHome.set(a.home, [...(byHome.get(a.home) || []), a]);
    for (const [home, residents] of byHome) {
      const beds = (s.state.furniture[home] || []).filter(p => p.kind === 'bed').length;
      expect(beds, home).toBeGreaterThanOrEqual(residents.length);
    }
    const stats = town450Stats(s.state);
    expect(stats.bedCapacity).toBeGreaterThanOrEqual(stats.population);
  });

  it('vehicles for 55-65% of working adults; taxi fleet 20-25 with tiers, 24/7', () => {
    const s = new Simulation();
    const stats = town450Stats(s.state);
    expect(stats.vehicleOwnership).toBeGreaterThanOrEqual(0.55);
    expect(stats.vehicleOwnership).toBeLessThanOrEqual(0.65);
    expect(stats.taxiFleet).toBeGreaterThanOrEqual(20);
    expect(stats.taxiFleet).toBeLessThanOrEqual(25);
    expect(TAXI_FLEET.length).toBe(stats.taxiFleet);
    for (const tier of TAXI_TIER_IDS) {
      expect(TAXI_FLEET.some(spec => spec.tier === tier), tier).toBe(true);
    }
    expect(stats.taxiDrivers).toBeGreaterThanOrEqual(15);
    // 24/7: at every sampled hour at least 6 drivers are on duty/on call.
    for (let hour = 0; hour < 24; hour += 2) {
      s.state.minutes = hour * 60;
      const coverage = taxiDriverCoverage(s.state);
      expect(coverage.duty.length, `hour ${hour}`).toBeGreaterThanOrEqual(6);
    }
  });

  it('East travel is own > taxi > iBus with zero walking; centre walks last', () => {
    const s = new Simulation();
    expect(buildingZone('office')).toBe('east');
    const worker = Object.values(s.state.npcs).find(a =>
      a.id.startsWith('town450_') && !s.state.vehicles.some(v => v.ownerId === a.id && !v.companyId))!;
    worker.zone = worker.home;
    worker.cash = 2000; worker.bank = 0;
    expect(commuteChoice(s.state, worker, 'office', 90)).toBe('taxi');
    worker.cash = 20;
    expect(commuteChoice(s.state, worker, 'office', 90)).toBe('ibus');
    worker.cash = 0;
    expect(commuteChoice(s.state, worker, 'office', 90)).toBe('ibus');
    // Own vehicle beats both.
    s.state.vehicles.push({
      id: 'test-own-vehicle', kind: 'scooter', name: 'Test scooter', x: 30, y: 60,
      zone: 'town', color: 0x123456, facing: 'right', fuel: 90, health: 100, ownerId: worker.id,
    });
    expect(commuteChoice(s.state, worker, 'office', 90)).toBe('own-vehicle');
    // Centre: taxi for long trips, walk only as last resort.
    const centre = Object.values(s.state.npcs).find(a =>
      a.id.startsWith('town450_') && a.id !== worker.id
      && !s.state.vehicles.some(v => v.ownerId === a.id && !v.companyId))!;
    centre.zone = 'cafe'; centre.cash = 2000; centre.bank = 0;
    expect(buildingZone('cafe')).toBe('center');
    expect(commuteChoice(s.state, centre, 'hospital', 40)).toBe('taxi');
    centre.cash = 10;
    expect(commuteChoice(s.state, centre, 'hospital', 40)).toBe('walk');
    expect(commuteChoice(s.state, centre, 'hospital', 5)).toBe('walk');
  });

  it('iBus is ₹15 every 15 minutes with east stops and a real fleet', () => {
    const s = new Simulation();
    expect(IBUS_FARE).toBe(15);
    expect(IBUS_HEADWAY_MINUTES).toBe(15);
    expect(nextIbusDeparture(0)).toBe(0);
    expect(nextIbusDeparture(7)).toBe(15);
    expect(nextIbusDeparture(16)).toBe(30);
    const stops = ibusStops();
    expect(stops.some(stop => stop.buildingId === 'office')).toBe(true);
    expect(stops.filter(stop => (building(stop.buildingId)?.door.x || 0) >= 170).length)
      .toBeGreaterThanOrEqual(8);
    const buses = s.state.vehicles.filter(v => v.kind === 'ibus');
    expect(buses.length).toBe(4);
    expect(Object.values(s.state.npcs).filter(a => a.job === 'iBus driver').length)
      .toBeGreaterThanOrEqual(4);
    // The retired city bus stays retired.
    expect(s.state.vehicles.some(v => v.kind === 'bus')).toBe(false);
  });

  it('lane discipline: two lanes each way, slow traffic outer', () => {
    expect(laneIndexForVehicle({ kind: 'scooter' })).toBe(0);
    expect(laneIndexForVehicle({ kind: 'ibus' })).toBe(0);
    expect(laneIndexForVehicle({ kind: 'sedan' })).toBe(1);
    expect(laneOffsetForVehicle({ kind: 'auto' }))
      .toBeGreaterThan(laneOffsetForVehicle({ kind: 'suv' }));
    const from = { x: 80, y: 58 }, to = { x: 120, y: 58 };
    const eastSlow = laneOffsetPoint(from, to, laneOffsetForVehicle({ kind: 'scooter' }));
    const eastFast = laneOffsetPoint(from, to, laneOffsetForVehicle({ kind: 'sedan' }));
    const westSlow = laneOffsetPoint(to, from, laneOffsetForVehicle({ kind: 'scooter' }));
    const westFast = laneOffsetPoint(to, from, laneOffsetForVehicle({ kind: 'sedan' }));
    const lines = new Set([eastSlow.y, eastFast.y, westSlow.y, westFast.y].map(y => y.toFixed(2)));
    expect(lines.size).toBe(4);
  });

  it('perf tiering: full within 35 tiles/same building, AI within 25 or DM/DilSe', () => {
    const s = new Simulation();
    const player = {
      id: 'player-test', zone: 'town', x: 100, y: 90, online: true,
    } as never;
    const near = { id: 'near', zone: 'town', x: 120, y: 90 } as never;
    const far = { id: 'far', zone: 'town', x: 200, y: 90 } as never;
    expect(fullSimActor(near, [player])).toBe(true);
    expect(fullSimActor(far, [player])).toBe(false);
    const indoorPlayer = { id: 'p2', zone: 'cafe', x: 10, y: 10, online: true } as never;
    const sameBuilding = { id: 'sb', zone: 'cafe', x: 2, y: 2 } as never;
    expect(fullSimActor(sameBuilding, [indoorPlayer])).toBe(true);
    expect(MOVEMENT_PACKET_MAX_BYTES).toBe(12000);
    // AI eligibility: proximity, Gram DM and DilSe all count; far alone does not.
    const state = s.state as never as Parameters<typeof aiEligibleNpcIds>[0];
    const anyNpc = Object.values(s.state.npcs)[0];
    const farNpc = Object.values(s.state.npcs)[1];
    s.state.players['player-test'] = {
      ...anyNpc, id: 'player-test', zone: 'town', x: anyNpc.x, y: anyNpc.y, online: true,
    } as never;
    anyNpc.zone = 'town';
    farNpc.zone = 'town'; farNpc.x = anyNpc.x + 150; farNpc.y = anyNpc.y;
    let eligible = aiEligibleNpcIds(state);
    expect(eligible.has(anyNpc.id)).toBe(true);
    expect(eligible.has(farNpc.id)).toBe(false);
    s.state.indoreGram ||= { posts: [], stories: [], lastNpcPostAt: 0, lastNpcStoryAt: 0 };
    s.state.indoreGram.dms = [{
      id: 'dm-test', fromId: 'player-test', toId: farNpc.id, text: 'hi',
      at: s.state.minutes, seen: false, aiPending: true,
    }];
    eligible = aiEligibleNpcIds(state);
    expect(eligible.has(farNpc.id)).toBe(true);
    expect(criticalActor(s.state, Object.values(s.state.npcs)
      .find(a => a.job === 'Police officer')!)).toBe(true);
  });

  it('birth/population stability: cap respected, replacement below the band', () => {
    const s = new Simulation();
    // Seeding is idempotent across save/reload: no duplicate town.
    const reloaded = new Simulation(structuredClone(s.state));
    expect(Object.keys(reloaded.state.npcs)).toHaveLength(450);
    // Drop below the band: a newcomer family arrives (beds permitting),
    // and repeated daily ticks walk the town back toward the band.
    const ids = Object.keys(s.state.npcs).filter(id => id.startsWith('town450_resident'));
    for (const id of ids.slice(0, 40)) delete s.state.npcs[id];
    expect(Object.keys(s.state.npcs).length).toBeLessThan(TOWN450_MIN);
    let arrived = 0;
    for (let day = 1; day <= 20; day++) {
      s.state.minutes = day * 1440 + 600;
      if (tickTown450(s.state)) arrived++;
      expect(Object.keys(s.state.npcs).length).toBeLessThanOrEqual(TOWN450_MAX);
    }
    expect(arrived).toBeGreaterThan(0);
    expect(Object.keys(s.state.npcs).length).toBeGreaterThanOrEqual(TOWN450_MIN);
    const stats = town450Stats(s.state);
    expect(stats.bedCapacity).toBeGreaterThanOrEqual(stats.population);
  });

  it('ticks a fresh 450 town without errors', () => {
    const s = new Simulation();
    s.state.minutes = 600;
    for (let i = 0; i < 60; i++) s.tick(1);
    expect(Object.keys(s.state.npcs).length).toBeGreaterThanOrEqual(TOWN450_MIN);
    expect(Object.keys(s.state.npcs).length).toBeLessThanOrEqual(TOWN450_MAX);
  });
});
