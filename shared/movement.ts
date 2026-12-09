import type { Actor, Vehicle } from './types';
/** World units per game minute; shared by prediction and resident journeys. */
export function vehicleSpeed(kind: string): number {
  return ({ scooter: 6, motorcycle: 8, bike: 8, auto: 5.8, hatchback: 7.2, sedan: 7.5, suv: 7,
    van: 6.5, pickup: 6.8, sports: 9.5, muscle: 10.5, supercar: 12, fireengine: 6, ambulance: 7.5, police: 8 } as Record<string, number>)[kind] || 7.5;
}
export function movementSpeed(actor: Actor, vehicle?: Vehicle, running = false): number {
  if (actor.ridingVehicleId || actor.activity === 'Recovering from an alcohol blackout' || actor.activity === 'Injured · awaiting ambulance') return 0;
  if (vehicle && (vehicle.fuel <= 0 || vehicle.health < 5)) return 0;
  const level = actor.intoxication?.level || 0;
  const bigHouse = !vehicle && ['playerhome', 'home_market', 'home_garden', 'home_station', 'home_lake'].includes(actor.zone);
  const speed = (vehicle ? vehicleSpeed(vehicle.kind) + Math.min(3, Math.max(0, ((vehicle.power || 150) - 150) / 200)) : running && actor.needs.energy >= 12 && level < 45 ? 5.2 : 3.1) * (bigHouse ? 1.5 : 1);
  return speed * (actor.needs.energy < 12 ? .5 : 1) * impairmentFactor(actor, !!vehicle);
}
export function impairmentFactor(actor: Actor, driving = false): number {
  const level = actor.intoxication?.level || 0;
  return level >= 75 ? driving ? .65 : .65 : level >= 45 ? driving ? .8 : .8 : level >= 20 ? .94 : 1;
}
/** Deterministic steering drift uses the authoritative clock in prediction too. */
export function impairedDirection(actor: Actor, dx: number, dy: number, at: number): { dx: number; dy: number } {
  const level = actor.intoxication?.level || 0;
  if (level < 45 || !actor.vehicle) return { dx, dy };
  const angle = Math.sin(at * 2.3 + actor.id.length) * (level >= 75 ? .38 : .18);
  return { dx: dx * Math.cos(angle) - dy * Math.sin(angle), dy: dx * Math.sin(angle) + dy * Math.cos(angle) };
}
