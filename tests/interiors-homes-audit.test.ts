import { describe, expect, it } from 'vitest';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts } from '../shared/world';
import { UNDERGROUND_ROOMS } from '../shared/gang-world';
import { findPath, isOpen } from '../shared/pathfinding';
import { assignedBed, bedFoot } from '../shared/beds';
import { homeActivitySpots } from '../shared/home-life';
import { seatSlots } from '../shared/seating';
import { Simulation } from '../shared/sim';
import type { Prop } from '../shared/types';

const GROUP_A = [
  'home_office', 'home_cafe', 'home_medical', 'home_police', 'home_shop',
  'home_craft', 'home_river', 'home_vendor', 'home_elite', 'home_courier',
  'playerhome', 'home_market', 'home_garden', 'home_station', 'home_lake',
  'home_sale', 'mayor_house', 'community_aid', 'gang_malwa', 'gang_sarafa',
];
const sim = new Simulation();
const state: any = sim.state;

function reachablePoints(id: string, props: Prop[]) {
  const spawn = building(id)!.interior.spawn;
  const seen = new Set<string>();
  const queue = [{ x: Math.round(spawn.x), y: Math.round(spawn.y) }];
  while (queue.length) {
    const point = queue.pop()!;
    const key = `${point.x},${point.y}`;
    if (seen.has(key) || !isOpen(id, point.x, point.y, props)) continue;
    seen.add(key);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) queue.push({ x: point.x + dx, y: point.y + dy });
  }
  return seen;
}
const nearReachable = (seen: Set<string>, prop: Prop, dist = 1.5) => {
  for (const key of seen) {
    const [x, y] = key.split(',').map(Number);
    const dx = Math.max(prop.x - x, 0, x - (prop.x + (prop.w || 1)));
    const dy = Math.max(prop.y - y, 0, y - (prop.y + (prop.h || 1)));
    if (Math.hypot(dx, dy) <= dist) return true;
  }
  return false;
};

