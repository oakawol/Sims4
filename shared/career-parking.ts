import type { Actor, Vehicle, WorldState } from './types';

/** Petrol price per fuel percent; changes daily within 70%-160% of base. */
export const PETROL_BASE_PRICE = 2;
export function petrolPrice(day: number): number { const f = 1.15 + 0.45 * Math.sin(day * 1.7); return Math.round(PETROL_BASE_PRICE * Math.min(1.6, Math.max(0.7, f)) * 100) / 100; }
export function petrolExpensive(day: number): boolean { return petrolPrice(day) > PETROL_BASE_PRICE * 1.3; }

/** Good attendance promotes: +25% salary per level, up to level 5. */
export function recordWorkDay(actor: Actor, attended: boolean, onTime: boolean): boolean {
  actor.performance = (actor.performance || 0) + (attended ? (onTime ? 2 : 1) : -3);
  if (actor.performance >= 20 && (actor.jobLevel || 1) < 5) {
    actor.jobLevel = (actor.jobLevel || 1) + 1; actor.performance = 0;
    actor.salary = Math.round((actor.salary || 430) * 1.25);
    if (!actor.job.startsWith('Senior ')) actor.job = 'Senior ' + actor.job;
    actor.activity = 'Promoted at work'; return true;
  } return false;
}

export function parkingSpots(buildingId: string): number { return buildingId.includes('market') || buildingId === 'sarafa' ? 20 : buildingId.includes('office') ? 12 : 8; }
export function parkingSearchMinutes(occupied: number, spots: number): number { const r = spots ? occupied / spots : 1; return r >= 1 ? 15 : r >= 0.7 ? 5 : 0; }
export function tryPark(state: WorldState, buildingId: string, vehicle: Vehicle): { parked: boolean; searchMinutes: number; far: boolean } {
  const occupied = state.vehicles.filter(v => v.parking?.buildingId === buildingId).length;
  const spots = parkingSpots(buildingId); const searchMinutes = parkingSearchMinutes(occupied, spots);
  if (occupied >= spots) return { parked: false, searchMinutes, far: true };
  vehicle.parking = { x: vehicle.x, y: vehicle.y, road: { x: vehicle.x, y: vehicle.y }, facing: vehicle.facing, buildingId };
  return { parked: true, searchMinutes, far: false };
}
export function leaveParking(vehicle: Vehicle): void { vehicle.parking = undefined; }
