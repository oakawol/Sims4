import { describe, expect, it } from 'vitest';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts } from '../shared/world';
import { findPath, isOpen, standAt } from '../shared/pathfinding';
import { seatSlots, standPoint } from '../shared/seating';
import { seatFacing } from '../shared/nightlife';
import type { Prop, WorldState } from '../shared/types';

type SavedState = WorldState & { interiorLayoutVersion?: number };
const IDS = ['cafe', 'poha', 'bar', 'pub', 'nightclub', 'sarafa'] as const; // rajwada is now the open-air garden, covered by rajwada-garden.test.ts
const room = (id: string) => building(id)!;
const props = (id: string) => room(id).interior.props;
const centre = (prop: Prop) => ({ x: prop.x + (prop.w || 1) / 2, y: prop.y + (prop.h || 1) / 2 });
const overlaps = (a: Prop, b: Prop) =>
  a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;
const byKind = (id: string, kind: string) => props(id).filter(prop => prop.kind === kind);
const names = (id: string) => props(id).map(prop => prop.name).join(' | ');

describe('food and nightlife interiors (group B)', () => {
  it('every room is in bounds, uniquely identified and free of overlapping props', () => {
    for (const id of IDS) {
      const { width, height, spawn } = room(id).interior;
      const list = props(id);
      expect(new Set(list.map(prop => prop.id)).size, id).toBe(list.length);
      for (const prop of list) {
        expect(prop.x, `${id} ${prop.id} x`).toBeGreaterThanOrEqual(0);
        expect(prop.y, `${id} ${prop.id} y`).toBeGreaterThanOrEqual(0);
        expect(prop.x + (prop.w || 1), `${id} ${prop.id} right`).toBeLessThanOrEqual(width);
        expect(prop.y + (prop.h || 1), `${id} ${prop.id} bottom`).toBeLessThanOrEqual(height);
        expect(prop.name.trim(), `${id} ${prop.id} label`).not.toBe('');
      }
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        // Washroom wall segments meet at the corners by construction.
        if (a.kind === 'wall' && b.kind === 'wall' && a.id.includes(':bath-') && b.id.includes(':bath-')) continue;
        expect(overlaps(a, b), `${id}: ${a.id} overlaps ${b.id}`).toBe(false);
      }
      // Spawn is open floor with a clear walk to the exit door.
      expect(isOpen(id, spawn.x, spawn.y, list), `${id} spawn`).toBe(true);
      const exit = list.find(prop => prop.id === `${id}:exit`)!;
      expect(exit?.kind, `${id} exit`).toBe('door');
      expect(findPath(id, spawn, { x: exit.x + .5, y: exit.y - .5 }, list).length, `${id} exit path`).toBeGreaterThan(0);
    }
  });

  it('every chair is usable, reachable and faces its table or counter', () => {
    for (const id of IDS) {
      const list = props(id), spawn = room(id).interior.spawn;
      for (const chair of byKind(id, 'chair')) {
        const point = centre(chair);
        expect(isOpen(id, point.x, point.y, list), `${chair.id} seat point`).toBe(true);
        expect(findPath(id, spawn, point, list).length, `${chair.id} path`).toBeGreaterThan(0);
        // Facing must point at the nearest table/counter (lounge chairs in
        // the club face the dance floor, checked by their rotation below).
        const facing = seatFacing(chair, list);
        const anchors = list.filter(prop => ['table', 'counter', 'dancefloor'].includes(prop.kind));
        const rectDist = (prop: Prop) => Math.hypot(
          Math.max(prop.x - point.x, 0, point.x - prop.x - (prop.w || 1)),
          Math.max(prop.y - point.y, 0, point.y - prop.y - (prop.h || 1)));
        const anchor = anchors.sort((a, b) => rectDist(a) - rectDist(b))[0];
        const dx = Math.min(Math.max(point.x, anchor.x), anchor.x + (anchor.w || 1)) - point.x;
        const dy = Math.min(Math.max(point.y, anchor.y), anchor.y + (anchor.h || 1)) - point.y;
        const expected = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        expect(facing, `${chair.id} faces ${anchor.id}`).toBe(expected);
      }
      for (const sofa of byKind(id, 'sofa')) {
        const slots = seatSlots(sofa, list);
        expect(slots.length, sofa.id).toBe(Math.max(1, Math.round(sofa.w || 1)));
        for (const slot of slots) {
          const stand = standPoint(sofa, slot);
          expect(isOpen(id, stand.x, stand.y, list), `${sofa.id} slot ${slot.slot} stand`).toBe(true);
          expect(findPath(id, spawn, stand, list).length, `${sofa.id} slot ${slot.slot} path`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('counters and work stations can be reached from the customer and staff sides', () => {
    for (const id of IDS) {
      const list = props(id), spawn = room(id).interior.spawn;
      for (const prop of list.filter(p => ['counter', 'stove', 'espresso', 'fridge', 'shelf', 'desk', 'dj', 'sign', 'fountain'].includes(p.kind))) {
        const sides = [
          { x: centre(prop).x, y: prop.y - .8 }, { x: centre(prop).x, y: prop.y + (prop.h || 1) + .8 },
          { x: prop.x - .8, y: centre(prop).y }, { x: prop.x + (prop.w || 1) + .8, y: centre(prop).y },
        ];
        const reachable = sides.filter(side => isOpen(id, side.x, side.y, list) && findPath(id, spawn, side, list).length > 0);
        expect(reachable.length, `${prop.id} reachable side`).toBeGreaterThan(0);
      }
    }
    // Staff stand behind the north counter; customers order in front of it.
    for (const id of ['poha', 'bar', 'pub', 'nightclub']) {
      const counter = byKind(id, 'counter')[0];
      const behind = { x: counter.x + 1, y: counter.y - .8 };
      const front = { x: counter.x + 1, y: counter.y + (counter.h || 1) + .8 };
      expect(isOpen(id, behind.x, behind.y, props(id)), `${id} staff side`).toBe(true);
      expect(findPath(id, room(id).interior.spawn, behind, props(id)).length, `${id} staff path`).toBeGreaterThan(0);
      expect(isOpen(id, front.x, front.y, props(id)), `${id} customer side`).toBe(true);
    }
  });

  it('every washroom has a toilet and basin inside, through a clear doorway', () => {
    for (const id of IDS) {
      const list = props(id), spawn = room(id).interior.spawn;
      const top = list.find(prop => prop.id === `${id}:bath-top`)!;
      const door = list.find(prop => prop.id === `${id}:bath-door`)!;
      expect(top, id).toBeTruthy();
      expect(door?.kind, id).toBe('door');
      const inside = (prop: Prop) => prop.x >= top.x && prop.x + (prop.w || 1) <= top.x + 4.01
        && prop.y >= top.y && prop.y + (prop.h || 1) <= top.y + 7.01;
      expect(byKind(id, 'toilet').some(inside), `${id} toilet inside washroom`).toBe(true);
      expect(byKind(id, 'sink').some(inside), `${id} basin inside washroom`).toBe(true);
      const doorway = { x: door.x + .16, y: door.y + (door.h || 1) / 2 };
      expect(isOpen(id, doorway.x, doorway.y, list), `${id} doorway clear`).toBe(true);
      expect(findPath(id, spawn, doorway, list).length, `${id} doorway path`).toBeGreaterThan(0);
      for (const fixture of list.filter(prop => ['toilet', 'sink', 'shower'].includes(prop.kind) && inside(prop))) {
        const stand = standAt(id, { x: fixture.x, y: fixture.y + (fixture.h || 1) + .7 }, list);
        expect(findPath(id, spawn, stand, list).length, `${fixture.id} stand path`).toBeGreaterThan(0);
      }
    }
  });

  it('each venue has its own template, sign and essentials', () => {
    // Aangan: kitchen stations are individually labelled, menu board up.
    expect(names('cafe')).toContain('Aangan menu board');
    expect(byKind('cafe', 'stove').map(p => p.name)).toEqual(['Tawa and curry station', 'Dosa and idli station', 'Rice and biryani station']);
    expect(byKind('cafe', 'table')).toHaveLength(9);
    expect(byKind('cafe', 'chair')).toHaveLength(36);

    // Joshi is a poha/jalebi/chai room with craft shelves, not a kirana.
    expect(names('poha')).not.toMatch(/Kirana|Staples and grains|Household essentials|Pack customer groceries/);
    expect(names('poha')).toMatch(/Poha kadhai/);
    expect(names('poha')).toMatch(/Jalebi kadhai/);
    expect(names('poha')).toMatch(/Chai station/);
    expect(names('poha')).toMatch(/Poha and jalebi pickup counter/);
    expect(names('poha')).toMatch(/Craft goods/);
    expect(byKind('poha', 'chair')).toHaveLength(12);

    // Sarafa hall has a stage and food stall; nothing Rajwada inside it.
    expect(names('sarafa')).not.toMatch(/Rajwada|Heritage|fountain/i);
    expect(names('sarafa')).toMatch(/Community hall stage/);
    expect(names('sarafa')).toMatch(/Night food stall counter/);
    expect(names('sarafa')).toMatch(/Hall booking desk/);
    expect(byKind('sarafa', 'fountain')).toHaveLength(0);

    // Rajwada is the open-air Courtyard Garden (no indoor washroom/heritage desk).
    expect(names('rajwada')).toMatch(/Rajwada courtyard fountain/);
    expect(names('rajwada')).toMatch(/Rajwada Courtyard Garden sign/);

    // Bar, pub and club are three different rooms with their own signs.
    const layout = (id: string) => props(id).map(p => `${p.kind}:${p.name}:${p.x},${p.y}`).join(';');
    expect(layout('bar')).not.toBe(layout('pub'));
    expect(names('bar')).toMatch(/Sarafa Social cocktail counter/);
    expect(names('pub')).toMatch(/Nagar Taproom beer counter/);
    expect(names('pub')).toMatch(/Beer taps/);
    expect(names('pub')).toMatch(/Communal taproom table/);
    expect(names('nightclub')).toMatch(/Pulse club bar counter/);
    expect(byKind('nightclub', 'dancefloor')).toHaveLength(1);
    expect(byKind('nightclub', 'dj')).toHaveLength(1);
    // The dance floor itself is clear of furniture.
    const floor = byKind('nightclub', 'dancefloor')[0];
    for (const prop of props('nightclub').filter(p => p.id !== floor.id && p.kind !== 'loot')) {
      expect(overlaps(floor, prop), `dancefloor vs ${prop.id}`).toBe(false);
    }
    // Seated capacity covers the nightlife visitor cap (18 / 18 / 28).
    const seats = (id: string) => byKind(id, 'chair').length
      + byKind(id, 'sofa').reduce((sum, sofa) => sum + Math.round(sofa.w || 1), 0);
    expect(seats('bar')).toBeGreaterThanOrEqual(18);
    expect(seats('pub')).toBeGreaterThanOrEqual(18);
    expect(seats('nightclub')).toBeGreaterThanOrEqual(28);
  });

  it('chair rotation facing and stand-up step agree with the chair art', () => {
    const east: Prop = { id: 'x:east', kind: 'chair', name: 'East seat', x: 5.3, y: 4.6, w: .8, h: .8, rotation: 90 };
    const west: Prop = { id: 'x:west', kind: 'chair', name: 'West seat', x: 1.7, y: 4.6, w: .8, h: .8, rotation: 270 };
    const table: Prop = { id: 'x:table', kind: 'table', name: 'Table', x: 3, y: 4, w: 2, h: 2 };
    expect(seatSlots(east, [east, table])[0].facing).toBe('left');
    expect(seatSlots(west, [west, table])[0].facing).toBe('right');
    // Standing up steps away from the table, not into it.
    expect(standPoint(east, seatSlots(east, [east, table])[0]).x).toBeGreaterThan(east.x);
    expect(standPoint(west, seatSlots(west, [west, table])[0]).x).toBeLessThan(west.x);
    const sofa: Prop = { id: 'x:sofa', kind: 'sofa', name: 'Sofa', x: 3, y: 4, w: 3, h: 1 };
    expect(standPoint(sofa, seatSlots(sofa, [sofa])[0]).y).toBeGreaterThan(sofa.y + 1);
  });

  it('V13 saves swap the old rooms for V14 while keeping custom furniture', () => {
    const state = createState() as SavedState;
    state.interiorLayoutVersion = 13;
    // Untouched V13 generated props that must disappear or be replaced.
    state.furniture.poha = [
      { id: 'poha:counter', kind: 'counter', name: 'Kirana checkout', x: 4, y: 10, w: 7, h: 1 },
      { id: 'poha:shelf0', kind: 'shelf', name: 'Staples and grains', x: 4, y: 5, w: 3, h: 1 },
      { id: 'poha:workbench', kind: 'workbench', name: 'Pack customer groceries', x: 15, y: 10, w: 3, h: 1 },
    ];
    state.furniture.sarafa = [
      { id: 'sarafa:fountain', kind: 'fountain', name: 'Rajwada courtyard fountain', x: 10, y: 6, w: 3, h: 3 },
      { id: 'sarafa:bench2', kind: 'sofa', name: 'Courtyard seating', x: 16, y: 11, w: 4, h: 1 },
    ];
    state.furniture.bar = [
      { id: 'bar:counter', kind: 'counter', name: 'Drinks and service counter', x: 3, y: 4, w: 12, h: 1 },
      { id: 'bar:sofa', kind: 'sofa', name: 'Lounge seating', x: 17, y: 8, w: 4, h: 1 },
      { id: 'bar:chair6', kind: 'chair', name: 'Table seat', x: 18.5, y: 7.7, w: .8, h: .8 },
    ];
    // Custom items: a bought plant, a moved chair, a renamed counter.
    const bought: Prop = { id: 'bought-plant-1', kind: 'plant', name: 'My plant', x: 2, y: 16, w: 1, h: 1 };
    const moved: Prop = { id: 'pub:chair1', kind: 'chair', name: 'Table seat', x: 2, y: 12, w: .8, h: .8, rotation: 90 };
    state.furniture.pub = [...structuredClone(props('pub')).filter(p => p.id !== 'pub:chair1'), moved, bought];
    const cafeCounter = state.furniture.cafe.find(p => p.id === 'cafe:counter2')!;
    cafeCounter.name = 'My renamed counter';
    const untouchedRooms = structuredClone(state.furniture);
    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    expect(state.furniture.poha.map(p => p.name).join(' ')).not.toMatch(/Kirana|Staples|Pack customer/);
    expect(state.furniture.poha.some(p => p.name === 'Poha kadhai')).toBe(true);
    expect(state.furniture.sarafa.some(p => p.kind === 'fountain')).toBe(false);
    expect(state.furniture.sarafa.some(p => p.name === 'Community hall stage')).toBe(true);
    expect(state.furniture.bar.find(p => p.id === 'bar:sofa')).toMatchObject({ x: 3, y: 14.5 });
    expect(state.furniture.bar.some(p => p.id === 'bar:washbasin')).toBe(true);
    expect(state.furniture.pub.find(p => p.id === moved.id)).toEqual(moved);
    expect(state.furniture.pub.find(p => p.id === bought.id)).toEqual(bought);
    expect(state.furniture.cafe.find(p => p.id === 'cafe:counter2')?.name).toBe('My renamed counter');
    expect(state.furniture.cafe.some(p => p.id === 'cafe:sign')).toBe(true);
    // Rooms outside group B are untouched, and migration is idempotent.
    for (const id of Object.keys(untouchedRooms)) {
      if (!IDS.includes(id as typeof IDS[number])) expect(state.furniture[id], id).toEqual(untouchedRooms[id]);
    }
    const saved = JSON.stringify(state);
    expect(migrateLayouts(state)).toBe(false);
    expect(JSON.stringify(state)).toBe(saved);
  });
});
