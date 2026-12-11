import type { Actor } from './types';

/** Indore monsoon gameplay constants (spec: open two-wheelers ~22% slower,
 *  enclosed Mini/Premier cabs carry a 1.35x Monsoon Surge). */
export const MONSOON_SURGE = 1.35;
export const OPEN_VEHICLE_RAIN_FACTOR = 0.78;
export const RAIN_FEVER_EXPOSURE_MINUTES = 60;
export const OPEN_VEHICLE_KINDS = new Set(['bike', 'motorcycle', 'scooter', 'auto']);
export const isOpenVehicleKind = (kind?: string) => !!kind && OPEN_VEHICLE_KINDS.has(kind);
export const isRainWeather = (weather?: string) => weather === 'rain' || weather === 'monsoon';

/** Speed factor in rain: open two-wheelers/auto 0.78, enclosed 0.88. */
export function rainVehicleFactor(kind: string | undefined, weather?: string): number {
  if (!isRainWeather(weather)) return 1;
  return isOpenVehicleKind(kind) ? OPEN_VEHICLE_RAIN_FACTOR : 0.88;
}

/** Only enclosed cab tiers surge in the monsoon; Bike/Auto stay base fare. */
export function monsoonTaxiSurge(tier: string | undefined, weather?: string): number {
  return isRainWeather(weather) && (tier === 'mini' || tier === 'premier') ? MONSOON_SURGE : 1;
}

/** Pharmacy medicine or a hospital doctor cures rain fever. */
export function cureFever(actor: Actor): boolean {
  if (!actor.rainSickness && !actor.hasFever) return false;
  delete actor.rainSickness;
  actor.hasFever = false;
  if (actor.rainExposure) actor.rainExposure.wetMinutes = 0;
  actor.needs.health = Math.min(100, actor.needs.health + 10);
  return true;
}
