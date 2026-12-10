import { describe, expect, it } from 'vitest';
import { TOWN } from '../shared/world';
import {
  BUILDING_PRESET_IDS, buildingPreset, buildingVisualBounds,
  nightLightAnchors, visualHeightTiles,
} from '../client/building-sprites';

describe('building exterior presets', () => {
  it('every building maps to a distinct bespoke preset', () => {
    const signatures = new Set<string>();
    for (const b of TOWN.buildings) {
      expect(BUILDING_PRESET_IDS, b.id).toContain(b.id);
      const p = buildingPreset(b);
      expect(p.id).toBe(b.id);
      const sig = [p.style, p.stories, p.wall, p.roof, p.accent].join('/');
      expect(signatures.has(sig), `${b.id} signature ${sig}`).toBe(false);
      signatures.add(sig);
    }
    expect(signatures.size).toBe(TOWN.buildings.length);
  });

  it('apartments/towers are tall, houses stay low-rise', () => {
    const byId = Object.fromEntries(TOWN.buildings.map(b => [b.id, b]));
    for (const id of ['playerhome', 'home_market', 'home_garden', 'home_lake', 'office', 'hospital', 'college', 'multiplex']) {
      const p = buildingPreset(byId[id]);
      expect(p.stories, id).toBeGreaterThanOrEqual(3);
      expect(p.tall, id).toBe(true);
    }
    for (const id of ['home_police', 'home_elite', 'home_river', 'home_courier', 'mayor_house']) {
      const p = buildingPreset(byId[id]);
      expect(p.stories, id).toBeLessThanOrEqual(2);
      expect(p.tall, id).toBe(false);
    }
    const apartment = visualHeightTiles(buildingPreset(byId.playerhome));
    const house = visualHeightTiles(buildingPreset(byId.home_police));
    expect(apartment).toBeGreaterThan(house * 1.6);
  });

  it('visual bounds keep footprints intact and stay on the map', () => {
    for (const b of TOWN.buildings) {
      const v = buildingVisualBounds(b);
      expect(v.x).toBe(b.x);
      expect(v.w).toBe(b.w);
      expect(v.y).toBeLessThanOrEqual(b.y);
      expect(v.y).toBeGreaterThanOrEqual(0);
      expect(v.y + v.h).toBeCloseTo(b.y + b.h);
      expect(nightLightAnchors(b).length, b.id).toBeGreaterThan(1);
    }
  });

  it('no building footprint overlaps a road carriageway', () => {
    for (const b of TOWN.buildings) {
      for (const road of TOWN.roads) {
        const [a, c] = road.points;
        const half = road.width / 2;
        if (a.y === c.y) // horizontal avenue
          expect(b.y + b.h <= a.y - half || b.y >= a.y + half, `${b.id} vs ${road.id}`).toBe(true);
        else
          expect(b.x + b.w <= a.x - half || b.x >= a.x + half, `${b.id} vs ${road.id}`).toBe(true);
      }
    }
    // Visual aprons that used to cross roads now set back clear of them:
    // Mayor driveway ends y=49.6 (avenue 52, edge 50), petrol forecourt
    // ends y=125.9 (avenue 128, edge 126), police apron ends y=25.75
    // (avenue 28, edge 26) — asserted via footprint + apron budgets.
    const mayor = TOWN.buildings.find(b => b.id === 'mayor_house')!;
    expect(mayor.y + mayor.h + 58 / 16).toBeLessThan(50);
    const petrol = TOWN.buildings.find(b => b.id === 'petrol')!;
    expect(petrol.y + petrol.h + 30 / 16).toBeLessThan(126);
    const police = TOWN.buildings.find(b => b.id === 'police')!;
    expect(police.y + police.h + 60 / 16).toBeLessThan(26);
  });

  it('bus stops sit right of the gate, clear of the doorway path', () => {
    for (const stop of TOWN.busStops) {
      const b = TOWN.buildings.find(v => v.id === stop.buildingId)!;
      expect(stop.x - b.door.x, stop.id).toBeGreaterThanOrEqual(4);
      expect(Math.abs(stop.x - b.door.x), stop.id).toBeGreaterThan(3);
    }
  });
});
