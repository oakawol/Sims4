import { describe, expect, it } from 'vitest';
import { grassBlockDecor, grassBlocks } from '../shared/grass-blocks';
import { BUILDING_LABEL_ANCHORS, ROAD_NAME_LABELS, TOWN, TOWN_DISTRICTS } from '../shared/world';

const REQUIRED_ROADS = ['MG Road', 'AB Road', 'Rajwada Marg', 'Sarafa Lane',
  'Bhawarkuan Main Rd', 'Palasia Link Rd', 'Residency Road', 'Station Road'];
const REQUIRED_DISTRICTS = ['NORTH CIVIC ENCLAVE', 'RAJWADA HERITAGE CORE', 'EAST COMMERCIAL STRIP',
  'EDUCATION & MULTIPLEX CAMPUS', 'WEST RESIDENTIAL COLONY', 'SOUTH GARDEN SUBURB'];

const overlaps = (a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

describe('full-map named roads', () => {
  it('names every 240x180 avenue, including all required roads', () => {
    expect(TOWN.roads).toHaveLength(13);
    for (const road of TOWN.roads) {
      expect(road.id, JSON.stringify(road.points)).toBeTruthy();
      expect(road.name).toBeTruthy();
      expect(road.width).toBe(4);
    }
    expect(new Set(TOWN.roads.map(r => r.id)).size).toBe(TOWN.roads.length);
    expect(new Set(TOWN.roads.map(r => r.name)).size).toBe(TOWN.roads.length);
    for (const name of REQUIRED_ROADS) expect(TOWN.roads.some(r => r.name === name), name).toBe(true);
    // Avenue geometry unchanged: 7 horizontal + 6 vertical centrelines.
    const horizontal = TOWN.roads.filter(r => r.points[0].y === r.points[1].y).map(r => r.points[0].y);
    const vertical = TOWN.roads.filter(r => r.points[0].x === r.points[1].x).map(r => r.points[0].x);
    expect(horizontal.sort((a, b) => a - b)).toEqual([28, 52, 76, 102, 128, 154, 172]);
    expect(vertical.sort((a, b) => a - b)).toEqual([34, 68, 102, 136, 170, 206]);
  });

  it('gives every road label anchors on its centreline, clear of junctions', () => {
    for (const road of TOWN.roads) {
      expect(road.labelAnchors!.length, road.name).toBeGreaterThanOrEqual(3);
      const horizontal = road.points[0].y === road.points[1].y;
      for (const anchor of road.labelAnchors!) {
        if (horizontal) { expect(anchor.y).toBe(road.points[0].y); expect(anchor.angle).toBe(0); }
        else { expect(anchor.x).toBe(road.points[0].x); expect(anchor.angle).toBe(-90); }
        expect(anchor.x).toBeGreaterThan(0); expect(anchor.x).toBeLessThan(TOWN.width);
        expect(anchor.y).toBeGreaterThan(0); expect(anchor.y).toBeLessThan(TOWN.height);
        // Not on top of a crossing avenue.
        for (const other of TOWN.roads) {
          if (other === road) continue;
          const otherHorizontal = other.points[0].y === other.points[1].y;
          if (otherHorizontal === horizontal) continue;
          const crossing = horizontal ? Math.abs(anchor.x - other.points[0].x) : Math.abs(anchor.y - other.points[0].y);
          expect(crossing, `${road.name} anchor vs ${other.name}`).toBeGreaterThan(4);
        }
      }
    }
    expect(ROAD_NAME_LABELS).toHaveLength(TOWN.roads.reduce((n, r) => n + r.labelAnchors!.length, 0));
    for (const name of REQUIRED_ROADS) expect(ROAD_NAME_LABELS.some(l => l.name === name), name).toBe(true);
  });
});

describe('full-map district watermarks', () => {
  it('exports all six districts on TOWN and TOWN_DISTRICTS, inside the map', () => {
    expect(TOWN.districts).toBe(TOWN_DISTRICTS);
    expect(TOWN_DISTRICTS.map(d => d.name)).toEqual(REQUIRED_DISTRICTS);
    expect(new Set(TOWN_DISTRICTS.map(d => d.id)).size).toBe(6);
    for (const district of TOWN_DISTRICTS) {
      expect(district.x).toBeGreaterThanOrEqual(0);
      expect(district.y).toBeGreaterThanOrEqual(0);
      expect(district.x + district.w).toBeLessThanOrEqual(TOWN.width);
      expect(district.y + district.h).toBeLessThanOrEqual(TOWN.height);
      expect(district.label.x).toBeGreaterThan(district.x);
      expect(district.label.x).toBeLessThan(district.x + district.w);
      expect(district.label.y).toBeGreaterThan(district.y);
      expect(district.label.y).toBeLessThan(district.y + district.h);
      expect(district.alpha).toBeGreaterThan(0);
      expect(district.alpha).toBeLessThan(.5);
    }
  });

  it('places each district over its own buildings', () => {
    const contains = (districtName: string, buildingId: string) => {
      const d = TOWN_DISTRICTS.find(v => v.name === districtName)!;
      const b = TOWN.buildings.find(v => v.id === buildingId)!;
      expect(b.x + b.w / 2, `${buildingId} in ${districtName}`).toBeGreaterThanOrEqual(d.x);
      expect(b.x + b.w / 2).toBeLessThanOrEqual(d.x + d.w);
      expect(b.y + b.h / 2).toBeGreaterThanOrEqual(d.y);
      expect(b.y + b.h / 2).toBeLessThanOrEqual(d.y + d.h);
    };
    contains('NORTH CIVIC ENCLAVE', 'hospital');
    contains('NORTH CIVIC ENCLAVE', 'police');
    contains('RAJWADA HERITAGE CORE', 'rajwada');
    contains('RAJWADA HERITAGE CORE', 'mandir');
    contains('EAST COMMERCIAL STRIP', 'office');
    contains('EAST COMMERCIAL STRIP', 'garage');
    contains('EDUCATION & MULTIPLEX CAMPUS', 'school');
    contains('EDUCATION & MULTIPLEX CAMPUS', 'multiplex');
    contains('WEST RESIDENTIAL COLONY', 'playerhome');
    contains('SOUTH GARDEN SUBURB', 'home_shop');
  });
});

describe('building label anchors', () => {
  it('gives every building a label anchor inside its footprint', () => {
    expect(Object.keys(BUILDING_LABEL_ANCHORS)).toHaveLength(TOWN.buildings.length);
    for (const building of TOWN.buildings) {
      const anchor = building.labelAnchor!;
      expect(anchor, building.id).toBeTruthy();
      expect(BUILDING_LABEL_ANCHORS[building.id]).toEqual(anchor);
      expect(anchor.x).toBeGreaterThanOrEqual(building.x);
      expect(anchor.x).toBeLessThanOrEqual(building.x + building.w);
      expect(anchor.y).toBeGreaterThanOrEqual(building.y);
      expect(anchor.y).toBeLessThanOrEqual(building.y + building.h);
    }
  });
});

describe('grass-block enrichment', () => {
  it('is deterministic and covers every decor kind', () => {
    const decor = grassBlockDecor();
    expect(grassBlockDecor()).toBe(decor);
    expect(grassBlocks().length).toBeGreaterThan(40);
    for (const kind of ['pocket-park', 'footpath', 'bench', 'flowerbed', 'lamp', 'tree', 'parking-bay'])
      expect(decor.filter(d => d.kind === kind).length, kind).toBeGreaterThanOrEqual(10);
  });

  it('never overlaps buildings, doors, roads or footpaths', () => {
    for (const item of grassBlockDecor()) {
      expect(item.x).toBeGreaterThanOrEqual(1);
      expect(item.y).toBeGreaterThanOrEqual(1);
      expect(item.x + item.w).toBeLessThanOrEqual(TOWN.width - 1);
      expect(item.y + item.h).toBeLessThanOrEqual(TOWN.height - 1);
      for (const building of TOWN.buildings) {
        // Footprint plus door/entrance margin stays clear.
        expect(overlaps(item, { x: building.x - 2, y: building.y - 2, w: building.w + 4, h: building.h + 5 }),
          `${item.kind} vs ${building.id}`).toBe(false);
      }
      for (const road of TOWN.roads) {
        const [a, b] = road.points, half = road.width / 2 + 1;
        const strip = a.y === b.y
          ? { x: 0, y: a.y - half, w: TOWN.width, h: half * 2 }
          : { x: a.x - half, y: 0, w: half * 2, h: TOWN.height };
        expect(overlaps(item, strip), `${item.kind} vs ${road.name}`).toBe(false);
      }
    }
  });
});
