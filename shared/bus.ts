import type { Actor, WorldState, Vehicle } from './types';
import { chooseOwnVehicle } from './vehicle-service';

export const BUS_FARE = 20;
export const BUS_CAPACITY = 20;
export const TAXI_BASE_FARE = 80;

/** Bus stops are workplaces only, in a fixed route order. */
export function busStops(state: WorldState): string[] {
  const stops = [...new Set(Object.values(state.npcs).map(a => a.workplace).filter(Boolean))].sort();
  return stops;
}
export function busTimetable(): number[] { const t: number[] = []; for (let m = 360; m <= 1320; m += 30) t.push(m); return t; }
export function nextBusStop(stops: string[], current: string): string { const i = stops.indexOf(current); return stops[(i + 1) % stops.length]; }

export function boardBus(state: WorldState, actor: Actor, bus: Vehicle, stop: string): boolean {
  if (!busStops(state).includes(stop) || (bus.occupants||[]).length >= BUS_CAPACITY || actor.cash < BUS_FARE) return false;
  actor.cash -= BUS_FARE; (bus.occupants??=[]).push(actor.id); actor.zone = stop; actor.activity = 'Riding bus to work'; return true;
}
export function alightBus(actor: Actor, bus: Vehicle, stop: string): boolean {
  const i = (bus.occupants||[]).indexOf(actor.id); if (i < 0) return false;
  bus.occupants?.splice(i, 1); actor.zone = stop; actor.activity = 'Arrived by bus'; return true;
}

export type CommuteMode = 'own' | 'bus' | 'taxi' | 'walk';
/** Priority: own bike/car, then bus, then taxi, then walking short trips. */
export function commuteChoice(state: WorldState, actor: Actor, vehicles: Vehicle[], distance: number): CommuteMode {
  if (chooseOwnVehicle(actor, vehicles, distance)) return 'own';
  if (distance < 8) return 'walk';
  if (busStops(state).includes(actor.workplace)) return 'bus';
  return 'taxi';
}
