import { describe, expect, it } from 'vitest';
import { findPath, isOpen } from '../shared/pathfinding';
import type { Prop, WorldState } from '../shared/types';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts, TOWN } from '../shared/world';

type VersionedState = WorldState & { interiorLayoutVersion?: number };

describe('Mayor House plot and interior', () => {
  it('sits on a road-clear plot with a south door and 24x18 interior', () => {
    const mayor = building('mayor_house')!;
    expect(mayor).toMatchObject({ name: 'Mayor House', kind: 'mayor_house', x: 131, y: 35, w: 11, h: 9 });
    expect(mayor.door).toEqual({ x: 136.5, y: 44.8 });
    expect(mayor.interior).toMatchObject({ width: 24, height: 18, spawn: { x: 12, y: 16 } });
    for (const other of TOWN.buildings) {
      if (other.id === mayor.id) continue;
      expect(mayor.x < other.x + other.w && mayor.x + mayor.w > other.x
        && mayor.y < other.y + other.h && mayor.y + mayor.h > other.y, `overlaps ${other.id}`).toBe(false);
    }
    expect(isOpen('town', mayor.door.x, mayor.door.y)).toBe(true);
  });

  it('has mayor + four reserved guard beds and the contracted rooms', () => {
    const props = building('mayor_house')!.interior.props;
    const byId = new Map(props.map(prop => [prop.id, prop]));
    expect(byId.get('mayor_house:bed1')).toMatchObject({ kind: 'bed', name: 'Mayor bedroom bed' });
    for (let i = 1; i <= 4; i++)
      expect(byId.get(`mayor_house:guard-bed${i}`)).toMatchObject({ kind: 'bed', bedReservedFor: `mayor_guard_${i}` });
    expect(props.filter(prop => prop.kind === 'bed')).toHaveLength(5);
    for (const id of ['sofa', 'living-table', 'study-desk', 'study-chair', 'bookshelf', 'wardrobe',
      'toilet', 'sink', 'shower', 'security-desk', 'security-bench', 'fridge', 'stove'])
      expect(byId.has(`mayor_house:${id}`), id).toBe(true);
    expect(props.some(prop => prop.kind === 'plant')).toBe(true);
    expect(props.filter(prop => prop.kind === 'wall').length).toBeGreaterThanOrEqual(4);
    const spawn = building('mayor_house')!.interior.spawn;
    expect(isOpen('mayor_house', spawn.x, spawn.y, props)).toBe(true);
    expect(findPath('mayor_house', spawn, { x: 12, y: 16.8 }, props).length).toBeGreaterThan(0);
  });
});

describe('Election Bhavan polling hall', () => {
  it('has four privacy booths with EVMs and the officer/queue fixtures', () => {
    const props = building('election_bhavan')!.interior.props;
    const byId = new Map(props.map(prop => [prop.id, prop]));
    for (let i = 1; i <= 4; i++) {
      expect(byId.get(`election_bhavan:booth${i}`)).toMatchObject({ kind: 'voting_booth', name: `Voting booth ${i}` });
      expect(byId.get(`election_bhavan:evm${i}`)).toMatchObject({ kind: 'evm' });
      expect(byId.get(`election_bhavan:stanchion${i}`)).toMatchObject({ kind: 'stanchion' });
    }
    expect(byId.get('election_bhavan:officer-desk')).toMatchObject({ kind: 'officer_desk' });
    expect(byId.get('election_bhavan:ballot_box')).toMatchObject({ kind: 'ballot_box' });
    expect(byId.get('election_bhavan:ink_bottle')).toMatchObject({ kind: 'ink_bottle' });
    expect(byId.get('election_bhavan:voter_roll')).toMatchObject({ kind: 'voter_roll' });
    expect(props.some(prop => prop.kind === 'banner')).toBe(true);
    expect(props.some(prop => prop.kind === 'election_backdrop')).toBe(true);
    expect(byId.get('election_bhavan:stage')).toMatchObject({ name: 'Counting stage' });
    expect(byId.has('election_bhavan:toilet')).toBe(true);
    // Voters queue south of the officer desk; spawn-to-exit stays walkable.
    expect(isOpen('election_bhavan', 12, 11, props)).toBe(true);
    expect(findPath('election_bhavan', { x: 12, y: 16 }, { x: 12, y: 16.8 }, props).length).toBeGreaterThan(0);
    expect(findPath('election_bhavan', { x: 12, y: 16 }, { x: 12, y: 11 }, props).length).toBeGreaterThan(0);
  });

  it('migrates a V12 save: refreshes the hall, adds Mayor House, keeps custom items', () => {
    const state = createState() as VersionedState;
    state.interiorLayoutVersion = 12;
    delete state.furniture.mayor_house;
    const old = (id: string, kind: string, name: string, x: number, y: number, w = 1, h = 1): Prop =>
      ({ id: `election_bhavan:${id}`, kind, name, x, y, w, h });
    const bought: Prop = { id: 'bought-plant-7', kind: 'plant', name: 'My plant', x: 5, y: 15, w: 1, h: 1 };
    const movedBench = { ...old('bench', 'sofa', 'Voter waiting seats', 3, 13, 3), x: 4 };
    state.furniture.election_bhavan = [
      old('exit', 'door', 'Exit to street', 12, 17),
      old('counter', 'counter', 'Ballot paper counter', 4, 10, 7),
      old('booth1', 'desk', 'Voting booth 1', 3, 5, 2),
      old('booth2', 'desk', 'Voting booth 2', 6, 5, 2),
      old('booth3', 'desk', 'Voting booth 3', 15, 5, 2),
      movedBench, bought,
    ];
    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    const hall = state.furniture.election_bhavan;
    expect(hall.filter(prop => prop.kind === 'voting_booth')).toHaveLength(4);
    expect(hall.some(prop => prop.id === 'election_bhavan:counter')).toBe(false);
    expect(hall.find(prop => prop.id === bought.id)).toEqual(bought);
    expect(hall.find(prop => prop.id === movedBench.id)).toEqual(movedBench);
    expect(state.furniture.mayor_house.filter(prop => prop.kind === 'bed')).toHaveLength(5);
    expect(migrateLayouts(state)).toBe(false);
  });
});
