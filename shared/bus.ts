import type { Actor, WorldState, Vehicle } from './types';
import { building } from './world';
import { chooseRoadsideStop } from './parking';
import { findPath } from './pathfinding';
import { chooseOwnVehicle } from './vehicle-service';

export const BUS_FARE = 20;
export const BUS_CAPACITY = 20;
export const TAXI_BASE_FARE = 80;
export const BUS_ID = 'city-bus';
export const BUS_WORKPLACE = 'garage';

export interface BusHooks {
  transaction?(actor: Actor, amount: number, reason: string): void;
  ledger?(actor: Actor, amount: number, reason: string): void;
  settleFare?(fare: number): void;
}

/** Physical bus stops are workplace buildings, garage (depot) first. */
export function busStops(state: WorldState): string[] {
  const stops = [...new Set(Object.values(state.npcs).map(a => a.workplace).filter(Boolean))].sort();
  return [BUS_WORKPLACE, ...stops.filter(s => s !== BUS_WORKPLACE)];
}
export function busTimetable(): number[] { const t: number[] = []; for (let m = 360; m <= 1320; m += 30) t.push(m); return t; }
export function nextBusStop(stops: string[], current: string): string { const i = stops.indexOf(current); return stops[(i + 1) % stops.length]; }

/** Roadside point where the physical bus actually stops for a workplace. */
export function busStopPoint(state: WorldState, stop: string): { x: number; y: number; facing: string } {
  const place = building(stop);
  const door = place ? place.door : { x: 50, y: 50 };
  const spot = chooseRoadsideStop({ ...state, vehicles: [] }, stop, BUS_ID);
  return spot ? { x: spot.x, y: spot.y, facing: spot.facing } : { x: door.x, y: door.y, facing: 'right' };
}

/** Create the physical city bus at its garage workplace if missing (live saves). */
export function ensureBus(state: WorldState): Vehicle {
  let bus = state.vehicles.find(v => v.id === BUS_ID);
  if (!bus) {
    const point = busStopPoint(state, BUS_WORKPLACE);
    bus = { id: BUS_ID, kind: 'bus', name: 'City Bus', color: 0x2e7d6b, x: point.x, y: point.y, facing: point.facing, zone: 'town', fuel: 100, health: 100, occupants: [], companyId: BUS_WORKPLACE } as Vehicle;
    state.vehicles.push(bus);
  }
  bus.occupants ??= [];
  (bus as any).busRoute ??= { stopIndex: 0, dwell: 0, path: [] };
  return bus;
}

function actors(state: WorldState): Actor[] { return [...Object.values(state.players), ...Object.values(state.npcs)]; }
function dist(a: { x: number; y: number }, b: { x: number; y: number }): number { return Math.hypot(a.x - b.x, a.y - b.y); }

function board(state: WorldState, bus: Vehicle, actor: Actor, hooks: BusHooks): boolean {
  if ((bus.occupants ?? []).includes(actor.id) || (bus.occupants ?? []).length >= BUS_CAPACITY) return false;
  if (actor.cash + actor.bank < BUS_FARE) return false;
  const cash = Math.min(actor.cash, BUS_FARE);
  if (cash > 0) { if (hooks.transaction) hooks.transaction(actor, -cash, 'Bus fare'); else actor.cash -= cash; }
  if (cash < BUS_FARE) { actor.bank -= BUS_FARE - cash; hooks.ledger?.(actor, -(BUS_FARE - cash), 'Bus fare'); }
  hooks.settleFare?.(BUS_FARE);
  bus.occupants = [...(bus.occupants ?? []), actor.id];
  actor.ridingVehicleId = BUS_ID; actor.zone = 'town'; actor.x = bus.x; actor.y = bus.y;
  actor.activity = 'Riding bus to ' + (building(actor.busDestination ?? '')?.name ?? actor.busDestination);
  return true;
}

function alight(state: WorldState, bus: Vehicle, actor: Actor, stop: string): void {
  bus.occupants = (bus.occupants ?? []).filter(id => id !== actor.id);
  delete actor.ridingVehicleId; delete actor.busDestination;
  const place = building(stop);
  actor.zone = 'town';
  if (place) { actor.x = place.door.x; actor.y = place.door.y; }
  actor.activity = 'Arrived by bus at ' + (place?.name ?? stop);
}

