import type { Actor, WorldState } from './types';

/** Personal wanted level (1-5 stars). Gang heat is tracked separately in
 * gang state and is never read or cleared by this module. */
export function crimeSeverity(kind: string): number {
  const k = kind.toLowerCase();
  if (/murder|heist|arson|shoot|gun assault/.test(k)) return 3;
  if (/vehicle theft|atm|assault|rangdari|drug|gang/.test(k)) return 2;
  return 1;
}
export function desiredOfficers(wanted: number, searching = false): number {
  // Last-known-location search scales much harder than a visual chase:
  // 1★ up to 2, 2★ 3-4, 3★ 5-6, 4★/5★ the whole 20-officer force.
  if (searching) return wanted >= 4 ? 20 : wanted >= 3 ? 6 : wanted >= 2 ? 4 : wanted >= 1 ? 2 : 0;
  return wanted >= 5 ? 6 : wanted >= 4 ? 4 : wanted >= 3 ? 2 : 1;
}
export function searchOfficers(wanted: number): number { return desiredOfficers(wanted, true); }
/** Unseen minutes needed to shed one star (hiding indoors counts double). */
export function decayMinutes(wanted: number): number {
  return [0, 50, 70, 100, 140, 190][Math.max(0, Math.min(5, Math.floor(wanted)))] || 25;
}
export function wantedFine(wanted: number): number { return 200 + Math.max(0, wanted - 1) * 300; }
export function wantedSentence(wanted: number): number { return 90 + Math.max(0, wanted) * 40; }

/** Remove every trace of the retired city bus from a saved town: the vehicle,
 * its passengers/driver links, and the bus-driver job (reassigned to taxi
 * duty at the same garage so the resident keeps work and pay). */
export function removeBusFromState(state: WorldState): void {
  const busIds = new Set(state.vehicles.filter(v => v.kind === 'bus' || v.id === 'city-bus' || (v as any).busRoute).map(v => v.id));
  if (busIds.size) state.vehicles = state.vehicles.filter(v => !busIds.has(v.id));
  for (const actor of [...Object.values(state.players || {}), ...Object.values(state.npcs || {})] as Actor[]) {
    if (actor.vehicle && busIds.has(actor.vehicle)) delete actor.vehicle;
    if (actor.ridingVehicleId && busIds.has(actor.ridingVehicleId)) {
      delete actor.ridingVehicleId;
      actor.zone = 'town';
      if (/bus/i.test(actor.activity || '')) actor.activity = 'Walking (bus service ended)';
    }
    delete (actor as any).busDestination;
    if (actor.job === 'Bus driver') {
      actor.job = 'Taxi driver';
      actor.workplace = 'garage';
      if (/bus/i.test(actor.activity || '')) actor.activity = 'Waiting for taxi fares at Patel Motors';
    }
  }
  for (const vehicle of state.vehicles) delete (vehicle as any).busRoute;
}
