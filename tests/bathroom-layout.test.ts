import { describe, expect, it } from 'vitest';
import { findPath, isOpen, lineOfSight } from '../shared/pathfinding';
import { createState, INTERIOR_LAYOUT_VERSION, migrateLayouts, TOWN } from '../shared/world';
import type { Prop, WorldState } from '../shared/types';

describe('enclosed washrooms', () => {
  it('encloses all 32 washrooms on every side with exactly one walkable doorway', () => {
    for (const building of TOWN.buildings) {
      const props = building.interior.props;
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
    state.furniture[id] = state.furniture[id].filter(p => !p.id.startsWith(`${id}:bath-`));
    state.furniture[id].push(
      { id: `${id}:bath-top`, kind:'wall', name:'Washroom partition', x:19, y:9, w:4, h:.35 },
      { id: `${id}:bath-side`, kind:'wall', name:'Washroom partition', x:19, y:9, w:.35, h:4 },
    );
    const desk = state.furniture[id].find(p => p.id === `${id}:desk`)!;
    desk.x = 12; desk.y = 7; desk.rotation = 180;
    const custom: Prop = { id:'bought-plant-829', kind:'plant', name:'My houseplant', x:13, y:14, w:1, h:1 };
    state.furniture[id].push(custom);
    const expectedDesk = structuredClone(desk);
    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    expect(state.furniture[id].find(p => p.id === `${id}:bath-bottom`)?.kind).toBe('wall');
    expect(state.furniture[id].find(p => p.id === `${id}:bath-door`)?.kind).toBe('door');
    expect(state.furniture[id].find(p => p.id === desk.id)).toEqual(expectedDesk);
    expect(state.furniture[id].find(p => p.id === custom.id)).toEqual(custom);
    const after = JSON.stringify(state);
    expect(migrateLayouts(state)).toBe(false);
    expect(JSON.stringify(state)).toBe(after);
  });
});