/** Ask for a bus to a workplace stop. No teleport: wait at a stop, ride, alight at its door. */
export function requestBus(state: WorldState, actor: Actor, destination: string, hooks: BusHooks = {}): string {
  const stops = busStops(state);
  if (!stops.includes(destination)) return 'The city bus only stops at workplaces: ' + stops.join(', ') + '.';
  if (actor.cash + actor.bank < BUS_FARE) return 'You need ' + BUS_FARE + ' for the bus fare.';
  const bus = ensureBus(state);
  actor.busDestination = destination;
  actor.activity = 'Waiting for bus to ' + (building(destination)?.name ?? destination);
  const route = (bus as any).busRoute;
  const here = stops[route.stopIndex % stops.length];
  if (route.dwell > 0 && actor.zone === 'town' && dist(actor, busStopPoint(state, here)) < 7 && here !== destination && board(state, bus, actor, hooks)) return 'Boarded the city bus to ' + (building(destination)?.name ?? destination) + '.';
  return 'Wait at a workplace bus stop; the city bus will take you to ' + (building(destination)?.name ?? destination) + ' for ' + BUS_FARE + '.';
}

export function boardBus(state: WorldState, actor: Actor, busOrStop: string | Vehicle, stopOrHooks: string | BusHooks = {}, hooks: BusHooks = {}): boolean { if (typeof busOrStop === 'string') return requestBus(state, actor, busOrStop, stopOrHooks as BusHooks).startsWith('Boarded'); const bus = busOrStop; if (!state.vehicles.includes(bus)) state.vehicles.push(bus); actor.busDestination = stopOrHooks as string; return board(state, bus, actor, hooks); }
export function alightBus(state: WorldState, actor: Actor): string {
  const bus = ensureBus(state);
  if (!(bus.occupants ?? []).includes(actor.id)) return 'You are not on the bus.';
  const stops = busStops(state); const route = (bus as any).busRoute;
  alight(state, bus, actor, stops[route.stopIndex % stops.length]);
  return actor.activity;
}

/** Drive the physical bus between workplace stops; board/alight at each stop. */
export function tickBus(state: WorldState, gm: number, hooks: BusHooks = {}): void {
  const bus = ensureBus(state);
  const stops = busStops(state);
  const route = (bus as any).busRoute as { stopIndex: number; dwell: number; path: { x: number; y: number }[] };
  const minute = state.minutes % 1440;
  const inService = minute >= 360 && minute <= 1320;
  const driver = actors(state).find(a => a.job === 'Bus driver');
  if (driver && inService) { bus.driver = driver.id; driver.zone = 'town'; driver.x = bus.x; driver.y = bus.y; driver.activity = 'Driving city bus route'; }
  else if (bus.driver && !actors(state).some(a => a.id === bus.driver && a.vehicle === BUS_ID)) delete bus.driver;
  const sync = () => { for (const id of bus.occupants ?? []) { const a = actors(state).find(x => x.id === id); if (a) { a.zone = 'town'; a.x = bus.x; a.y = bus.y; } } if (driver && inService) { driver.x = bus.x; driver.y = bus.y; } };
  if (route.dwell > 0) { route.dwell -= gm; sync(); return; }
  const targetStop = inService ? stops[route.stopIndex % stops.length] : BUS_WORKPLACE;
  const target = busStopPoint(state, targetStop);
  if (!route.path.length && dist(bus, target) > 0.6) route.path = findPath('town', { x: bus.x, y: bus.y }, target, undefined, true) ?? [];
  let budget = 5 * gm;
  while (budget > 0) {
    const next = route.path[0] ?? target;
    const d = dist(bus, next);
    if (d <= Math.max(budget, 0.05)) { bus.x = next.x; bus.y = next.y; budget -= d; route.path.shift(); if (!route.path.length) break; }
    else { const dx = next.x - bus.x; const dy = next.y - bus.y; bus.x += dx / d * budget; bus.y += dy / d * budget; bus.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'); budget = 0; }
  }
  sync();
  if (dist(bus, target) <= 0.6) {
    bus.x = target.x; bus.y = target.y; bus.facing = target.facing; route.path = []; route.dwell = 1.5;
    for (const id of [...(bus.occupants ?? [])]) { const a = actors(state).find(x => x.id === id); if (a && a.busDestination === targetStop) alight(state, bus, a, targetStop); }
    if (inService) for (const a of actors(state)) { if (a.busDestination && a.busDestination !== targetStop && a.zone === 'town' && a.ridingVehicleId !== BUS_ID && dist(a, target) < 7) board(state, bus, a, hooks); }
    route.stopIndex = (route.stopIndex + 1) % stops.length;
    sync();
  }
}

export type CommuteMode = 'walk' | 'bus' | 'taxi' | 'own-vehicle';
export function commuteChoice(state: WorldState, actor: Actor, destination: string | Vehicle[], distance: number): CommuteMode {
  if (distance < 15) return 'walk';
  if (chooseOwnVehicle(actor, state.vehicles, distance)) return 'own-vehicle';
  if ((Array.isArray(destination) || busStops(state).includes(destination)) && actor.cash + actor.bank >= BUS_FARE) return 'bus';
  return 'taxi';
}
