import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findPath, isOpen, standAt } from '../shared/pathfinding';
import { seatSlots, standPoint } from '../shared/seating';
import { Simulation } from '../shared/sim';
import type { Prop, WorldState } from '../shared/types';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts, TOWN } from '../shared/world';

const CIVIC = ['hospital', 'firestation', 'office', 'police', 'utility', 'cleaner', 'road_depot', 'mandir', 'masjid', 'election_bhavan'];
const propsOf = (id: string) => building(id)!.interior.props;
const byId = (id: string) => new Map(propsOf(id).map(prop => [prop.id, prop]));
const overlaps = (a: Prop, b: Prop) => a.x < b.x + (b.w || 1) - .05 && a.x + (a.w || 1) - .05 > b.x
  && a.y < b.y + (b.h || 1) - .05 && a.y + (a.h || 1) - .05 > b.y;
// Fixtures deliberately nested inside a larger fixture.
const NESTED = new Set([
  'police:cell|police:bed2', 'police:cell|police:cell-toilet',
  ...[1, 2, 3, 4].map(i => `election_bhavan:booth${i}|election_bhavan:evm${i}`),
  'election_bhavan:officer-desk|election_bhavan:ink_bottle',
  'election_bhavan:officer-desk|election_bhavan:voter_roll',
]);