describe('interiors group A audit (homes, apartments, mayor, aid, gang bases)', () => {
  it('every room is in bounds, non-overlapping, reachable from spawn, with a clear exit', () => {
    const issues: string[] = [];
    for (const id of GROUP_A) {
      const room = building(id)!;
      const props: Prop[] = state.furniture[id];
      const { width, height, spawn } = room.interior;
      const ids = new Set<string>();
      for (const prop of props) {
        if (ids.has(prop.id)) issues.push(`${id} duplicate prop id ${prop.id}`);
        ids.add(prop.id);
        if (prop.x < 0 || prop.y < 0 || prop.x + (prop.w || 1) > width || prop.y + (prop.h || 1) > height)
          issues.push(`${id} out of bounds ${prop.id} at ${prop.x},${prop.y}`);
        if (/^[a-z]+(_[a-z0-9]+)+ reserved bed$/.test(prop.name))
          issues.push(`${id} raw-id bed label ${prop.id} "${prop.name}"`);
      }
      const solid = props.filter(prop => !['door', 'loot', 'secretGate'].includes(prop.kind));
      for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
        const a = solid[i], b = solid[j];
        if (a.kind === 'wall' && b.kind === 'wall') continue;
        const ox = Math.min(a.x + (a.w || 1), b.x + (b.w || 1)) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + (a.h || 1), b.y + (b.h || 1)) - Math.max(a.y, b.y);
        if (ox > 0.05 && oy > 0.05) issues.push(`${id} overlap ${a.id} & ${b.id}`);
      }
      if (!isOpen(id, spawn.x, spawn.y, props)) issues.push(`${id} spawn blocked`);
      const seen = reachablePoints(id, props);
      if (!seen.size) issues.push(`${id} spawn has no reachable floor`);
      for (const prop of props) {
        if (['wall', 'plant', 'loot'].includes(prop.kind)) continue;
        if (!nearReachable(seen, prop)) issues.push(`${id} unreachable ${prop.id} (${prop.kind})`);
      }
      for (const bed of props.filter(prop => prop.kind === 'bed')) {
        const foot = bedFoot(bed);
        if (!isOpen(id, foot.x, foot.y, props)) issues.push(`${id} bed foot blocked ${bed.id}`);
        else if (!findPath(id, spawn, foot, props).length) issues.push(`${id} bed foot no path ${bed.id}`);
      }
      if (id.startsWith('gang_')) {
        const stairs = props.find(prop => prop.kind === 'gangStairs');
        if (!stairs || Math.hypot(stairs.x + 0.5 - spawn.x, stairs.y - spawn.y) > 3)
          issues.push(`${id} stairs not beside spawn`);
        if (height > 26) issues.push(`${id} empty south void height ${height}`);
      } else {
        const exit = props.find(prop => prop.id === `${id}:exit`);
        if (!exit) issues.push(`${id} missing exit`);
        else {
          if (exit.y < height - 2) issues.push(`${id} exit not at south wall y=${exit.y} height=${height}`);
          if (Math.abs(exit.x - spawn.x) > 2) issues.push(`${id} exit/spawn x mismatch`);
          if (!nearReachable(seen, exit)) issues.push(`${id} exit unreachable`);
        }
      }
    }
    expect(issues).toEqual([]);
  });

  it('every resident has a bed in their own home and essentials scale with beds', () => {
    const issues: string[] = [];
    const everyone = [...Object.values(state.npcs), ...Object.values(state.players)] as any[];
    for (const id of GROUP_A) {
      const props: Prop[] = state.furniture[id];
      const beds = props.filter(prop => prop.kind === 'bed');
      const residents = everyone.filter(actor => actor.home === id);
      for (const resident of residents) {
        const bed = assignedBed(resident, props, everyone);
        if (!bed) issues.push(`${id} no bed for ${resident.id}`);
        if (resident.sleepBedId && !props.some(prop => prop.id === resident.sleepBedId))
          issues.push(`${id} stale sleepBedId ${resident.id} -> ${resident.sleepBedId}`);
      }
      const count = (kind: string) => props.filter(prop => prop.kind === kind).length;
      for (const kind of ['toilet', 'shower', 'sink', 'stove', 'fridge', 'sofa', 'table', 'television'])
        if (!count(kind)) issues.push(`${id} missing ${kind}`);
      // At most ~18 beds per toilet/shower (Community Aid dormitory ratio).
      if (count('toilet') < Math.ceil(beds.length / 18)) issues.push(`${id} too few toilets for ${beds.length} beds`);
      if (count('shower') < Math.ceil(beds.length / 18)) issues.push(`${id} too few showers for ${beds.length} beds`);
      const seats = props.filter(prop => ['sofa', 'chair'].includes(prop.kind))
        .reduce((sum, prop) => sum + seatSlots(prop, props).length, 0);
      if (seats < Math.ceil(residents.length / 2)) issues.push(`${id} too few seats ${seats} for ${residents.length} residents`);
      const reserved = new Map<string, string>();
      for (const bed of beds) {
        if (!bed.bedReservedFor || bed.bedReservedFor === 'players') continue;
        if (reserved.has(bed.bedReservedFor)) issues.push(`${id} bed reserved twice for ${bed.bedReservedFor}`);
        reserved.set(bed.bedReservedFor, bed.id);
        if (!state.npcs[bed.bedReservedFor]) issues.push(`${id} bed reserved for unknown ${bed.bedReservedFor}`);
      }
    }
    expect(issues).toEqual([]);
  });

  it('every sofa faces a television in front of it, and home spots are usable', () => {
    const issues: string[] = [];
    for (const id of GROUP_A) {
      const room = building(id)!;
      const props: Prop[] = state.furniture[id];
      for (const sofa of props.filter(prop => prop.kind === 'sofa' && /sofa|lounge/i.test(prop.name))) {
        const centre = { x: sofa.x + (sofa.w || 1) / 2, y: sofa.y + (sofa.h || 1) / 2 };
        const tv = props.filter(prop => prop.kind === 'television')
          .sort((a, b) => Math.hypot(a.x - centre.x, a.y - centre.y) - Math.hypot(b.x - centre.x, b.y - centre.y))[0];
        if (!tv) { issues.push(`${id} sofa ${sofa.id} has no television`); continue; }
        const dx = Math.abs(tv.x + (tv.w || 1) / 2 - centre.x);
        const gap = tv.y < sofa.y ? sofa.y - (tv.y + (tv.h || 1)) : tv.y - (sofa.y + (sofa.h || 1));
        if (dx > 2.6 || gap < 0.4 || gap > 1.6)
          issues.push(`${id} sofa ${sofa.id} not facing TV ${tv.id} dx=${dx.toFixed(1)} gap=${gap.toFixed(1)}`);
        const facing = seatSlots(sofa, props)[0]?.facing;
        const expected = tv.y < sofa.y ? 'up' : 'down';
        if (facing !== expected) issues.push(`${id} sofa ${sofa.id} seats face ${facing}, TV is ${expected}`);
      }
      if (!['home', 'playerhome', 'mayor_house'].includes(room.kind)) continue;
      for (const spot of homeActivitySpots(id, props)) {
        if (!findPath(id, room.interior.spawn, spot.point, props).length)
          issues.push(`${id} home spot no path ${spot.id}`);
        const inside = props.filter(prop => !['door', 'chair', 'plant', 'cell', 'loot', 'secretGate', 'gangStairs', 'dancefloor'].includes(prop.kind)
          && spot.point.x >= prop.x && spot.point.x < prop.x + (prop.w || 1)
          && spot.point.y >= prop.y && spot.point.y < prop.y + (prop.h || 1)
          && prop.id !== spot.propId && prop.kind !== 'sofa');
        if (inside.length) issues.push(`${id} home spot ${spot.id} inside ${inside.map(prop => prop.id).join(',')}`);
      }
    }
    expect(issues).toEqual([]);
  });

  it('mayor has exactly the mayor + guard beds, opposition leader sleeps at home', () => {
    const mayorBeds = state.furniture.mayor_house.filter((prop: Prop) => prop.kind === 'bed');
    expect(mayorBeds.map((prop: Prop) => prop.id).sort()).toEqual([
      'mayor_house:bed1', 'mayor_house:guard-bed1', 'mayor_house:guard-bed2',
      'mayor_house:guard-bed3', 'mayor_house:guard-bed4',
    ]);
    expect(state.npcs.civic_mayor.sleepBedId).toBe('mayor_house:bed1');
    const opposition = state.npcs.freelancer_1;
    expect(opposition.job).toBe('Opposition Leader');
    expect(opposition.home).toBe('home_craft');
    expect(opposition.zone).not.toBe('community_aid');
    expect(opposition.sleepBedId || '').not.toMatch(/^community_aid:/);
    expect(state.furniture.community_aid.some((prop: Prop) => prop.bedReservedFor === 'freelancer_1')).toBe(false);
    for (const room of UNDERGROUND_ROOMS) {
      const beds = state.furniture[room.id].filter((prop: Prop) => prop.kind === 'bed');
      expect(beds).toHaveLength(8);
      expect(beds.every((bed: Prop) => bed.bedReservedFor && state.npcs[bed.bedReservedFor]?.home === room.id)).toBe(true);
    }
  });

  it('v13 migration converts apartments to flats, moves tall exits, and preserves custom items', () => {
    const legacy: any = createState();
    legacy.interiorLayoutVersion = 13;
    // Recreate the v13 shape of the changed rooms.
    const market = legacy.furniture.home_market;
    legacy.furniture.home_market = market.filter((prop: Prop) => !/wing|entrance|bath2|dining2|sofa2|television2|toilet2|sink2|shower2/.test(prop.id));
    legacy.furniture.home_market.find((prop: Prop) => prop.id === 'home_market:exit').y = 17;
    legacy.furniture.home_market.find((prop: Prop) => prop.id === 'home_market:lift').x = 34;
    legacy.furniture.home_market.find((prop: Prop) => prop.id === 'home_market:stairs').x = 38;
    legacy.furniture.home_market.push({ id: 'custom:plant', kind: 'plant', name: 'My plant', x: 12, y: 20, w: 1, h: 1 });
    legacy.furniture.home_market.push({ id: 'custom:sofa', kind: 'sofa', name: 'My sofa', x: 20, y: 20, w: 3, h: 1 });
    const mayor = legacy.furniture.mayor_house;
    Object.assign(mayor.find((prop: Prop) => prop.id === 'mayor_house:plant3'), { x: 7.2, y: 4 });
    legacy.furniture.mayor_house = mayor.filter((prop: Prop) => !/guard-locker|kitchen-sink|dining-chair-west/.test(prop.id));

    expect(migrateLayouts(legacy)).toBe(true);
    expect(legacy.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    const migrated: Prop[] = legacy.furniture.home_market;
    expect(migrated.find(prop => prop.id === 'home_market:exit')?.y).toBe(building('home_market')!.interior.height - 1);
    expect(migrated.find(prop => prop.id === 'home_market:lift')?.kind).toBe('lift');
    expect(migrated.find(prop => prop.id === 'home_market:stairs')?.kind).toBe('stairs');
    // Separate flats replace the old bedroom wings/shared bathrooms.
    expect(migrated.some(prop => prop.id === 'home_market:wing1-toilet')).toBe(false);
    expect(migrated.filter(prop => prop.kind === 'toilet').length).toBe(32);
    expect(migrated.every(prop => prop.kind !== 'toilet' || prop.flatId)).toBe(true);
    expect(migrated.filter(prop => prop.id === 'home_market:exit')).toHaveLength(1);
    // Custom items survive, relocated to the lobby (their old spots are
    // inside other households' flats now).
    expect(migrated.find(prop => prop.id === 'custom:plant')?.name).toBe('My plant');
    expect(migrated.find(prop => prop.id === 'custom:sofa')?.name).toBe('My sofa');
    const migratedMayor: Prop[] = legacy.furniture.mayor_house;
    expect(migratedMayor.find(prop => prop.id === 'mayor_house:plant3')).toMatchObject({ x: 6.8, y: 4 });
    expect(migratedMayor.some(prop => prop.id === 'mayor_house:guard-locker')).toBe(true);
    expect(migratedMayor.some(prop => prop.id === 'mayor_house:kitchen-sink')).toBe(true);
  });
});
