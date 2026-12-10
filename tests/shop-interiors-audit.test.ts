import { describe, expect, it } from 'vitest';
import { findPath, isOpen, standAt } from '../shared/pathfinding';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts } from '../shared/world';
import { FENCE_POINT } from '../shared/underworld';
import { Simulation } from '../shared/sim';
import type { Prop, WorldState } from '../shared/types';

const SHOPS = ['grocer', 'pharmacy', 'tailor', 'gunshop', 'showroom', 'bank', 'petrol', 'garage'] as const;
const EXPECTED: Record<string, { name: string; essentials: string[] }> = {
  grocer: { name: 'Gupta Kirana', essentials: ['counter', 'shelf0', 'shelf1', 'shelf2', 'fridge', 'desk', 'desk-chair', 'workbench', 'bench'] },
  pharmacy: { name: 'Sehat Pharmacy', essentials: ['counter', 'shelf0', 'shelf1', 'shelf2', 'fridge', 'desk', 'desk-chair', 'workbench', 'bench'] },
  tailor: { name: 'Rang Tailors', essentials: ['counter', 'shelf0', 'shelf1', 'shelf2', 'desk', 'desk-chair', 'workbench', 'chair', 'underworld-fence', 'underworld-exit'] },
  gunshop: { name: 'Malwa Sporting Arms', essentials: ['counter', 'shelf0', 'shelf1', 'shelf2', 'desk', 'desk-chair', 'workbench', 'bench'] },
  showroom: { name: 'Nagar Auto & Bike Showroom', essentials: ['counter', 'desk', 'desk-chair', 'chair1', 'chair2', 'brochure-table'] },
  bank: { name: 'Nagar Bank & ATM', essentials: ['counter', 'desk', 'desk2', 'chair1', 'chair2', 'records', 'workbench', 'vault', 'atm', 'bench'] },
  petrol: { name: 'Indore Petrol Pump', essentials: ['counter', 'desk', 'chair', 'shelf0', 'shelf1', 'workbench', 'locker', 'price-board', 'bench'] },
  garage: { name: 'Patel Motors', essentials: ['counter', 'desk', 'workbench', 'workbench2', 'workbench3', 'workbench4', 'shelf', 'locker', 'vehicle', 'bench'] },
};
const overlaps = (a: Prop, b: Prop) =>
  Math.min(a.x + (a.w || 1), b.x + (b.w || 1)) - Math.max(a.x, b.x) > .01 &&
  Math.min(a.y + (a.h || 1), b.y + (b.h || 1)) - Math.max(a.y, b.y) > .01;

