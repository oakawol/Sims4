import type { Actor, Vehicle, VehicleTheftCase, WorldState } from './types';

export const VEHICLE_THEFT_KIND = 'vehicle theft';
/** Owner who saw the theft reports fast; otherwise they discover it when
 * they check their parking spot (or after this long) and walk to the station. */
export const THEFT_DISCOVERY_MINUTES = 180;

const actorOf = (state: WorldState, id?: string): Actor | undefined =>
  id ? state.npcs[id] || state.players[id] : undefined;

/** Family = same household or married. Family may drive each other's vehicle. */
export function isFamily(state: WorldState, a: Actor, b: Actor): boolean {
  if (a.id === b.id) return true;
  if (a.householdId && a.householdId === b.householdId) return true;
  if (a.marriedTo === b.id || b.marriedTo === a.id) return true;
  return a.relationships[b.id]?.status === 'married' || b.relationships[a.id]?.status === 'married';
}

/** Clear permission exceptions: own vehicle, assigned vehicle, family of the
 * owner, or an owner-granted borrowing permission that has not expired. */
export function hasVehiclePermission(state: WorldState, actor: Actor, vehicle: Vehicle): boolean {
  if (vehicle.ownerId === actor.id || vehicle.assignedTo === actor.id) return true;
  if (vehicle.permission?.actorId === actor.id && vehicle.permission.until > state.minutes) return true;
  const owner = actorOf(state, vehicle.ownerId);
  return !!owner && isFamily(state, actor, owner);
}

/** Personal vehicle taken by someone without permission. Company/emergency
 * fleets keep their existing job restrictions and are not personal theft. */
export function isVehicleTheft(state: WorldState, actor: Actor, vehicle: Vehicle): boolean {
  if (!vehicle.ownerId || vehicle.companyId) return false;
  if (['ambulance', 'fireengine', 'police'].includes(vehicle.kind)) return false;
  return !hasVehiclePermission(state, actor, vehicle);
}

export function activeTheftCase(state: WorldState, vehicleId: string): VehicleTheftCase | undefined {
  return (state.vehicleTheftCases || []).find(c =>
    c.vehicleId === vehicleId && ['undiscovered', 'owner-reporting', 'reported'].includes(c.status));
}
export function theftCaseForThief(state: WorldState, thiefId: string): VehicleTheftCase[] {
  return (state.vehicleTheftCases || []).filter(c =>
    c.thiefId === thiefId && ['undiscovered', 'owner-reporting', 'reported'].includes(c.status));
}

/** Owner must not silently use/retrieve a vehicle someone else parked or
 * stole: it stays exactly where it was left until report + recovery. */
export function vehicleUnavailableToOwner(state: WorldState, vehicle: Vehicle): boolean {
  if (activeTheftCase(state, vehicle.id)) return true;
  const parkedBy = vehicle.parking?.parkedBy;
  if (!vehicle.parking?.manual || !parkedBy || parkedBy === vehicle.ownerId) return false;
  const parker = actorOf(state, parkedBy);
  return !parker || !hasVehiclePermission(state, parker, vehicle);
}

/** Open (or reuse) a theft case. The owner's remembered parking spot is the
 * discovery anchor and is never overwritten by the thief parking elsewhere. */
export function startVehicleTheft(
  state: WorldState, thief: Actor, vehicle: Vehicle, seenByOwner = false,
): VehicleTheftCase | undefined {
  if (!isVehicleTheft(state, thief, vehicle)) return undefined;
  const existing = activeTheftCase(state, vehicle.id);
  if (existing) {
    if (seenByOwner && existing.status === 'undiscovered') discoverTheft(state, existing, true);
    return existing;
  }
  const owner = actorOf(state, vehicle.ownerId);
  const remembered = owner?.parkedVehicle?.vehicleId === vehicle.id ? owner.parkedVehicle : undefined;
  const theftCase: VehicleTheftCase = {
    id: `theft-${vehicle.id}-${Math.round(state.minutes)}-${thief.id}`,
    vehicleId: vehicle.id, ownerId: vehicle.ownerId!, thiefId: thief.id,
    stolenAt: state.minutes,
    lastParked: remembered
      ? { x: remembered.x, y: remembered.y, facing: remembered.facing }
      : { x: vehicle.x, y: vehicle.y, facing: vehicle.facing },
    status: 'undiscovered', seenByOwner,
  };
  (state.vehicleTheftCases ??= []).push(theftCase);
  // Keep the save bounded; recovered history is the newest 40 cases.
  if (state.vehicleTheftCases.length > 60) {
    const active = state.vehicleTheftCases.filter(c => ['undiscovered', 'owner-reporting', 'reported'].includes(c.status));
    const done = state.vehicleTheftCases.filter(c => !active.includes(c)).slice(-Math.max(0, 60 - active.length));
    state.vehicleTheftCases = [...done, ...active];
  }
  vehicle.theftCaseId = theftCase.id;
  if (seenByOwner) discoverTheft(state, theftCase, true);
  return theftCase;
}

export function discoverTheft(state: WorldState, theftCase: VehicleTheftCase, seenByOwner = false): void {
  if (theftCase.status !== 'undiscovered') return;
  theftCase.status = 'owner-reporting';
  theftCase.discoveredAt = state.minutes;
  theftCase.seenByOwner = seenByOwner || theftCase.seenByOwner;
  // Seen theft: owner heads to the station at once. Unseen: they still walk
  // there; the report registers on arrival, never instantly from thin air.
  theftCase.reportAt = state.minutes + (theftCase.seenByOwner ? 2 : 5);
}

/** Deterministic rare night-time NPC (gang) vehicle theft, same case flow
 * as a player theft. One active case per thief, week-long cooldown. */
export function shouldNpcStealVehicle(state: WorldState, actor: Actor, vehicle: Vehicle): boolean {
  const minute = ((state.minutes % 1440) + 1440) % 1440;
  if (!(minute >= 1380 || minute < 240)) return false;
  if (!actor.gangResident || actor.vehicle || actor.wanted > 0) return false;
  if (actor.jailUntil > state.minutes || actor.hospitalUntil > state.minutes || actor.needs.health <= 30) return false;
  if (vehicle.driver || vehicle.zone !== 'town' || !isVehicleTheft(state, actor, vehicle)) return false;
  if (theftCaseForThief(state, actor.id).length) return false;
  if ((actor.crimeMemory || []).some(m => m.kind === VEHICLE_THEFT_KIND && state.minutes - m.at < 7 * 1440)) return false;
  const day = Math.floor(state.minutes / 1440);
  const hash = [...`${actor.id}:${day}`].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return hash % 5 === 0;
}
