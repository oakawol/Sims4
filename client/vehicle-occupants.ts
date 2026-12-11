/**
 * Who is drawn while inside a vehicle.
 *
 * Open two-wheelers (bike / scooter / motorcycle): driver AND passenger sit
 * in the open, so their sprite (seated pose), nameplate stay visible.
 * Everything enclosed — car, hatchback, sedan, SUV, police, ambulance,
 * fire engine, school bus, van, pickup, taxi cab and auto rickshaw (canopy
 * cabin) — hides the occupant completely: no sprite/shadow standing on the
 * roof, no nameplate, no activity box, no speech bubble.
 */
export const OPEN_VEHICLE_KINDS = new Set(['bike', 'scooter', 'motorcycle']);

export const isOpenVehicleKind = (kind?: string | null): boolean =>
  !!kind && OPEN_VEHICLE_KINDS.has(kind.toLowerCase());

/** Unknown kinds are treated as enclosed: a stale/foreign vehicle id must
 *  never leave a person standing on a roof. */
export const isEnclosedVehicleKind = (kind?: string | null): boolean => !isOpenVehicleKind(kind);

export interface OccupantActor {
  id?: string;
  vehicle?: string;
  ridingVehicleId?: string;
}

export interface OccupantVehicle {
  id: string;
  kind: string;
  driver?: string;
  occupants?: string[];
}

/** The vehicle an actor is inside, however the sim recorded it: driving
 *  (`actor.vehicle`), riding as passenger (`actor.ridingVehicleId`), or
 *  listed on the vehicle itself (`driver` / `occupants[]` — school-bus
 *  kids, Mayor SUV guards, ambulance crew). */
export function vehicleForActor<T extends OccupantVehicle>(
  actor: OccupantActor, vehicles: readonly T[] | undefined,
): T | undefined {
  if (!vehicles?.length) return undefined;
  const wanted = actor.vehicle || actor.ridingVehicleId;
  if (wanted) {
    const found = vehicles.find(v => v.id === wanted);
    if (found) return found;
  }
  const actorId = actor.id;
  if (!actorId) return undefined;
  return vehicles.find(v => v.driver === actorId || v.occupants?.includes(actorId));
}

export const vehicleKindForActor = (
  actor: OccupantActor, vehicles: readonly OccupantVehicle[] | undefined,
): string | undefined => vehicleForActor(actor, vehicles)?.kind;

/** True when the actor is inside any vehicle (driver or passenger). */
export const inVehicle = (
  actor: OccupantActor, vehicles?: readonly OccupantVehicle[],
): boolean => !!(actor.vehicle || actor.ridingVehicleId || vehicleForActor(actor, vehicles));

/**
 * Should this actor's sprite/labels be drawn?
 * - On foot: yes.
 * - On an open two-wheeler (driver or passenger): yes, seated.
 * - Inside anything enclosed (or an unresolvable vehicle): no.
 * Pass `vehicleKind` when already resolved; otherwise it is looked up
 * from `vehicles` (including `occupants[]`-only passengers).
 */
export function occupantVisible(
  actor: OccupantActor,
  vehicleKind?: string | null,
  vehicles?: readonly OccupantVehicle[],
): boolean {
  const kind = vehicleKind ?? vehicleKindForActor(actor, vehicles);
  if (kind === undefined || kind === null) {
    // No vehicle resolved: visible on foot, hidden if the actor claims to
    // be driving/riding something we cannot see (never roof-standing).
    return !(actor.vehicle || actor.ridingVehicleId);
  }
  return isOpenVehicleKind(kind);
}