describe('civic interiors audit (group D)', () => {
  it('inventory is exactly the ten civic buildings and there is no school', () => {
    expect(CIVIC.map(id => building(id)?.name)).toEqual([
      'Indore Community Hospital', 'Nagar Fire Station', 'Narmada Tech', 'Rajwada Police Station',
      'Nagar Electric Works', 'Swachh Nagar Depot', 'Nagar Road Depot', 'Shri Ganesh Mandir',
      'Jama Masjid', 'Election Bhavan',
    ]);
    expect(TOWN.buildings.some(b => /school/i.test(`${b.id} ${b.kind} ${b.name}`))).toBe(false);
  });

  it('no out-of-bounds or overlapping props except deliberate nesting', () => {
    const issues: string[] = [];
    for (const id of CIVIC) {
      const { width, height, props } = building(id)!.interior;
      const seen = new Set<string>();
      for (const prop of props) {
        if (seen.has(prop.id)) issues.push(`${id} duplicate ${prop.id}`);
        seen.add(prop.id);
        if (prop.x < 0 || prop.y < 0 || prop.x + (prop.w || 1) > width || prop.y + (prop.h || 1) > height)
          issues.push(`${id} OOB ${prop.id}`);
      }
      const solid = props.filter(prop => !['door', 'loot'].includes(prop.kind));
      for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
        const a = solid[i], b = solid[j];
        if (a.kind === 'wall' && b.kind === 'wall') continue;
        if (overlaps(a, b) && !NESTED.has(`${a.id}|${b.id}`) && !NESTED.has(`${b.id}|${a.id}`))
          issues.push(`${id} OVERLAP ${a.id} & ${b.id}`);
      }
    }
    expect(issues).toEqual([]);
  });

  it('spawn, exit, washroom doorway and every interactive prop are reachable', () => {
    const issues: string[] = [];
    for (const id of CIVIC) {
      const room = building(id)!, { spawn, props } = room.interior;
      if (!isOpen(id, spawn.x, spawn.y, props)) issues.push(`${id} spawn blocked`);
      const exit = byId(id).get(`${id}:exit`)!;
      if (findPath(id, spawn, { x: exit.x, y: exit.y - 1 }, props).length === 0) issues.push(`${id} exit unreachable`);
      const door = byId(id).get(`${id}:bath-door`)!;
      const doorway = { x: door.x + .16, y: door.y + (door.h || 0) / 2 };
      if (!isOpen(id, doorway.x, doorway.y, props) || findPath(id, spawn, doorway, props).length === 0)
        issues.push(`${id} washroom doorway blocked`);
      for (const prop of props) {
        if (['wall', 'plant', 'loot', 'door'].includes(prop.kind)) continue;
        const w = prop.w || 1, h = prop.h || 1;
        const candidates = [
          { x: prop.x + w / 2, y: prop.y + h + .6 }, { x: prop.x + w / 2, y: prop.y - .6 },
          { x: prop.x - .6, y: prop.y + h / 2 }, { x: prop.x + w + .6, y: prop.y + h / 2 },
        ];
        if (!candidates.some(c => isOpen(id, c.x, c.y, props) && findPath(id, spawn, c, props).length > 0))
          issues.push(`${id} unreachable ${prop.id}`);
      }
      // Every seat's stand-up point is on open floor.
      for (const prop of props.filter(p => p.kind === 'chair' || p.kind === 'sofa'))
        for (const slot of seatSlots(prop, props)) {
          const stand = standAt(id, standPoint(prop, slot), props);
          if (!isOpen(id, stand.x, stand.y, props)) issues.push(`${id} seat stand blocked ${prop.id}#${slot.slot}`);
        }
    }
    expect(issues).toEqual([]);
  });

  it('each building has its own essentials, capacity and labels (no Patel Motors sign)', () => {
    for (const id of CIVIC)
      expect(propsOf(id).some(prop => /patel/i.test(prop.name)), id).toBe(false);
    const art = readFileSync(new URL('../client/interior-art.ts', import.meta.url), 'utf8');
    expect(art.match(/PATEL MOTORS/g)).toHaveLength(1);
    expect(art).toContain("b.id === 'road_depot' ? 'NAGAR ROAD DEPOT' : 'PATEL MOTORS'");

    const hospital = propsOf('hospital');
    expect(hospital.filter(p => p.kind === 'medical')).toHaveLength(12); // Phase 2 ward expansion
    for (const id of ['counter', 'desk', 'doctor-chair', 'reception-chair', 'pharmacy', 'stretcher', 'ward-sink', 'bed1', 'bench', 'toilet', 'sink', 'shower'])
      expect(byId('hospital').has(`hospital:${id}`), id).toBe(true);

    const police = propsOf('police');
    expect(police.filter(p => p.kind === 'desk')).toHaveLength(3);
    expect(police.filter(p => p.kind === 'chair')).toHaveLength(3);
    for (const id of ['counter', 'records', 'cell', 'bed1', 'bed2', 'cell-toilet', 'locker', 'bench'])
      expect(byId('police').has(`police:${id}`), id).toBe(true);
    const cell = byId('police').get('police:cell')!, cellBed = byId('police').get('police:bed2')!;
    expect(cellBed.x).toBeGreaterThanOrEqual(cell.x);
    expect(cellBed.x + (cellBed.w || 1)).toBeLessThanOrEqual(cell.x + (cell.w || 1));

    const fire = propsOf('firestation');
    expect(fire.filter(p => p.kind === 'workbench')).toHaveLength(4);
    expect(fire.filter(p => p.kind === 'bed')).toHaveLength(2);
    expect(fire.map(p => p.name)).not.toContain('Service workstation');
    expect(fire.map(p => p.name)).not.toContain('Repair workstation');
    for (const id of ['vehicle', 'locker', 'counter', 'watch-chair', 'shelf'])
      expect(byId('firestation').has(`firestation:${id}`), id).toBe(true);

    const office = propsOf('office');
    const desks = office.filter(p => p.kind === 'desk');
    expect(desks).toHaveLength(10); // six staff plus co-op players
    for (const desk of desks) {
      const n = /desk(\d+)$/.exec(desk.id)![1];
      const chair = byId('office').get(`office:chair${n}`)!;
      expect(chair, desk.id).toBeTruthy();
      expect(chair.y).toBeGreaterThan(desk.y); // chair south of desk, facing it
      expect(overlaps(desk, chair)).toBe(false);
    }
    expect(office.filter(p => /^office:meeting\d$/.test(p.id))).toHaveLength(4);
    for (const id of ['meeting', 'counter', 'fridge', 'sofa', 'records'])
      expect(byId('office').has(`office:${id}`), id).toBe(true);

    for (const id of ['utility', 'cleaner', 'road_depot']) {
      const props = propsOf(id);
      expect(props.filter(p => p.kind === 'workbench'), id).toHaveLength(2);
      for (const part of ['vehicle', 'locker', 'counter', 'desk', 'desk-chair', 'shelf', 'toilet', 'sink', 'shower'])
        expect(byId(id).has(`${id}:${part}`), `${id}:${part}`).toBe(true);
      expect(props.some(p => p.name === 'Orders and dispatch'), id).toBe(false);
    }
    expect(byId('utility').get('utility:counter')!.name).toMatch(/Electricity bill/);
    expect(byId('cleaner').get('cleaner:vehicle')!.name).toMatch(/Cleaning cart/);
    expect(byId('road_depot').get('road_depot:vehicle')!.name).toMatch(/Road roller/);

    for (const id of ['mandir', 'masjid']) {
      for (const part of ['prayer', 'bench', 'bench2', 'shelf', 'shoe-rack', 'counter', 'toilet', 'sink'])
        expect(byId(id).has(`${id}:${part}`), `${id}:${part}`).toBe(true);
      expect(byId(id).get(`${id}:bench2`)!.x + 3).toBeLessThanOrEqual(19); // clear of washroom wall
    }
    expect(byId('mandir').has('mandir:diya-stand')).toBe(true);
    expect(byId('masjid').has('masjid:wudu')).toBe(true);
    expect(byId('mandir').get('mandir:prayer')!.name).toMatch(/Aarti/);
    expect(byId('masjid').get('masjid:prayer')!.name).toMatch(/Namaz/);

    const election = propsOf('election_bhavan');
    expect(election.filter(p => p.kind === 'voting_booth')).toHaveLength(4);
    expect(election.filter(p => p.kind === 'evm')).toHaveLength(4);
    for (let i = 1; i <= 4; i++) {
      const booth = byId('election_bhavan').get(`election_bhavan:booth${i}`)!;
      const evm = byId('election_bhavan').get(`election_bhavan:evm${i}`)!;
      expect(evm.x).toBeGreaterThanOrEqual(booth.x);
      expect(evm.y + (evm.h || 1)).toBeLessThanOrEqual(booth.y + (booth.h || 1));
    }
    for (const id of ['backdrop', 'stage', 'records', 'officer-desk', 'officer-chair', 'ballot_box', 'bench', 'bench2'])
      expect(byId('election_bhavan').has(`election_bhavan:${id}`), id).toBe(true);
    expect(election.filter(p => p.kind === 'stanchion')).toHaveLength(4);
  });

  it('staff sharing a bench/counter/desk get distinct anchor slots', () => {
    const sim = new Simulation() as any;
    const anchor = (id: string, kind: string, zone: string) => sim.anchor(sim.state.npcs[id], kind, zone);
    const distinct = (points: { x: number; y: number }[]) =>
      new Set(points.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)).size === points.length;
    expect(distinct([anchor('ravi', 'workbench', 'utility'), anchor('anil', 'workbench', 'utility')])).toBe(true);
    expect(distinct([anchor('civic_bijli_1', 'counter', 'utility'), anchor('civic_clerk_1', 'counter', 'utility')])).toBe(true);
    expect(distinct([anchor('lata', 'workbench', 'cleaner'), anchor('pushpa', 'workbench', 'cleaner')])).toBe(true);
    expect(distinct([anchor('civic_safai_1', 'counter', 'cleaner'), anchor('civic_safai_2', 'counter', 'cleaner')])).toBe(true);
    expect(distinct([anchor('civic_road_1', 'counter', 'road_depot'), anchor('civic_road_2', 'counter', 'road_depot')])).toBe(true);
    expect(anchor('civic_pujari', 'prayer', 'mandir')).toEqual({ x: 12, y: 5.7 });
    for (const [id, kind, zone] of [['ravi', 'workbench', 'utility'], ['anil', 'workbench', 'utility'],
      ['civic_safai_1', 'counter', 'cleaner'], ['neha', 'desk', 'hospital']] as const) {
      const point = anchor(id, kind, zone);
      expect(isOpen(zone, point.x, point.y, sim.state.furniture[zone]), id).toBe(true);
    }
  });

  it('migration fixes untouched civic props, adds essentials and preserves custom items', () => {
    const state = createState() as WorldState & { interiorLayoutVersion?: number };
    state.interiorLayoutVersion = INTERIOR_LAYOUT_VERSION;
    const set = (room: string, id: string, patch: Partial<Prop>) =>
      Object.assign(state.furniture[room].find(p => p.id === `${room}:${id}`)!, patch);
    const drop = (room: string, ids: string[]) =>
      state.furniture[room] = state.furniture[room].filter(p => !ids.includes(p.id));
    // Revert to the pre-audit generated layout.
    set('office', 'meeting2', { x: 12.3 });
    state.furniture.office.push(
      { id: 'office:desk9', kind: 'desk', name: 'Developer laptop', x: 3, y: 11, w: 2, h: 1 },
      { id: 'office:chair9', kind: 'chair', name: 'Office chair', x: 3.4, y: 12.4, w: 1, h: 1 });
    drop('office', ['office:meeting3', 'office:meeting4']);
    set('firestation', 'workbench3', { name: 'Equipment workstation' });
    set('firestation', 'workbench4', { name: 'Repair workstation' });
    drop('firestation', ['firestation:bed2', 'firestation:watch-chair']);
    set('utility', 'counter', { name: 'Service desk' });
    set('utility', 'desk', { name: 'Orders and dispatch' });
    drop('utility', ['utility:workbench2', 'utility:desk-chair']);
    set('mandir', 'bench2', { x: 18 });
    drop('mandir', ['mandir:shoe-rack', 'mandir:diya-stand']);
    drop('hospital', ['hospital:doctor-chair', 'hospital:reception-chair', 'hospital:ward-sink']);
    drop('police', ['police:chair2', 'police:desk3', 'police:chair3', 'police:cell-toilet']);
    drop('election_bhavan', ['election_bhavan:officer-chair']);
    // Custom items: a renamed bench, a plant where the police desk would go,
    // and a bought plant in the hospital. All must survive untouched.
    set('firestation', 'workbench2', { name: 'My own bench' });
    const customPlant: Prop = { id: 'bought-plant-1', kind: 'plant', name: 'My plant', x: 8, y: 8, w: 1, h: 1 };
    state.furniture.police.push(customPlant);
    const hospitalPlant: Prop = { id: 'bought-plant-2', kind: 'plant', name: 'Ward plant', x: 2, y: 6, w: 1, h: 1 };
    state.furniture.hospital.push(hospitalPlant);

    expect(migrateLayouts(state)).toBe(true);
    const find = (room: string, id: string) => state.furniture[room].find(p => p.id === `${room}:${id}`);
    expect(find('office', 'meeting2')).toMatchObject({ x: 11.8 });
    expect(find('office', 'desk9')).toMatchObject({ x: 3, y: 10.5 });
    expect(find('office', 'chair9')).toMatchObject({ x: 3.4, y: 11.9 });
    expect(find('office', 'meeting3')).toBeTruthy();
    expect(find('firestation', 'workbench2')!.name).toBe('My own bench');
    expect(find('firestation', 'workbench3')!.name).toBe('Rescue tools bench');
    expect(find('firestation', 'bed2')).toBeTruthy();
    expect(find('utility', 'counter')!.name).toMatch(/Electricity bill/);
    expect(find('utility', 'workbench2')).toBeTruthy();
    expect(find('mandir', 'bench2')).toMatchObject({ x: 15 });
    expect(find('mandir', 'shoe-rack')).toBeTruthy();
    expect(find('hospital', 'doctor-chair')).toBeTruthy();
    expect(state.furniture.hospital.find(p => p.id === hospitalPlant.id)).toEqual(hospitalPlant);
    expect(find('police', 'desk3')).toBeUndefined(); // custom plant occupies the spot
    expect(state.furniture.police.find(p => p.id === customPlant.id)).toEqual(customPlant);
    expect(find('police', 'cell-toilet')).toBeTruthy();
    expect(find('election_bhavan', 'officer-chair')).toBeTruthy();
    expect(migrateLayouts(state)).toBe(false);
  });
});
