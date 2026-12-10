import { describe, expect, it } from 'vitest';
import { building, CAREERS, createState, TOWN } from '../shared/world';
import { isOpen } from '../shared/pathfinding';
import type { Actor, Role } from '../shared/types';
import { isWorkstation } from '../shared/workplace';
import { propDistance } from '../shared/work';
import { ensureGangWorld, GANGS } from '../shared/gang-world';
import { buildingWaypoint, navigationView, resolveWaypoint, townPoint, type Waypoint } from '../client/navigation';

function town() {
  const state = createState();
  const player: Actor = { ...structuredClone(state.npcs.rahul), id: 'navigation-player', name: 'Navigator', zone: 'playerhome', home: 'playerhome', workplace: 'office', role: 'coder', x: 12, y: 16, online: true };
  state.players[player.id] = player;
  return { state, player };
}
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('navigation coordinates, live targets and route legs', () => {
  it.each(Object.keys(CAREERS) as Role[])('guides %s through its interior to a reachable, usable workstation', role => {
    const { state, player } = town(), job = CAREERS[role], room = building(job.buildingId)!;
    Object.assign(player, { role, workplace: room.id, zone: room.id, ...room.interior.spawn });
    const view = navigationView(state, player, { ...buildingWaypoint(room.id, 'work')!, followJob: true });
    const stations = state.furniture[room.id].filter(prop => isWorkstation(player, prop));
    expect(view.route.length).toBeGreaterThan(0);
    const endpoint = view.route.at(-1)!;
    expect(stations.some(station => propDistance(endpoint, station) < 2.5)).toBe(true);
    expect(view.work).toEqual(view.waypoint);
    for (const point of view.route) expect(isOpen(room.id, point.x, point.y, state.furniture[room.id])).toBe(true);
    Object.assign(player, endpoint);
    expect(navigationView(state, player, buildingWaypoint(room.id, 'work')).instruction).toMatch(/workstation/i);
  });

  it('guides a courier to the delivery counter and marks the next collection after handoff', () => {
    const { state, player } = town(), destination = building('grocer')!;
    Object.assign(player, { role: 'courier', workplace: 'garage', delivery: destination.id, zone: destination.id, ...destination.interior.spawn });
    const work = { ...buildingWaypoint('garage', 'work')!, followJob: true };
    const view = navigationView(state, player, work), counter = state.furniture.grocer.find(prop => prop.kind === 'counter')!;
    expect(propDistance(view.route.at(-1)!, counter)).toBeLessThan(2.5);
    expect(view.delivery).toEqual(view.waypoint);
    expect(view.waypointLabel).toMatch(/Delivery/);
    delete player.delivery;
    expect(resolveWaypoint(work, state, player)).toMatchObject({ buildingId: 'garage', kind: 'work' });
    expect(navigationView(state, player, work).instruction).toMatch(/exit/i);
  });

  it('reports a removed or blocked workstation instead of treating the room entrance as work', () => {
    const { state, player } = town(), room = building('office')!;
    Object.assign(player, { zone: room.id, ...room.interior.spawn });
    state.furniture.office = state.furniture.office.filter(prop => prop.kind !== 'desk');
    const view = navigationView(state, player, buildingWaypoint('office', 'work'));
    expect(view.route).toEqual([]);
    expect(view.waypoint).toBeUndefined();
    expect(view.instruction).toMatch(/no reachable workstation/i);
  });

  it('marks a known building at its real town entrance with its requested purpose', () => {
    const office = building('office')!, point = buildingWaypoint(office.id, 'work');
    expect(point).toMatchObject({ ...office.door, buildingId: office.id, zone: 'town', kind: 'work' });
    expect(point!.label).toBe(office.name);
    expect(buildingWaypoint('missing-building')).toBeUndefined();
  });

  it('projects interiors through their building entrance rather than interpreting room coordinates as town coordinates', () => {
    const room = building('office')!, indoor = { x: 3, y: 6, zone: room.id };
    expect(townPoint(indoor)).toMatchObject(room.door);
    expect(indoor).toEqual({ x: 3, y: 6, zone: 'office' });
    expect(townPoint({ x: 74.25, y: 58, zone: 'town' })).toMatchObject({ x: 74.25, y: 58 });
    expect(townPoint({ x: 3, y: 6, zone: 'missing-room' })).toBeUndefined();
  });

  it('guides an indoor player to their own exit before showing a destination in another zone', () => {
    const { state, player } = town(); Object.assign(player, { x: 5.4, y: 9 });
    const view = navigationView(state, player, buildingWaypoint('office', 'work'));
    const room = building(player.zone)!;
    expect(view.zone).toBe(room.id); expect(view.width).toBe(room.interior.width); expect(view.height).toBe(room.interior.height);
    expect(view.props).toEqual(state.furniture[room.id]); expect(view.hasWaypoint).toBe(true);
    expect(view.instruction).toMatch(/exit|leave/i);
    expect(distance(view.waypoint!, room.interior.spawn)).toBeLessThan(2);
    expect(view.route.length).toBeGreaterThan(0);
    for (const point of view.route) {
      expect(point.x).toBeLessThan(view.width); expect(point.y).toBeLessThan(view.height);
      expect(isOpen(room.id, point.x, point.y, state.furniture[room.id])).toBe(true);
    }
  });

  it('uses the restaurant street exit even when its bathroom door is listed first', () => {
    const { state, player } = town();
    Object.assign(player, { zone: 'cafe', x: 10, y: 15 });
    const props = state.furniture.cafe, exit = props.find(p => p.id === 'cafe:exit')!;
    expect(props.find(p => p.kind === 'door')!.id).toBe('cafe:bath-door');
    const destination = buildingWaypoint('office', 'work');
    const view = navigationView(state, player, destination);
    expect(view.waypoint).toMatchObject({ x: exit.x, y: exit.y });
    expect(view.instruction).toMatch(/exit/i);
    expect(view.route.length).toBeGreaterThan(0);
    expect(distance(view.route.at(-1)!, building('cafe')!.interior.spawn)).toBeLessThan(.1);
    // Decorated saves may be missing an exit prop; an unrelated doorway is never the fallback.
    state.furniture.cafe = props.filter(p => p.id !== exit.id);
    const fallback = navigationView(state, player, destination);
    expect(fallback.waypoint).toMatchObject(building('cafe')!.interior.spawn);
    expect(fallback.route.length).toBeGreaterThan(0);
  });

  it('keeps a same-room pin exact and routes to it using the saved floor plan', () => {
    const { state, player } = town(), pin: Waypoint = { x: 5.4, y: 5.4, zone: player.zone, kind: 'pin', label: 'Meet here' };
    const before = structuredClone(pin), view = navigationView(state, player, pin);
    expect(view.hasWaypoint).toBe(true); expect(view.zone).toBe(player.zone);
    expect(view.waypoint).toMatchObject({ x: pin.x, y: pin.y });
    expect(view.route.length).toBeGreaterThan(0);
    expect(distance(view.route.at(-1)!, pin)).toBeLessThan(.1);
    expect(pin).toEqual(before);
    expect(view.distance).toBeGreaterThanOrEqual(distance(player, pin));
  });

  it('shows an interior target entrance outdoors, then switches to the exact local target after entry', () => {
    const { state, player } = town(), office = building('office')!;
    const target: Waypoint = { x: 10.25, y: 15.4, zone: 'office', kind: 'pin', label: 'Office meeting point' };
    Object.assign(player, { zone: 'town', x: 80, y: 27 });
    const outside = navigationView(state, player, target);
    expect(outside.zone).toBe('town'); expect(outside.width).toBe(TOWN.width); expect(outside.height).toBe(TOWN.height);
    expect(outside.waypoint).toMatchObject(office.door);
    expect(outside.instruction).toMatch(/office|Narmada|enter/i);
    Object.assign(player, { zone: office.id, ...office.interior.spawn });
    const inside = navigationView(state, player, target);
    expect(inside.zone).toBe('office'); expect(inside.waypoint).toMatchObject({ x: target.x, y: target.y });
    expect(distance(inside.route.at(-1)!, target)).toBeLessThan(.1);
  });

  it('follows the current parcel destination and returns to the workplace after handoff', () => {
    const { state, player } = town();
    player.zone = 'office';
    const work: Waypoint = { ...buildingWaypoint('office', 'work')!, followJob: true };
    expect(resolveWaypoint(work, state, player)).toMatchObject({ buildingId: 'office', kind: 'work' });
    player.delivery = 'grocer';
    expect(resolveWaypoint(work, state, player)).toMatchObject({ ...building('grocer')!.door, buildingId: 'grocer', kind: 'delivery' });
    player.delivery = 'cafe';
    expect(resolveWaypoint(work, state, player)).toMatchObject({ ...building('cafe')!.door, buildingId: 'cafe', kind: 'delivery' });
    delete player.delivery;
    expect(resolveWaypoint(work, state, player)).toMatchObject({ buildingId: 'office', kind: 'work' });
    player.workplace = '';
    expect(resolveWaypoint(work, state, player)).toBeUndefined();
  });

  it('guides a developer to the home laptop and returns to the office when the weekly home allowance is used', () => {
    const { state, player } = town();
    Object.assign(player, { x: 5.4, y: 9 });
    state.minutes = 600;
    const work: Waypoint = { ...buildingWaypoint('office', 'work')!, followJob: true };
    const homeView = navigationView(state, player, work);
    const desk = state.furniture[player.home].find(prop => prop.id === 'playerhome:flat101-desk')!;
    expect(resolveWaypoint(work, state, player)).toMatchObject({ buildingId: player.home, kind: 'work' });
    expect(homeView.route.length).toBeGreaterThan(0);
    expect(propDistance(homeView.route.at(-1)!, desk)).toBeLessThan(2.5);
    expect(homeView.workWaypoint?.buildingId).toBe(player.home);
    for (const point of homeView.route) expect(isOpen(player.home, point.x, point.y, state.furniture[player.home])).toBe(true);
    player.remoteWork = { week: 0, days: [0, 1], verifiedDays: [0, 1] };
    state.minutes = 2 * 1440 + 600;
    expect(resolveWaypoint(work, state, player)).toMatchObject({ buildingId: 'office', kind: 'work' });
    expect(navigationView(state, player, work).instruction).toMatch(/exit/i);
    // The second home day remains available for more tasks on that same date.
    state.minutes = 1440 + 600;
    expect(resolveWaypoint(work, state, player)).toMatchObject({ buildingId: player.home, kind: 'work' });
  });

  it('tracks a resident across live movement and room changes without modifying the original pin', () => {
    const { state, player } = town(), resident = state.npcs.rahul;
    const pin: Waypoint = { x: 0, y: 0, zone: 'town', kind: 'resident', targetId: resident.id };
    Object.assign(resident, { zone: 'town', x: 74, y: 58 });
    expect(resolveWaypoint(pin, state, player)).toMatchObject({ x: 74, y: 58, zone: 'town' });
    Object.assign(resident, { zone: 'office', x: 4, y: 12 });
    const moved = resolveWaypoint(pin, state, player)!;
    expect(moved).toMatchObject({ x: 4, y: 12, zone: 'office' });
    expect(townPoint(moved)).toMatchObject(building('office')!.door);
    expect(pin).toMatchObject({ x: 0, y: 0, zone: 'town' });
    delete state.npcs[resident.id];
    expect(resolveWaypoint(pin, state, player)).toBeUndefined();
  });

  it('resolves moving cars and indoor pets to their latest positions', () => {
    const { state, player } = town(), car = state.vehicles[0], pet = state.animals[0];
    const carPin: Waypoint = { x: 1, y: 1, kind: 'vehicle', targetId: car.id };
    Object.assign(car, { x: 27, y: 58, zone: 'town' });
    expect(resolveWaypoint(carPin, state, player)).toMatchObject({ x: 27, y: 58, zone: 'town' });
    Object.assign(pet, { x: 10, y: 15, zone: 'playerhome' });
    const petPin: Waypoint = { x: 1, y: 1, kind: 'pet', targetId: pet.id };
    expect(resolveWaypoint(petPin, state, player)).toMatchObject({ x: 10, y: 15, zone: 'playerhome' });
    state.vehicles = []; state.animals = [];
    expect(resolveWaypoint(carPin, state, player)).toBeUndefined(); expect(resolveWaypoint(petPin, state, player)).toBeUndefined();
  });

  it.each(Object.values(GANGS))('marks $name recruiter at the public meeting point before underground discovery and follows their live position afterwards', gang => {
    const { state, player } = town(); ensureGangWorld(state);
    Object.assign(player, { zone: 'town', x: 80, y: 27, discoveredGangs: [], gangCareer: undefined });
    const recruiter = state.npcs[gang.recruiterId];
    Object.assign(recruiter, { zone: gang.roomId, x: 16, y: 20 });
    const pin: Waypoint = { x: recruiter.x, y: recruiter.y, zone: recruiter.zone, kind: 'resident', targetId: recruiter.id };
    const before = structuredClone(pin), meeting = resolveWaypoint(pin, state, player)!;
    expect(meeting).toMatchObject({ ...gang.entrance, zone: 'town', kind: 'resident', targetId: recruiter.id, meetingPoint: true });
    expect(meeting.buildingId).toBeUndefined();
    expect(meeting.label).toBe(`${recruiter.name} · street meeting point`);
    const view = navigationView(state, player, meeting);
    expect(view.hasWaypoint).toBe(true); expect(view.waypoint).toEqual(gang.entrance);
    expect(view.route.length).toBeGreaterThan(1);
    expect(view.instruction).toMatch(/meeting|20:00|recruit/i);
    expect(player.discoveredGangs).toEqual([]); expect(pin).toEqual(before);

    Object.assign(recruiter, { zone: 'town', x: 74, y: 58 });
    const outside = resolveWaypoint(meeting, state, player)!;
    expect(outside).toMatchObject({ x: 74, y: 58, zone: 'town', label: recruiter.name });
    expect(outside.meetingPoint).toBeFalsy();
    Object.assign(recruiter, { zone: gang.roomId, x: 16, y: 20 });
    player.discoveredGangs = [gang.id];
    const discovered = resolveWaypoint(outside, state, player)!;
    expect(discovered).toMatchObject({ x: 16, y: 20, zone: gang.roomId, label: recruiter.name });
    expect(discovered.meetingPoint).toBeFalsy();
    expect(townPoint(discovered)).toEqual(gang.entrance);
    Object.assign(player, { zone: gang.roomId, ...building(gang.roomId)!.interior.spawn });
    expect(navigationView(state, player, discovered).waypoint).toEqual({ x: 16, y: 20 });
  });

  it('keeps other underground residents private until discovery while allowing public streets and current members', () => {
    const { state, player } = town(); ensureGangWorld(state);
    const gang = GANGS.malwa, crew = state.npcs.malwa_lab;
    Object.assign(player, { discoveredGangs: [], gangCareer: undefined });
    Object.assign(crew, { zone: gang.roomId, x: 16, y: 20 });
    const pin: Waypoint = { x: crew.x, y: crew.y, zone: crew.zone, kind: 'resident', targetId: crew.id };
    expect(resolveWaypoint(pin, state, player)).toBeUndefined();
    expect(navigationView(state, player, pin).hasWaypoint).toBe(false);
    expect(player.discoveredGangs).toEqual([]);
    player.gangCareer = { gang: gang.id, joinedAt: state.minutes };
    expect(resolveWaypoint(pin, state, player)).toMatchObject({ zone: gang.roomId, x: 16, y: 20 });
    delete player.gangCareer;
    Object.assign(crew, { zone: 'town', x: 74, y: 58 });
    expect(resolveWaypoint(pin, state, player)).toMatchObject({ zone: 'town', x: 74, y: 58, label: crew.name });
  });

  it.each([
    { x: NaN, y: 58, zone: 'town' }, { x: 27, y: Infinity, zone: 'town' },
    { x: -3, y: 58, zone: 'town' }, { x: TOWN.width + 1, y: 58, zone: 'town' },
    { x: 27, y: -3, zone: 'town' }, { x: 27, y: TOWN.height + 1, zone: 'town' },
    { x: -3, y: 6, zone: 'office' }, { x: 4, y: -3, zone: 'office' },
    { x: 30, y: 6, zone: 'office' }, { x: 4, y: 30, zone: 'office' },
    { x: 4, y: 6, zone: 'missing-room' },
  ])('rejects an invalid pin without drawing a misleading route: %j', pin => {
    const { state, player } = town();
    expect(resolveWaypoint(pin, state, player)).toBeUndefined();
    const view = navigationView(state, player, pin);
    expect(view.hasWaypoint).toBe(false); expect(view.route).toEqual([]); expect(view.waypoint).toBeUndefined();
  });

  it('keeps the local floor plan and clears its route when no destination is selected', () => {
    const { state, player } = town(), view = navigationView(state, player, undefined);
    expect(view.zone).toBe(player.zone); expect(view.hasWaypoint).toBe(false);
    expect(view.waypoint).toBeUndefined(); expect(view.route).toEqual([]);
    expect(view.homeWaypoint).toMatchObject({ buildingId: player.home, kind: 'home' });
    expect(view.workWaypoint).toMatchObject({ buildingId: player.home, kind: 'work' });
  });
});
