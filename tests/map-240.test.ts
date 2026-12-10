import { describe, expect, it } from 'vitest';
import { findPath, insideBuildingFootprint, isOpen } from '../shared/pathfinding';
import { Simulation } from '../shared/sim';
import { building, createState, migrateTownLayout, TOWN, TOWN_LAYOUT_VERSION } from '../shared/world';

describe('240x180 spaced masterplan', () => {
  it('is 240x180 tiles (3840x2880px, inside the 4096 WebGL ceiling)', () => {
    expect(TOWN.width).toBe(240);
    expect(TOWN.height).toBe(180);
    expect(TOWN.width * 16).toBeLessThanOrEqual(4096);
    expect(TOWN.height * 16).toBeLessThanOrEqual(4096);
    for (const road of TOWN.roads) expect(road.width).toBe(4);
  });

  it('keeps every building footprint non-overlapping with 6+ tile breathing room', () => {
    for (const a of TOWN.buildings) {
      expect(a.x).toBeGreaterThanOrEqual(2);
      expect(a.y).toBeGreaterThanOrEqual(2);
      expect(a.x + a.w).toBeLessThanOrEqual(TOWN.width - 2);
      expect(a.y + a.h).toBeLessThanOrEqual(TOWN.height - 2);
      for (const b of TOWN.buildings) {
        if (b.id <= a.id) continue;
        const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
        const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
        expect(Math.max(gapX, gapY), `${a.id} vs ${b.id}`).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it('places districts in their masterplan zones', () => {
    const inZone = (id: string, x0: number, x1: number, y0: number, y1: number) => {
      const b = building(id)!;
      expect(b.x, id).toBeGreaterThanOrEqual(x0);
      expect(b.x + b.w, id).toBeLessThanOrEqual(x1);
      expect(b.y, id).toBeGreaterThanOrEqual(y0);
      expect(b.y + b.h, id).toBeLessThanOrEqual(y1);
    };
    for (const id of ['rajwada', 'sarafa', 'poha', 'mandir', 'masjid', 'cafe']) inZone(id, 75, 155, 55, 115);
    for (const id of ['hospital', 'firestation', 'police', 'election_bhavan', 'community_aid', 'mayor_house']) inZone(id, 60, 175, 10, 48);
    for (const id of ['nightclub', 'pub', 'garage', 'showroom', 'petrol', 'bank', 'office', 'gunshop']) inZone(id, 162, 228, 52, 124);
    for (const id of ['multiplex', 'school', 'college']) inZone(id, 140, 230, 124, 172);
  });

  it('connects every building door and bus stop by road/footpath', () => {
    for (const b of TOWN.buildings) {
      expect(isOpen('town', b.door.x, b.door.y), `${b.id} door open`).toBe(true);
      expect(findPath('town', b.door, { x: 87, y: 76 }).length, `${b.id} route`).toBeGreaterThan(0);
    }
    for (const stop of TOWN.busStops) {
      expect(insideBuildingFootprint(stop), stop.id).toBe(false);
      expect(findPath('town', stop, { x: 87, y: 76 }).length, stop.id).toBeGreaterThan(0);
    }
  });

  it('migrates a legacy save: actors/vehicles out of footprints, layoutVersion stamped', () => {
    const state = createState();
    delete state.layoutVersion;
    const npc = Object.values(state.npcs)[0];
    Object.assign(npc, { zone: 'town', x: building('hospital')!.x + 3, y: building('hospital')!.y + 3, vehicle: undefined });
    state.players.p1 = { ...npc, id: 'p1', zone: 'town', x: 300, y: 300, home: 'playerhome' } as any;
    const vehicle = state.vehicles[0];
    Object.assign(vehicle, { zone: 'town', x: building('cafe')!.x + 2, y: building('cafe')!.y + 2 });
    expect(migrateTownLayout(state)).toBe(true);
    expect(state.layoutVersion).toBe(TOWN_LAYOUT_VERSION);
    expect(TOWN_LAYOUT_VERSION).toBe(2);
    for (const actor of [npc, state.players.p1]) {
      expect(insideBuildingFootprint(actor)).toBe(false);
      expect(actor.x).toBeGreaterThan(0);
      expect(actor.x).toBeLessThan(TOWN.width);
      expect(actor.y).toBeLessThan(TOWN.height);
    }
    expect(insideBuildingFootprint(vehicle)).toBe(false);
    expect(migrateTownLayout(state)).toBe(false);
  });

  it('fresh simulation starts stamped at layout v2 with nobody on a roof', () => {
    const sim = new Simulation();
    expect(sim.state.layoutVersion).toBe(2);
    for (const actor of Object.values(sim.state.npcs))
      if (actor.zone === 'town') expect(insideBuildingFootprint(actor), actor.id).toBe(false);
    for (const vehicle of sim.state.vehicles)
      expect(insideBuildingFootprint(vehicle), vehicle.id).toBe(false);
  });
});
