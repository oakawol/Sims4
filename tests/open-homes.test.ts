import { describe, expect, it } from 'vitest';
import { building, createState, INTERIOR_LAYOUT_VERSION, isOpenHome, migrateLayouts, OPEN_HOMES, TOWN } from '../shared/world';
import { APARTMENT_BUILDING_IDS, flatZones, isApartmentBuilding } from '../shared/flats';
import { homeActivitySpots } from '../shared/home-life';
import { findPath, isOpen } from '../shared/pathfinding';
import { assignedBed, bedFoot } from '../shared/beds';
import { Simulation } from '../shared/sim';
import type { Prop } from '../shared/types';

// User rule (2026-12-10): sirf jin gharo ke naam me "Apartments" hai sirf
// wahi compartment/flat wale honge. Baaki sab House/Residency/Rental etc
// open-plan single home, no flats.
describe('open-plan houses vs Apartments-named flats', () => {
  it('only Apartments-named residential buildings are apartment blocks', () => {
    const residential = TOWN.buildings.filter(b => b.kind === 'home' || b.kind === 'playerhome');
    for (const room of residential) {
      const namedApartments = /Apartments/.test(room.name);
      expect(isApartmentBuilding(room.id), `${room.id} ${room.name}`).toBe(namedApartments);
      if (!namedApartments) expect(flatZones(room.id), room.id).toEqual([]);
    }
    expect(APARTMENT_BUILDING_IDS.sort()).toEqual(
      ['home_garden', 'home_lake', 'home_market', 'kamal_apartments', 'playerhome', 'saraswati_apartments']);
    for (const id of ['home_craft', 'home_police', 'home_medical', 'home_station'])
      expect(isOpenHome(id), id).toBe(true);
  });

  it('Patel/Sharma House and Surya/Sehat Residency are one shared open-plan home', () => {
    const sim = new Simulation();
    const everyone = [...Object.values(sim.state.npcs), ...Object.values(sim.state.players)];
    for (const [id, spec] of Object.entries(OPEN_HOMES)) {
      const room = building(id)!;
      const props = sim.state.furniture[id];
      // No compartments: no flat props, numbered signs, corridor, lift/stairs.
      expect(props.some(p => p.flatId), id).toBe(false);
      expect(props.some(p => /flat\d/i.test(p.id) || /^Flat \d+$/.test(p.name)), id).toBe(false);
      expect(props.some(p => p.kind === 'lift' || p.kind === 'stairs'), id).toBe(false);
      expect(props.some(p => /corridor|lift to flats|stairs to flats/i.test(p.name)), id).toBe(false);
      // Shared living + kitchen + dining, shared bathrooms, bed per resident.
      const kinds = new Set(props.map(p => p.kind));
      for (const kind of ['sofa', 'television', 'table', 'stove', 'fridge', 'counter', 'toilet', 'sink', 'shower', 'desk', 'wardrobe'])
        expect(kinds.has(kind), `${id} missing ${kind}`).toBe(true);
      const residents = everyone.filter(a => a.home === id);
      // Every current resident has a reserved bed (freelancer_2 may have
      // moved to Community Aid, leaving a spare reserved bed).
      for (const resident of residents) expect([...spec.residents, ...residents.filter(a => a.education).map(a => a.id)], resident.id).toContain(resident.id);
      const beds = props.filter(p => p.kind === 'bed');
      expect(beds.length, id).toBeGreaterThanOrEqual(residents.length);
      for (const resident of residents) {
        const bed = assignedBed(resident, props, everyone)!;
        expect(bed, resident.id).toBeTruthy();
        expect(bed.flatId, resident.id).toBeFalsy();
        const foot = bedFoot(bed);
        expect(isOpen(id, foot.x, foot.y, props), bed.id).toBe(true);
        expect(findPath(id, room.interior.spawn, foot, props).length, bed.id).toBeGreaterThan(0);
      }
      // Every shared fixture reachable from the entrance; no solid overlaps.
      for (const prop of props.filter(p => ['toilet', 'stove', 'sofa', 'table'].includes(p.kind))) {
        const stand = { x: prop.x + (prop.w || 1) / 2, y: prop.y + (prop.h || 1) + .7 };
        if (isOpen(id, stand.x, stand.y, props))
          expect(findPath(id, room.interior.spawn, stand, props).length, prop.id).toBeGreaterThan(0);
      }
      const solid = props.filter(p => !['door', 'loot', 'secretGate'].includes(p.kind));
      for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
        const a = solid[i], b = solid[j];
        if (a.kind === 'wall' && b.kind === 'wall') continue;
        const ox = Math.min(a.x + (a.w || 1), b.x + (b.w || 1)) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + (a.h || 1), b.y + (b.h || 1)) - Math.max(a.y, b.y);
        expect(ox > 0.05 && oy > 0.05, `${id} overlap ${a.id} & ${b.id}`).toBe(false);
      }
      // Home relaxation spots are shared (no flatId) and spread out.
      const spots = homeActivitySpots(id, props);
      expect(spots.length, id).toBeGreaterThanOrEqual(5);
      expect(spots.every(s => !s.flatId), id).toBe(true);
    }
  });

  it('Apartments-named buildings still keep separate flats with lift/stairs', () => {
    for (const id of APARTMENT_BUILDING_IDS) {
      const props = building(id)!.interior.props;
      expect(flatZones(id).length, id).toBeGreaterThan(0);
      expect(props.some(p => p.flatId), id).toBe(true);
      expect(props.some(p => p.kind === 'lift'), id).toBe(true);
      expect(props.some(p => p.kind === 'stairs'), id).toBe(true);
    }
  });

  it('V15 flat save migrates Patel House to open-plan, preserving custom items', () => {
    const state: any = createState();
    state.interiorLayoutVersion = 15;
    // Recreate the V15 compartment shape in Patel House.
    state.furniture.home_craft = [
      { id: 'home_craft:flat101-bed1', kind: 'bed', name: 'Flat 101 bed', x: 1.1, y: .7, w: 1.7, h: 3, flatId: 'flat101', bedReservedFor: 'suresh' },
      { id: 'home_craft:flat101-wall-west', kind: 'wall', name: 'Flat 101 partition wall', x: 0, y: 0, w: .35, h: 10, flatId: 'flat101' },
      { id: 'home_craft:flat101-sign', kind: 'sign', name: 'Flat 101', x: 6, y: 10.5, w: 1.2, h: .5, flatId: 'flat101' },
      { id: 'home_craft:lift', kind: 'lift', name: 'Lift to flats', x: 38, y: 24, w: 1.9, h: 2.4 },
      { id: 'home_craft:stairs', kind: 'stairs', name: 'Stairs to flats', x: 38, y: 27, w: 1.9, h: 2.2 },
      { id: 'bought-plant-1', kind: 'plant', name: 'My plant', x: 3, y: 20, w: 1, h: 1 } as Prop,
    ];
    const suresh = state.npcs.suresh;
    Object.assign(suresh, { zone: 'home_craft', x: 35, y: 25, sleepBedId: 'home_craft:flat101-bed1' });

    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    const props: Prop[] = state.furniture.home_craft;
    expect(props.some(p => p.flatId)).toBe(false);
    expect(props.some(p => p.kind === 'lift' || p.kind === 'stairs')).toBe(false);
    expect(props.find(p => p.id === 'bought-plant-1')?.name).toBe('My plant');
    expect(props.filter(p => p.kind === 'bed').length).toBeGreaterThanOrEqual(6);
    // Resident remapped to a real open-house bed and back inside the room.
    expect(props.find(p => p.id === suresh.sleepBedId)?.kind).toBe('bed');
    expect(suresh.x).toBeLessThan(building('home_craft')!.interior.width);
    expect(suresh.y).toBeLessThan(building('home_craft')!.interior.height);
    // Idempotent.
    const after = JSON.stringify(state.furniture.home_craft);
    expect(migrateLayouts(state)).toBe(false);
    expect(JSON.stringify(state.furniture.home_craft)).toBe(after);
  });
});
