import { describe, expect, it } from 'vitest';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts } from '../shared/world';
import { findPath, isOpen } from '../shared/pathfinding';
import { isSeatProp, standPoint } from '../shared/seating';
import { Simulation } from '../shared/sim';
import type { Prop, WorldState } from '../shared/types';
import {
  RAJWADA_CHAAT_CART, RAJWADA_FOUNTAIN_GATHER_POINTS, RAJWADA_GARDEN_EXIT,
  RAJWADA_GARDEN_NAME, RAJWADA_GARDEN_PROPS, RAJWADA_GARDEN_SPAWN,
  RAJWADA_GARDEN_TITLE, RAJWADA_INDOOR_PROP_KINDS, RAJWADA_LOUNGES,
  RAJWADA_PATHS, rajwadaSeatPoints,
} from '../shared/rajwada-garden';

const garden = building('rajwada')!;
const props = garden.interior.props;
const overlaps = (a: Prop, b: Prop) =>
  a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x &&
  a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;

describe('Rajwada Courtyard Garden layout', () => {
  it('is renamed and open-air: no indoor props, title matches', () => {
    expect(garden.name).toBe(RAJWADA_GARDEN_NAME);
    expect(garden.name.toUpperCase()).toBe(RAJWADA_GARDEN_TITLE);
    for (const prop of props) {
      expect(RAJWADA_INDOOR_PROP_KINDS, prop.id).not.toContain(prop.kind);
      expect(prop.id, 'no washroom architecture').not.toMatch(/:bath-/);
    }
    // The one counter is the chaat cart, not a heritage desk.
    expect(props.filter(p => p.kind === 'counter').map(p => p.id)).toEqual([RAJWADA_CHAAT_CART.propId]);
    // Sarafa keeps its indoor landmark room.
    expect(building('sarafa')!.interior.props.some(p => p.kind === 'toilet')).toBe(true);
  });

  it('has the garden furniture: balustrade, hedges, gates, fountain, lounges, cart', () => {
    const byKind = (kind: string) => props.filter(p => p.kind === kind);
    expect(byKind('wall').length).toBeGreaterThanOrEqual(8); // balustrade
    expect(byKind('hedge').length).toBe(4);
    expect(byKind('door').map(p => p.id)).toEqual(expect.arrayContaining([
      'rajwada:exit', 'rajwada:gate-north', 'rajwada:gate-west', 'rajwada:gate-east',
    ]));
    expect(byKind('fountain')).toHaveLength(1);
    expect(byKind('tree')).toHaveLength(4);
    expect(byKind('lamp')).toHaveLength(4);
    expect(byKind('bin')).toHaveLength(4);
    expect(byKind('flowerbed')).toHaveLength(4);
    expect(byKind('blanket')).toHaveLength(2);
    expect(byKind('plant').length).toBeGreaterThanOrEqual(6); // potted plants
    for (const lounge of RAJWADA_LOUNGES) {
      const prefix = `rajwada:${lounge.id}-`;
      const loungeProps = props.filter(p => p.id.startsWith(prefix));
      expect(loungeProps.filter(p => p.kind === 'sofa'), lounge.id).toHaveLength(1);
      expect(loungeProps.filter(p => p.kind === 'chair'), lounge.id).toHaveLength(2);
      expect(loungeProps.filter(p => p.kind === 'table'), lounge.id).toHaveLength(1);
      expect(loungeProps.filter(p => p.kind === 'plant'), lounge.id).toHaveLength(2);
      // Aligned: sofa and armchairs share one row, table centred in front.
      const sofa = loungeProps.find(p => p.kind === 'sofa')!;
      const table = loungeProps.find(p => p.kind === 'table')!;
      for (const chair of loungeProps.filter(p => p.kind === 'chair'))
        expect(Math.abs(chair.y - sofa.y), chair.id).toBeLessThanOrEqual(0.15);
      expect(table.x + (table.w || 1) / 2).toBeCloseTo(sofa.x + (sofa.w || 1) / 2, 5);
    }
    const cart = props.find(p => p.id === RAJWADA_CHAAT_CART.propId)!;
    expect(cart.name).toMatch(/Indori chaat cart/);
    expect(cart.x).toBeLessThan(6); // west lawn
  });

  it('has zero prop overlap and everything stays inside the footprint', () => {
    const { width, height } = garden.interior;
    for (const prop of props) {
      expect(prop.x, prop.id).toBeGreaterThanOrEqual(0);
      expect(prop.y, prop.id).toBeGreaterThanOrEqual(0);
      expect(prop.x + (prop.w || 1), prop.id).toBeLessThanOrEqual(width);
      expect(prop.y + (prop.h || 1), prop.id).toBeLessThanOrEqual(height);
    }
    const clashes: string[] = [];
    for (let i = 0; i < props.length; i++)
      for (let j = i + 1; j < props.length; j++)
        if (overlaps(props[i], props[j])) clashes.push(`${props[i].id} x ${props[j].id}`);
    expect(clashes).toEqual([]);
    // Canonical data and the building agree (loot fixture aside).
    expect(props.filter(p => p.kind !== 'loot').map(p => p.id).sort())
      .toEqual(RAJWADA_GARDEN_PROPS.map(p => p.id).sort());
  });

  it('paths, plaza, lounges, cart and exit are walkable from spawn', () => {
    expect(garden.interior.spawn).toEqual(RAJWADA_GARDEN_SPAWN);
    expect(isOpen('rajwada', RAJWADA_GARDEN_SPAWN.x, RAJWADA_GARDEN_SPAWN.y, props)).toBe(true);
    const targets = [
      { x: 12, y: 2 },   // north path / gate
      { x: 2, y: 9 },    // west path / gate
      { x: 22, y: 9 },   // east path / gate
      { x: RAJWADA_GARDEN_EXIT.x, y: 16.5 }, // south EXIT archway
      ...RAJWADA_FOUNTAIN_GATHER_POINTS,
      ...RAJWADA_LOUNGES.map(l => ({ x: l.patio.x + 0.3, y: l.patio.y + l.patio.h / 2 })), // patio entries
      RAJWADA_CHAAT_CART.vendorPoint,
      ...RAJWADA_CHAAT_CART.queuePoints,
    ];
    for (const target of targets) {
      expect(isOpen('rajwada', target.x, target.y, props), JSON.stringify(target)).toBe(true);
      expect(findPath('rajwada', RAJWADA_GARDEN_SPAWN, target, props).length,
        JSON.stringify(target)).toBeGreaterThan(0);
    }
    // Path centres are clear of solid props (fountain ring aside).
    for (const [name, path] of Object.entries(RAJWADA_PATHS)) {
      const cx = path.x + path.w / 2, cy = path.y + path.h / 2;
      const near = name === 'north' ? { x: cx, y: 3 } : name === 'south' ? { x: cx, y: 15 }
        : name === 'west' ? { x: 4, y: cy } : { x: 20, y: cy };
      expect(isOpen('rajwada', near.x, near.y, props), name).toBe(true);
    }
    // Fountain, balustrade, hedges and trees are solid.
    for (const prop of props.filter(p => ['fountain', 'wall', 'hedge', 'tree'].includes(p.kind))) {
      const cx = prop.x + (prop.w || 1) / 2, cy = prop.y + (prop.h || 1) / 2;
      if (cx >= 1 && cy >= 1 && cx <= 22 && cy <= 16.9)
        expect(isOpen('rajwada', cx, cy, props), prop.id).toBe(false);
    }
    // Picnic blankets are walkable ground cloths.
    for (const blanket of props.filter(p => p.kind === 'blanket'))
      expect(isOpen('rajwada', blanket.x + 1, blanket.y + 0.8, props), blanket.id).toBe(true);
  });

  it('every seat is sittable with an open, reachable stand point', () => {
    const seats = rajwadaSeatPoints(props);
    expect(seats.length).toBe(20); // 2 lounge sofas x3 + 4 armchairs + 4 benches (3+3+2+2)
    expect(props.filter(isSeatProp).length).toBe(10);
    for (const seat of seats) {
      const prop = props.find(p => p.id === seat.propId)!;
      const stand = standPoint(prop, seat);
      expect(isOpen('rajwada', stand.x, stand.y, props), `${seat.propId}#${seat.slot}`).toBe(true);
      expect(findPath('rajwada', RAJWADA_GARDEN_SPAWN, stand, props).length,
        `${seat.propId}#${seat.slot}`).toBeGreaterThan(0);
    }
    // Lounge seats face into the garden, benches face the plaza/lawns.
    expect(seats.filter(s => s.propId.includes('lounge-ne')).every(s => s.facing === 'down')).toBe(true);
    expect(seats.filter(s => s.propId.includes('lounge-se')).every(s => s.facing === 'up')).toBe(true);
  });

  it('player can sit on a patio sofa and a garden bench, then stand', () => {
    const sim = new Simulation(createState());
    const player = sim.addPlayer('garden-player', 'Aviral', 'male', 0x5583bc);
    for (const id of ['rajwada:lounge-ne-sofa', 'rajwada:bench-nw', 'rajwada:lounge-se-armchair-w']) {
      const seat = sim.state.furniture.rajwada.find(p => p.id === id)!;
      const stand = standPoint(seat, rajwadaSeatPoints(sim.state.furniture.rajwada)
        .find(s => s.propId === id)!);
      player.zone = 'rajwada'; player.x = stand.x; player.y = stand.y;
      expect(sim.command(player.id, { type: 'interact', propId: id }), id).toMatch(/sit on/i);
      expect(player.seatedAt).toMatchObject({ zone: 'rajwada', propId: id });
      expect(sim.command(player.id, { type: 'interact', propId: id }), id).toMatch(/stand up/i);
      expect(player.seatedAt).toBeUndefined();
      expect(isOpen('rajwada', player.x, player.y, sim.state.furniture.rajwada), id).toBe(true);
    }
    // Chaat cart interaction names the cart (buying hook is weekend work).
    const cart = sim.state.furniture.rajwada.find(p => p.id === RAJWADA_CHAAT_CART.propId)!;
    player.x = RAJWADA_CHAAT_CART.queuePoints[0].x; player.y = RAJWADA_CHAAT_CART.queuePoints[0].y;
    expect(sim.command(player.id, { type: 'interact', propId: cart.id })).toMatch(/chaat/i);
  });

  it('migrates a V13 indoor Rajwada save to the garden, keeping custom items', () => {
    const state = createState() as WorldState & { interiorLayoutVersion?: number };
    // Rebuild the old indoor room: fountain/counter/benches + washroom.
    state.furniture.rajwada = [
      { id: 'rajwada:exit', kind: 'door', name: 'Exit to street', x: 12, y: 17, w: 1, h: 1 },
      { id: 'rajwada:fountain', kind: 'fountain', name: 'Rajwada courtyard fountain', x: 10, y: 6, w: 3, h: 3 },
      { id: 'rajwada:counter', kind: 'counter', name: 'Heritage information', x: 3, y: 3, w: 3, h: 1 },
      { id: 'rajwada:bench', kind: 'sofa', name: 'Courtyard seating', x: 4, y: 11, w: 4, h: 1 },
      { id: 'rajwada:bench2', kind: 'sofa', name: 'Courtyard seating', x: 16, y: 11, w: 4, h: 1 },
      { id: 'rajwada:garden', kind: 'plant', name: 'Courtyard garden', x: 18, y: 4, w: 2, h: 2 },
      { id: 'rajwada:garden2', kind: 'plant', name: 'Courtyard garden', x: 3, y: 7, w: 2, h: 2 },
      { id: 'rajwada:toilet', kind: 'toilet', name: 'Toilet', x: 20, y: 10, w: 1, h: 1 },
      { id: 'rajwada:sink', kind: 'sink', name: 'Wash hands', x: 21.4, y: 10, w: 1, h: 1 },
      { id: 'rajwada:shower', kind: 'shower', name: 'Shower', x: 20, y: 13, w: 2, h: 2 },
      { id: 'rajwada:bath-top', kind: 'wall', name: 'Tiled washroom wall', x: 19, y: 9, w: 4, h: .35 },
      { id: 'rajwada:bath-outer', kind: 'wall', name: 'Tiled washroom wall', x: 22.65, y: 9, w: .35, h: 7 },
      { id: 'rajwada:bath-bottom', kind: 'wall', name: 'Tiled washroom wall', x: 19, y: 15.65, w: 4, h: .35 },
      { id: 'rajwada:bath-side', kind: 'wall', name: 'Tiled washroom wall', x: 19, y: 9, w: .35, h: 2.3 },
      { id: 'rajwada:bath-side-lower', kind: 'wall', name: 'Tiled washroom wall', x: 19, y: 13.5, w: .35, h: 2.5 },
      { id: 'rajwada:bath-door', kind: 'door', name: 'Washroom doorway', x: 19, y: 11.3, w: .35, h: 2.2 },
      { id: 'rajwada:underworld-loot', kind: 'loot', name: 'Small valuables stash', x: 2.7, y: 6.7, w: .6, h: .6 },
      { id: 'bought-plant', kind: 'plant', name: 'My plant', x: 14, y: 14, w: 1, h: 1 },
    ];
    state.interiorLayoutVersion = 13;
    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    const migrated = state.furniture.rajwada;
    expect(migrated.some(p => RAJWADA_INDOOR_PROP_KINDS.includes(p.kind as never))).toBe(false);
    expect(migrated.some(p => p.id === 'rajwada:chaat-cart')).toBe(true);
    expect(migrated.some(p => p.id === 'rajwada:lounge-ne-sofa')).toBe(true);
    expect(migrated.some(p => p.id === 'rajwada:underworld-loot')).toBe(true);
    expect(migrated.some(p => p.id === 'bought-plant')).toBe(true);
    expect(isOpen('rajwada', RAJWADA_GARDEN_SPAWN.x, RAJWADA_GARDEN_SPAWN.y, migrated)).toBe(true);
  });
});
