import { describe, expect, it } from 'vitest';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts } from '../shared/world';
import {
  APARTMENT_BUILDING_IDS, flatAssignment, flatForActor, flatZones, householdGroups,
} from '../shared/flats';
import { homeActivitySpots, chooseHomeSpot } from '../shared/home-life';
import { homeActivityThink } from '../shared/resident-life';
import { findPath, isOpen } from '../shared/pathfinding';
import { assignedBed, bedFoot } from '../shared/beds';
import { Simulation } from '../shared/sim';
import type { Prop } from '../shared/types';

// Only "Apartments"-named buildings have flats (user rule 2026-12-10).
const EXPECTED_FLATS: Record<string, number> = {
  playerhome: 8, home_market: 32, home_garden: 18, home_lake: 16, kamal_apartments: 12, saraswati_apartments: 12,
};

describe('separate flats per household', () => {
  it('partitions every apartment block into enclosed flats with own bed, bathroom, kitchenette and living area', () => {
    for (const id of APARTMENT_BUILDING_IDS) {
      const room = building(id)!;
      const props = room.interior.props;
      const flats = flatZones(id);
      expect(flats.length, id).toBe(EXPECTED_FLATS[id]);
      // Distinct, non-overlapping flat zones.
      for (let i = 0; i < flats.length; i++) for (let j = i + 1; j < flats.length; j++) {
        const a = flats[i], b = flats[j];
        const overlap = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        expect(overlap, `${id} ${a.id}/${b.id}`).toBe(false);
      }
      for (const flat of flats) {
        const own = props.filter(p => p.flatId === flat.id);
        const kinds = new Set(own.map(p => p.kind));
        for (const kind of ['bed', 'toilet', 'sink', 'shower', 'stove', 'fridge', 'counter',
          'sofa', 'television', 'table', 'wardrobe', 'desk', 'door', 'sign', 'wall'])
          expect(kinds.has(kind), `${id} ${flat.id} missing ${kind}`).toBe(true);
        // Enclosed bathroom: walls plus its own doorway.
        expect(own.filter(p => /bath-wall/.test(p.id) && p.kind === 'wall').length,
          `${id} ${flat.id} bathroom walls`).toBeGreaterThanOrEqual(3);
        expect(own.some(p => /bath-door/.test(p.id) && p.kind === 'door'),
          `${id} ${flat.id} bathroom door`).toBe(true);
        // Flat number label and door onto the corridor.
        expect(own.find(p => p.kind === 'sign')?.name).toBe(`Flat ${flat.number}`);
        expect(own.some(p => /-door$/.test(p.id) && p.kind === 'door')).toBe(true);
        // Reachable from the entrance spawn (lobby -> lift/stair core ->
        // corridor -> flat door), and the bathroom door inside is too.
        expect(findPath(id, room.interior.spawn, flat.entrance, props).length,
          `${id} ${flat.id} entrance path`).toBeGreaterThan(0);
        expect(findPath(id, room.interior.spawn, flat.bathroomDoor, props).length,
          `${id} ${flat.id} bathroom path`).toBeGreaterThan(0);
        for (const bed of own.filter(p => p.kind === 'bed')) {
          const foot = bedFoot(bed);
          expect(isOpen(id, foot.x, foot.y, props), bed.id).toBe(true);
          expect(findPath(id, room.interior.spawn, foot, props).length, bed.id).toBeGreaterThan(0);
        }
      }
      // Lift + stairs in the lobby and on every floor, exit at the lobby.
      expect(props.some(p => p.id === `${id}:lift` && p.kind === 'lift'), id).toBe(true);
      expect(props.some(p => p.id === `${id}:stairs` && p.kind === 'stairs'), id).toBe(true);
      const floors = new Set(flats.map(f => f.floor)).size;
      expect(props.filter(p => p.kind === 'lift').length, id).toBeGreaterThanOrEqual(floors);
      expect(props.filter(p => p.kind === 'stairs').length, id).toBeGreaterThanOrEqual(floors);
      // No solid overlaps anywhere in the block.
      const solid = props.filter(p => !['door', 'loot', 'secretGate'].includes(p.kind));
      for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
        const a = solid[i], b = solid[j];
        if (a.kind === 'wall' && b.kind === 'wall') continue;
        const ox = Math.min(a.x + (a.w || 1), b.x + (b.w || 1)) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + (a.h || 1), b.y + (b.h || 1)) - Math.max(a.y, b.y);
        expect(ox > 0.05 && oy > 0.05, `${id} overlap ${a.id} & ${b.id}`).toBe(false);
      }
    }
  });

  it('assigns each household its own flat and bathroom; couples/siblings share, neighbours never do', () => {
    const sim = new Simulation();
    const everyone = [...Object.values(sim.state.npcs), ...Object.values(sim.state.players)];
    for (const id of APARTMENT_BUILDING_IDS) {
      const props = sim.state.furniture[id];
      const residents = everyone.filter(a => a.home === id);
      const assignment = flatAssignment(id, props, everyone);
      const flatHouseholds = new Map<string, string[]>();
      for (const group of householdGroups(residents)) {
        const flatId = assignment.get(group[0].id);
        expect(flatId, `${id} ${group.map(m => m.id)}`).toBeTruthy();
        // Every member of the household is in the same flat.
        for (const member of group) expect(assignment.get(member.id)).toBe(flatId);
        // No other household shares that flat (or its bathroom).
        expect(flatHouseholds.has(flatId!), `${id} ${flatId} shared`).toBe(false);
        flatHouseholds.set(flatId!, group.map(m => m.id));
        const toilet = props.find(p => p.kind === 'toilet' && p.flatId === flatId);
        expect(toilet, `${id} ${flatId} toilet`).toBeTruthy();
        // King bed capacity in the flat covers the household.
        const beds = props.filter(p => p.kind === 'bed' && p.flatId === flatId);
        expect(beds.reduce((t, p) => t + (p.bedCapacity || 1), 0), `${id} ${flatId} beds`)
          .toBeGreaterThanOrEqual(group.length);
        for (const member of group) {
          const bed = assignedBed(member, props, everyone);
          expect(bed?.flatId, `${member.id} bed flat`).toBe(flatId);
        }
      }
      expect(residents.every(a => assignment.get(a.id)), id).toBe(true);
    }
    // Sibling/couple households share one flat.
    const garden = flatAssignment('home_garden', sim.state.furniture.home_garden, everyone);
    expect(garden.get('pushpa')).toBe(garden.get('chetan'));
    // Sharma House is an open-plan house now: no flat assignment at all.
    expect(flatAssignment('home_police', sim.state.furniture.home_police, everyone).size).toBe(0);
  });

  it('gives each player a separate private flat in Aangan, away from NPC neighbours', () => {
    const sim = new Simulation();
    for (let i = 1; i <= 4; i++) sim.addPlayer(`p${i}`, `Player ${i}`, 'male');
    const everyone = [...Object.values(sim.state.npcs), ...Object.values(sim.state.players)];
    const assignment = flatAssignment('playerhome', sim.state.furniture.playerhome, everyone);
    const playerFlats = ['p1', 'p2', 'p3', 'p4'].map(id => assignment.get(id));
    expect(new Set(playerFlats).size).toBe(4);
    for (const npc of ['aangan_grocer', 'aangan_server', 'aangan_taxi'])
      expect(playerFlats).not.toContain(assignment.get(npc));
    for (const id of ['p1', 'p2', 'p3', 'p4']) {
      const player = sim.state.players[id];
      const bed = sim.state.furniture.playerhome.find(p => p.id === player.sleepBedId);
      expect(bed?.flatId, id).toBe(assignment.get(id));
    }
    // Another household's bathroom is private; the lift takes the player
    // to their own flat door.
    const p1 = sim.state.players.p1;
    const neighbourToilet = sim.state.furniture.playerhome
      .find(p => p.kind === 'toilet' && p.flatId === assignment.get('aangan_grocer'))!;
    Object.assign(p1, { zone: 'playerhome', x: neighbourToilet.x, y: neighbourToilet.y + 1.5 });
    expect(sim.command(p1.id, { type: 'interact', propId: neighbourToilet.id })).toMatch(/private flat/);
    const lift = sim.state.furniture.playerhome.find(p => p.id === 'playerhome:lift')!;
    Object.assign(p1, { x: lift.x - 1, y: lift.y + 1 });
    expect(sim.command(p1.id, { type: 'interact', propId: lift.id })).toMatch(/lift to Flat 101/);
    const ownFlat = flatZones('playerhome').find(f => f.id === assignment.get('p1'))!;
    expect(Math.hypot(p1.x - ownFlat.door.x, p1.y - ownFlat.door.y)).toBeLessThan(2);
  });

  it('morning routine targets each resident\'s own flat bathroom, with no cross-household queue', () => {
    const sim = new Simulation();
    sim.addPlayer('observer', 'Observer', 'male');
    sim.state.eventsEnabled = false;
    const day = 1;
    sim.state.minutes = day * 1440 + 500;
    for (const id of Object.keys(sim.state.npcs)) {
      if (!['aangan_grocer', 'aangan_server', 'aangan_taxi'].includes(id)) delete sim.state.npcs[id];
    }
    const residents = Object.values(sim.state.npcs);
    expect(residents).toHaveLength(3);
    for (const npc of residents) {
      const flat = flatForActor(npc, sim.state.furniture.playerhome,
        [...residents, ...Object.values(sim.state.players)])!;
      Object.assign(npc, {
        zone: 'playerhome', x: flat.entrance.x, y: flat.entrance.y,
        activity: 'Standing', shift: undefined, npcRoster: Array(7).fill(null),
        morningRoutine: { day, step: 0 },
      });
      npc.needs.hygiene = 40;
    }
    sim.tick(2.2);
    for (const npc of residents) {
      const flat = flatForActor(npc, sim.state.furniture.playerhome,
        [...residents, ...Object.values(sim.state.players)])!;
      // Nobody waits for a neighbour's bathroom, and the goal/position
      // is inside their own flat.
      expect(npc.activity, npc.id).not.toContain('Waiting for the bathroom');
      const point = npc.target || npc;
      expect(point.x, npc.id).toBeGreaterThanOrEqual(flat.x);
      expect(point.x, npc.id).toBeLessThan(flat.x + flat.w);
      expect(point.y, npc.id).toBeGreaterThanOrEqual(flat.y);
      expect(point.y, npc.id).toBeLessThan(flat.y + flat.h);
    }
  });

  it('block elder is a neighbour, not household family: whole block never collapses into one flat', () => {
    // Regression: lifecycle linked each block elder to every resident as
    // 'family', householdGroups unioned that transitively, and all of
    // Aangan (Mira/Nikhil/Sahil) queued for flat105's one bathroom.
    const sim = new Simulation();
    sim.addPlayer('observer', 'Observer', 'male');
    const everyone = [...Object.values(sim.state.npcs), ...Object.values(sim.state.players)];
    const aangan = flatAssignment('playerhome', sim.state.furniture.playerhome, everyone);
    const three = ['aangan_grocer', 'aangan_server', 'aangan_taxi'].map(id => aangan.get(id));
    expect(new Set(three).size).toBe(3);
    expect(aangan.get('elder_aangan')).toBeTruthy();
    expect(three).not.toContain(aangan.get('elder_aangan'));
    for (const id of APARTMENT_BUILDING_IDS) {
      const residents = everyone.filter(a => a.home === id);
      const assignment = flatAssignment(id, sim.state.furniture[id], everyone);
      const householdsPerFlat = new Map<string, number>();
      for (const group of householdGroups(residents)) {
        const flatId = assignment.get(group[0].id)!;
        expect(flatId, `${id} ${group[0].id}`).toBeTruthy();
        householdsPerFlat.set(flatId, (householdsPerFlat.get(flatId) || 0) + 1);
      }
      // One household per flat, in every block, elders included.
      expect([...householdsPerFlat.values()].every(n => n === 1), id).toBe(true);
      // No stray lifecycle bed without a flat inside the block.
      expect(sim.state.furniture[id].some(p => p.id.includes(':life-bed-') && !p.flatId), id).toBe(false);
    }
  });

  it('a household sharing one flat queues by its own bathroom door, not on the sofa', () => {
    const sim = new Simulation();
    sim.addPlayer('observer', 'Observer', 'male');
    sim.state.eventsEnabled = false;
    const day = 1;
    sim.state.minutes = day * 1440 + 500;
    for (const id of Object.keys(sim.state.npcs)) {
      if (!['pushpa', 'chetan'].includes(id)) delete sim.state.npcs[id];
    }
    const couple = Object.values(sim.state.npcs);
    const flat = flatForActor(couple[0], sim.state.furniture.home_garden,
      [...couple, ...Object.values(sim.state.players)])!;
    for (const npc of couple) {
      Object.assign(npc, {
        zone: 'home_garden', x: flat.entrance.x, y: flat.entrance.y,
        activity: 'Standing', shift: undefined, npcRoster: Array(7).fill(null),
        morningRoutine: { day, step: 0 },
      });
      npc.needs.hygiene = 40;
    }
    sim.tick(2.2);
    const waiting = couple.filter(n => n.activity.includes('Waiting for the bathroom'));
    const inBathroom = couple.filter(n => /Using the toilet|Brushing teeth|Taking a bath/.test(n.activity)
      || (n.target && Math.hypot(n.target.x - flat.bathroomDoor.x, n.target.y - flat.bathroomDoor.y) < 4));
    expect(waiting.length).toBe(1);
    expect(inBathroom.length).toBeGreaterThanOrEqual(1);
    const waiter = waiting[0];
    const point = waiter.target || waiter;
    // Near their own bathroom door, far from the sofa relax spot.
    expect(Math.hypot(point.x - flat.bathroomDoor.x, point.y - flat.bathroomDoor.y)).toBeLessThan(2.6);
    const sofa = sim.state.furniture.home_garden.find(p => p.kind === 'sofa' && p.flatId === flat.id)!;
    expect(Math.hypot(point.x - (sofa.x + 1.5), point.y - (sofa.y + 0.5))).toBeGreaterThan(3);
  });

  it('four apartment residents relax simultaneously at distinct reserved spots in their own flats', () => {
    const sim = new Simulation();
    sim.state.minutes = 19 * 60 + 30;
    const residents = ['food_courier', 'food_courier2', 'aarav', 'diya']
      .map(id => sim.state.npcs[id]);
    const everyone = [...Object.values(sim.state.npcs), ...Object.values(sim.state.players)];
    const goals = new Map<string, { point: { x: number; y: number }; activity: string }>();
    for (const resident of residents) {
      const flat = flatForActor(resident, sim.state.furniture.home_market, everyone)!;
      Object.assign(resident, { zone: 'home_market', x: flat.entrance.x, y: flat.entrance.y });
      resident.needs = { hunger: 90, water: 90, energy: 80, hygiene: 90, health: 100, social: 70 };
      const claimed = homeActivityThink(sim.state, resident,
        (a, _z, point, activity) => goals.set(a.id, { point, activity }), false);
      expect(claimed, resident.id).toBe(true);
      resident.target = goals.get(resident.id)!.point;
      resident.targetZone = 'home_market';
      resident.activity = goals.get(resident.id)!.activity;
    }
    const spotIds = residents.map(r => r.homeActivity?.spotId);
    expect(new Set(spotIds).size).toBe(4);
    const points = residents.map(r => goals.get(r.id)!.point);
    for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++)
      expect(Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y),
        `${residents[i].id}/${residents[j].id}`).toBeGreaterThan(0.9);
    const labelByKind: Record<string, RegExp> = {
      tv: /Watching TV on sofa|Relaxing on sofa/, pc: /Using PC at desk/, book: /Reading a book/,
      kitchen: /Making chai in kitchen/, dining: /Having chai at dining table/,
      plant: /Watering the plants/, nap: /Napping on bed/,
    };
    for (const resident of residents) {
      const flat = flatForActor(resident, sim.state.furniture.home_market, everyone)!;
      const point = goals.get(resident.id)!.point;
      expect(point.x, resident.id).toBeGreaterThanOrEqual(flat.x);
      expect(point.x, resident.id).toBeLessThan(flat.x + flat.w);
      expect(point.y, resident.id).toBeGreaterThanOrEqual(flat.y);
      expect(point.y, resident.id).toBeLessThan(flat.y + flat.h);
      expect(goals.get(resident.id)!.activity, resident.id)
        .toMatch(labelByKind[resident.homeActivity!.spotKind!]);
    }
  });

  it('sofa seat slots are reserved per cushion inside a shared flat', () => {
    const sim = new Simulation();
    sim.state.minutes = 19 * 60;
    const state = sim.state;
    const spots = homeActivitySpots('home_garden', state.furniture.home_garden)
      .filter(s => s.kind === 'tv');
    const [pushpa, chetan] = [state.npcs.pushpa, state.npcs.chetan];
    for (const npc of [pushpa, chetan]) Object.assign(npc, { zone: 'home_garden' });
    const first = chooseHomeSpot(state, pushpa, spots)!;
    pushpa.homeActivity = {
      day: 0, watched: 0, spotId: first.id, spotKind: 'tv',
      until: state.minutes + 60, seat: first.point,
    };
    pushpa.x = first.point.x; pushpa.y = first.point.y; pushpa.activity = first.activity;
    const second = chooseHomeSpot(state, chetan, spots)!;
    expect(second.id).not.toBe(first.id);
    expect(second.flatId).toBe(first.flatId); // same family flat, other cushion
    expect(Math.hypot(second.point.x - first.point.x, second.point.y - first.point.y))
      .toBeGreaterThanOrEqual(0.9);
  });

  it('migrates a V14 shared-room save to flats, preserving custom items and remapping beds', () => {
    const state = createState() as ReturnType<typeof createState> & { interiorLayoutVersion?: number };
    state.interiorLayoutVersion = 14;
    const custom: Prop = { id: 'bought-plant-1', kind: 'plant', name: 'My houseplant', x: 13, y: 14, w: 1, h: 1 };
    const movedDesk: Prop = {
      id: 'playerhome:desk', kind: 'desk', name: 'Home laptop', x: 12, y: 7, w: 2, h: 1, rotation: 180,
    };
    state.furniture.playerhome = [
      { id: 'playerhome:bed1', kind: 'bed', name: 'Your bed', x: 3, y: 3, w: 2, h: 3, bedReservedFor: 'players' },
      { id: 'playerhome:bed2', kind: 'bed', name: 'Household bed', x: 6, y: 3, w: 2, h: 3, bedReservedFor: 'aangan_grocer' },
      { id: 'playerhome:bed3', kind: 'bed', name: 'Household bed', x: 9, y: 3, w: 2, h: 3, bedReservedFor: 'aangan_server' },
      { id: 'playerhome:bed4', kind: 'bed', name: 'Household bed', x: 12, y: 3, w: 2, h: 3, bedReservedFor: 'aangan_taxi' },
      { id: 'playerhome:toilet', kind: 'toilet', name: 'Toilet', x: 20, y: 10, w: 1, h: 1 },
      { id: 'playerhome:sofa', kind: 'sofa', name: 'Relax together', x: 4, y: 10, w: 3, h: 1 },
      movedDesk, custom,
    ];
    state.npcs.aangan_grocer.sleepBedId = 'playerhome:bed2';
    Object.assign(state.npcs.aangan_grocer, { zone: 'playerhome', x: 6, y: 7 });
    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    const props = state.furniture.playerhome;
    // Old shared room is gone; flats are in.
    expect(props.some(p => p.id === 'playerhome:bed2')).toBe(false);
    expect(props.filter(p => p.kind === 'toilet').length).toBe(flatZones('playerhome').length);
    // Custom items survive, relocated inside the player's flat.
    const flat101 = flatZones('playerhome')[0];
    for (const id of ['bought-plant-1', 'playerhome:desk']) {
      const item = props.find(p => p.id === id)!;
      expect(item, id).toBeTruthy();
      expect(item.x).toBeGreaterThanOrEqual(flat101.x);
      expect(item.x).toBeLessThan(flat101.x + flat101.w);
      expect(item.y).toBeGreaterThanOrEqual(flat101.y);
      expect(item.y).toBeLessThan(flat101.y + flat101.h);
    }
    expect(props.find(p => p.id === 'playerhome:desk')?.rotation).toBe(180);
    // Resident remapped to their own flat's bed and entrance.
    const grocer = state.npcs.aangan_grocer;
    const grocerFlat = flatForActor(grocer, props, Object.values(state.npcs))!;
    expect(grocer.sleepBedId).toBe(`playerhome:${grocerFlat.id}-bed1`);
    expect(grocer.x).toBeGreaterThanOrEqual(grocerFlat.x);
    expect(grocer.x).toBeLessThan(grocerFlat.x + grocerFlat.w);
    const after = JSON.stringify(state);
    expect(migrateLayouts(state)).toBe(false);
    expect(JSON.stringify(state)).toBe(after);
  });
});
