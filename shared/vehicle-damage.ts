import type { Vehicle, WorldState } from './types';

export type VehicleDamageState = 'pristine' | 'dented' | 'wrecked';
export type DentSide = 'front' | 'rear' | 'side';

export const clampHealth = (n: number) => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 100));

/** Spec thresholds: >65 pristine, 25..65 dented, <25 wrecked. */
export function damageStateFor(health: number): VehicleDamageState {
  const h = clampHealth(health);
  return h > 65 ? 'pristine' : h >= 25 ? 'dented' : 'wrecked';
}

/** Lazy backfill / resync for old saves: health is source of truth. */
export function syncVehicleDamage(vehicle: Vehicle): VehicleDamageState {
  vehicle.health = clampHealth(vehicle.health ?? 100);
  const state = damageStateFor(vehicle.health);
  // Snapshot budget: pristine gaadi par field hi nahi (absent = pristine,
  // client health se derive karta hai); dented/wrecked par explicit state.
  if (state === 'pristine') delete vehicle.damageState; else vehicle.damageState = state;
  if (state === 'pristine' && vehicle.health >= 99.5) delete vehicle.dentSide;
  return state;
}
export function ensureVehicleDamage(state: WorldState): void {
  for (const vehicle of state.vehicles || []) syncVehicleDamage(vehicle);
}

/** Dented handling penalty, wrecked heavily reduced speed. */
export function damageSpeedFactor(vehicle: Pick<Vehicle, 'health'>): number {
  const s = damageStateFor(vehicle.health ?? 100);
  return s === 'wrecked' ? 0.55 : s === 'dented' ? 0.88 : 1;
}

/** Patel Motors: dented ₹150 flat, wrecked ₹500–800 by severity, light scratches pro-rata. */
export function vehicleRepairCost(vehicle: Pick<Vehicle, 'health'>): number {
  const h = clampHealth(vehicle.health ?? 100);
  if (h >= 99.5) return 0;
  const s = damageStateFor(h);
  if (s === 'dented') return 150;
  if (s === 'wrecked') return Math.min(800, 500 + Math.round((25 - h) * 12));
  return Math.max(50, Math.ceil((100 - h) * 3));
}

export interface DamageResult { amount: number; before: VehicleDamageState; after: VehicleDamageState; health: number }

/** Apply collision/vandalism damage; records dent side + impact time for FX. */
export function applyVehicleDamage(vehicle: Vehicle, amount: number, side: DentSide = 'front', at?: number): DamageResult {
  const before = syncVehicleDamage(vehicle);
  const dealt = Math.max(0, Math.round(amount));
  vehicle.health = clampHealth(vehicle.health - dealt);
  if (dealt > 0) { vehicle.dentSide = side; if (at !== undefined) vehicle.lastImpactAt = at; }
  const after = syncVehicleDamage(vehicle);
  return { amount: dealt, before, after, health: vehicle.health };
}

/**
 * Collision damage proportional to impact speed (world units/game-min,
 * vehicleSpeed scale ~5.8 auto .. 12 supercar). Below low-speed threshold
 * (parking nudges) no damage. `mass` >1 for wall/tree, <1 for pothole.
 */
export function collisionDamage(impactSpeed: number, mass = 1): number {
  if (!Number.isFinite(impactSpeed) || impactSpeed < 2.2) return 0;
  return Math.min(45, Math.round((impactSpeed - 1.5) * 4 * mass));
}

/** Gang tod-fod: one smash session knocks a chunk off, side = where they hit. */
export function vandalizeVehicle(vehicle: Vehicle, hits = 3, side: DentSide = 'side', at?: number): DamageResult {
  return applyVehicleDamage(vehicle, Math.max(1, hits) * 9, side, at);
}

export function repairVehicleFully(vehicle: Vehicle): void {
  vehicle.health = 100; delete vehicle.damageState; // absent = pristine
  delete vehicle.dentSide; delete vehicle.lastImpactAt;
}
