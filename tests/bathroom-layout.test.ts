import { describe, expect, it } from 'vitest';
import { findPath, isOpen, lineOfSight } from '../shared/pathfinding';
import { createState, INTERIOR_LAYOUT_VERSION, migrateLayouts, TOWN } from '../shared/world';
import type { Prop, WorldState } from '../shared/types';
import { flatZones, isApartmentBuilding } from '../shared/flats';

describe('enclosed washrooms', () => {
  it('encloses all washrooms on every side with exactly one walkable doorway', () => {
    for (const building of TOWN.buildings) {
      if (building.id === 'rajwada') continue; // open-air courtyard garden: no indoor washroom
      const props = building.interior.props;
      if (building.id === 'community_aid') {
        // Dormitory washrooms use wash-* fixtures, audited in interiors-homes.
        expect(props.filter(p => p.kind === 'toilet').length).toBeGreaterThanOrEqual(2);
        expect(props.filter(p => p.kind === 'shower').length).toBeGreaterThanOrEqual(2);
        continue;
      }
      if (isApartmentBuilding(building.id)) {
        // Each flat has its own enclosed bathroom (audited in
        // apartment-flats.test.ts); no shared washroom remains.
        expect(props.filter(p => p.kind === 'toilet').length, building.id)
          .toBe(flatZones(building.id).length);
        expect(props.some(p => p.id === `${building.id}:bath-top`), building.id).toBe(false);
        continue;
      }
      const top = props.find(p => p.id === `${building.id}:bath-top`)!;
      const door = props.find(p => p.id === `${building.id}:bath-door`)!;
      expect(top, building.id).toBeTruthy();
      expect(door?.kind, building.id).toBe('door');
      expect(door.h, building.id).toBeGreaterThanOrEqual(1.8);
      expect(props.filter(p => p.id.startsWith(`${building.id}:bath-`) && p.kind === 'wall'), building.id).toHaveLength(5);
      const innerX = door.x + .16, outerX = top.x < 10 ? top.x + .16 : top.x + 3.82;
      for (let t = .5; t < 3.8; t += .3) {
        expect(isOpen(building.id, top.x+t, top.y+.16, props), `${building.id} top wall`).toBe(false);
        expect(isOpen(building.id, top.x+t, top.y+6.82, props), `${building.id} bottom wall`).toBe(false);
      }
      for (let t = .6; t < 6.8; t += .3) {
        expect(isOpen(building.id, outerX, top.y+t, props), `${building.id} outside wall`).toBe(false);
        // Collision padding leaves at least a 1.8 tile clear section in the gap.
        if (t < 2 || t > 4.5) expect(isOpen(building.id, innerX, top.y+t, props), `${building.id} inside wall`).toBe(false);
      }
      const doorway = { x: innerX, y: door.y + (door.h || 0)/2 };
      expect(isOpen(building.id, doorway.x, doorway.y, props), `${building.id} doorway`).toBe(true);
      expect(findPath(building.id, building.interior.spawn, doorway, props).length, `${building.id} doorway access`).toBeGreaterThan(0);
      const inside = { x: top.x + 2.5, y: top.y + 3.4 };
      expect(findPath(building.id, building.interior.spawn, inside, props).length, `${building.id} inside access`).toBeGreaterThan(0);
      const left = { x: door.x-.75, y: top.y+3.4 }, right = { x: door.x+1, y: top.y+3.4 };
      expect(lineOfSight(building.id, left, right, props), `${building.id} opening is unobstructed`).toBe(true);
    }
  });

  it('upgrades V4 partial bathroom walls while preserving moved household furniture', () => {
    const state = createState() as WorldState & { interiorLayoutVersion?: number };
    state.interiorLayoutVersion = 4;
    const id = 'playerhome';
    // V4 shared-room Aangan: one bathroom, beds in one room, a moved
    // desk and a bought plant.
    const desk: Prop = { id: `${id}:desk`, kind: 'desk', name: 'Home laptop', x: 12, y: 7, w: 2, h: 1, rotation: 180 };
    const custom: Prop = { id: 'bought-plant-829', kind: 'plant', name: 'My houseplant', x: 13, y: 14, w: 1, h: 1 };
    state.furniture[id] = [
      { id: `${id}:bed1`, kind: 'bed', name: 'Your bed', x: 3, y: 3, w: 2, h: 3, bedReservedFor: 'players' },
      { id: `${id}:bath-top`, kind: 'wall', name: 'Washroom partition', x: 19, y: 9, w: 4, h: .35 },
      { id: `${id}:bath-side`, kind: 'wall', name: 'Washroom partition', x: 19, y: 9, w: .35, h: 4 },
      { id: `${id}:toilet`, kind: 'toilet', name: 'Toilet', x: 20, y: 10, w: 1, h: 1 },
      desk, custom,
    ];
    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    // Separate flats with enclosed bathrooms replace the shared washroom.
    const props = state.furniture[id];
    expect(props.filter(p => p.kind === 'toilet').length).toBe(flatZones(id).length);
    expect(props.some(p => /flat101-bath-door/.test(p.id) && p.kind === 'door')).toBe(true);
    // Moved/bought items survive, relocated into the player's Flat 101.
    const flat101 = flatZones(id)[0];
    for (const itemId of [desk.id, custom.id]) {
      const item = props.find(p => p.id === itemId)!;
      expect(item, itemId).toBeTruthy();
      expect(item.x).toBeGreaterThanOrEqual(flat101.x);
      expect(item.x).toBeLessThan(flat101.x + flat101.w);
      expect(item.y).toBeGreaterThanOrEqual(flat101.y);
      expect(item.y).toBeLessThan(flat101.y + flat101.h);
    }
    expect(props.find(p => p.id === desk.id)?.rotation).toBe(180);
    const after = JSON.stringify(state);
    expect(migrateLayouts(state)).toBe(false);
    expect(JSON.stringify(state)).toBe(after);
  });

  it('relocates the untouched mandir/masjid office counter out of the washroom doorway in existing saves', () => {
    const state = createState() as WorldState & { interiorLayoutVersion?: number };
    state.interiorLayoutVersion = INTERIOR_LAYOUT_VERSION;
    for (const id of ['mandir', 'masjid']) {
      const counter = state.furniture[id].find(p => p.id === `${id}:counter`)!;
      counter.x = 16; counter.y = 12;
      const plant = state.furniture[id].find(p => p.id === `${id}:plant2`)!;
      plant.x = 21; plant.y = 13;
    }
    expect(migrateLayouts(state)).toBe(true);
    for (const id of ['mandir', 'masjid']) {
      const props = state.furniture[id];
      expect(props.find(p => p.id === `${id}:counter`)).toMatchObject({ x: 14, y: 12 });
      expect(props.find(p => p.id === `${id}:plant2`)).toMatchObject({ x: 17, y: 15 });
      expect(isOpen(id, 19.16, 12.4, props), `${id} doorway`).toBe(true);
    }
    expect(migrateLayouts(state)).toBe(false);
  });
});