describe('shop interiors group C', () => {
  it('keeps every shop correctly named, in bounds, non-overlapping and reachable', () => {
    for (const id of SHOPS) {
      const room = building(id)!, props = room.interior.props;
      expect(room.name, id).toBe(EXPECTED[id].name);
      for (const suffix of EXPECTED[id].essentials)
        expect(props.some(p => p.id === `${id}:${suffix}`), `${id}:${suffix}`).toBe(true);
      // Bathroom in every shop, reached through its doorway.
      for (const kind of ['toilet', 'sink', 'shower'])
        expect(props.some(p => p.kind === kind), `${id} ${kind}`).toBe(true);
      const bathDoor = props.find(p => p.id === `${id}:bath-door`)!;
      expect(findPath(id, room.interior.spawn, { x: bathDoor.x + .16, y: bathDoor.y + (bathDoor.h || 0) / 2 }, props).length, `${id} washroom`).toBeGreaterThan(0);
      // Spawn and exit aisle clear.
      expect(isOpen(id, room.interior.spawn.x, room.interior.spawn.y, props), `${id} spawn`).toBe(true);
      expect(findPath(id, room.interior.spawn, { x: 12, y: 16.8 }, props).length, `${id} exit`).toBeGreaterThan(0);
      for (const prop of props) {
        expect(prop.x, prop.id).toBeGreaterThanOrEqual(0);
        expect(prop.y, prop.id).toBeGreaterThanOrEqual(0);
        expect(prop.x + (prop.w || 1), prop.id).toBeLessThanOrEqual(room.interior.width);
        expect(prop.y + (prop.h || 1), prop.id).toBeLessThanOrEqual(room.interior.height);
      }
      const solid = props.filter(p => !['door', 'loot', 'secretGate'].includes(p.kind));
      for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
        if (solid[i].kind === 'wall' && solid[j].kind === 'wall') continue; // joined corners
        expect(overlaps(solid[i], solid[j]), `${solid[i].id} overlaps ${solid[j].id}`).toBe(false);
      }
      // Every functional prop has a reachable standing spot beside it.
      for (const prop of props.filter(p => !['door', 'wall', 'plant'].includes(p.kind))) {
        const origin = id === 'tailor' && ['fence', 'secretGate'].includes(prop.kind) ? FENCE_POINT : room.interior.spawn;
        const approach = standAt(id, { x: prop.x, y: prop.kind === 'secretGate' ? prop.y : prop.y + (prop.h || 1) + .3 }, props);
        expect(findPath(id, origin, approach, props).length, `${prop.id} approach`).toBeGreaterThan(0);
      }
      // Counter: customers stand south, staff stand north behind it.
      const counter = props.find(p => p.kind === 'counter')!;
      const customer = { x: counter.x + (counter.w || 1) / 2, y: counter.y + (counter.h || 1) + .8 };
      const staff = { x: counter.x + .7, y: counter.y - .8 };
      expect(isOpen(id, customer.x, customer.y, props), `${id} customer side`).toBe(true);
      expect(findPath(id, room.interior.spawn, customer, props).length, `${id} customer path`).toBeGreaterThan(0);
      expect(isOpen(id, staff.x, staff.y, props), `${id} staff side`).toBe(true);
      expect(findPath(id, room.interior.spawn, staff, props).length, `${id} staff path`).toBeGreaterThan(0);
    }
  });

  it('keeps indoor vehicles only in the showroom and garage, facing customers', () => {
    for (const id of SHOPS) {
      const vehicles = building(id)!.interior.props.filter(p => p.kind === 'vehicle');
      if (id === 'showroom') {
        expect(vehicles.length).toBeGreaterThanOrEqual(7);
        for (const display of vehicles) expect(display.rotation, display.id).toBe(180);
      } else if (id === 'garage') {
        expect(vehicles).toHaveLength(1);
        expect(vehicles[0].rotation).toBe(180);
        // The repair bay drive-out lane south of the vehicle stays clear.
        const bay = vehicles[0];
        const lane: Prop = { id: 'lane', kind: 'vehicle', name: 'lane', x: bay.x, y: bay.y + (bay.h || 1), w: bay.w, h: 3 };
        for (const prop of building(id)!.interior.props.filter(p => !['door', 'loot'].includes(p.kind) && p.id !== bay.id))
          expect(overlaps(lane, prop), `${prop.id} blocks repair bay exit`).toBe(false);
      } else expect(vehicles, id).toHaveLength(0);
    }
  });

  it('keeps the Rang stockroom sealed from the public shop', () => {
    const props = building('tailor')!.interior.props;
    const fence = props.find(p => p.id === 'tailor:underworld-fence')!;
    const approach = standAt('tailor', { x: fence.x, y: fence.y + (fence.h || 1) + .3 }, props);
    expect(findPath('tailor', building('tailor')!.interior.spawn, approach, props)).toHaveLength(0);
    expect(findPath('tailor', FENCE_POINT, approach, props).length).toBeGreaterThan(0);
    expect(props.find(p => p.id === 'tailor:shelf2')?.name).toBe('Fitting garment rail');
  });

  it('migrates a V13 save: essentials added, custom and sold items preserved', () => {
    const state = createState() as WorldState & { interiorLayoutVersion?: number };
    state.interiorLayoutVersion = 13;
    // Recreate the pre-V14 generated state for the changed fixtures.
    const remove = (id: string, suffixes: string[]) => {
      state.furniture[id] = state.furniture[id].filter(p => !suffixes.includes(p.id.slice(id.length + 1)));
    };
    remove('grocer', ['desk-chair', 'bench']);
    remove('pharmacy', ['desk-chair', 'fridge']);
    remove('tailor', ['desk-chair']);
    remove('gunshop', ['desk-chair', 'bench']);
    remove('bank', ['chair1', 'chair2', 'records', 'atm']);
    remove('petrol', ['price-board']);
    remove('garage', ['bench']);
    remove('showroom', ['desk', 'desk-chair', 'brochure-table']);
    const workbench3 = state.furniture.garage.find(p => p.id === 'garage:workbench3')!;
    workbench3.x = 9; workbench3.y = 10;
    delete state.furniture.garage.find(p => p.id === 'garage:vehicle')!.rotation;
    state.furniture.tailor.find(p => p.id === 'tailor:shelf2')!.name = 'Fitting room wardrobe';
    for (const display of state.furniture.showroom.filter(p => p.kind === 'vehicle')) delete display.rotation;
    // Custom work: a moved counter, a bought plant, and a sold bench.
    const counter = state.furniture.bank.find(p => p.id === 'bank:counter')!;
    counter.x = 3; counter.y = 11;
    const custom: Prop = { id: 'bought-plant-7', kind: 'plant', name: 'My plant', x: 2, y: 7, w: 1, h: 1 };
    state.furniture.bank.push(custom);
    state.furniture.pharmacy = state.furniture.pharmacy.filter(p => p.id !== 'pharmacy:bench');

    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    expect(state.furniture.bank.some(p => p.id === 'bank:atm')).toBe(true);
    expect(state.furniture.bank.find(p => p.id === 'bank:counter')).toMatchObject({ x: 3, y: 11 });
    expect(state.furniture.bank.find(p => p.id === custom.id)).toEqual(custom);
    expect(state.furniture.pharmacy.some(p => p.id === 'pharmacy:fridge')).toBe(true);
    expect(state.furniture.pharmacy.some(p => p.id === 'pharmacy:bench')).toBe(false);
    expect(state.furniture.garage.find(p => p.id === 'garage:workbench3')).toMatchObject({ x: 14.5, y: 13.5 });
    expect(state.furniture.garage.find(p => p.id === 'garage:vehicle')?.rotation).toBe(180);
    expect(state.furniture.tailor.find(p => p.id === 'tailor:shelf2')?.name).toBe('Fitting garment rail');
    for (const display of state.furniture.showroom.filter(p => p.kind === 'vehicle'))
      expect(display.rotation, display.id).toBe(180);
    const after = JSON.stringify(state.furniture);
    expect(migrateLayouts(state)).toBe(false);
    expect(JSON.stringify(state.furniture)).toBe(after);
  });

  it('sends the petrol attendant to the forecourt, not the un-enterable kiosk', () => {
    const sim = new Simulation();
    const attendant = sim.state.npcs.petrol_day1;
    sim.state.minutes = 2 * 1440 + 700; // roster day 2, inside the shift, after breakfast
    Object.assign(attendant, { zone: 'town', x: 110, y: 27, vehicle: undefined, lastMeal: 8 });
    attendant.needs = { hunger: 90, energy: 90, hygiene: 90, health: 90, water: 90, social: 90 };
    for (let i = 0; i < 90 && attendant.zone === 'town' && Math.hypot(attendant.x - 117, attendant.y - 21.2) > 2; i++) (sim as any).step(1);
    expect(attendant.zone).toBe('town');
    expect(Math.hypot(attendant.x - 117, attendant.y - 21.2)).toBeLessThan(6);
  });
});
