import type { Actor } from './types';

export type NpcNeedKind = NonNullable<Actor['urgentNeed']>['kind'];

/** A personal emergency owns one complete action, including every travel leg. */
export function npcNeedKind(actor: Actor): NpcNeedKind | undefined {
  if (actor.needs.water < 8) return 'water';
  if (actor.needs.hunger < 8) return 'food';
  if (actor.needs.energy < 3) return 'rest';
  if (actor.urgentNeed) return actor.urgentNeed.kind;
  if (actor.deliveryReturn?.resting) return 'rest';
  if (actor.needs.water < 30) return 'water';
  if (actor.needs.hunger < 15) return 'food';
  if (actor.needs.energy < 15) return 'rest';
  if (actor.needs.hygiene < 20) return 'hygiene';
}

export function npcNeedsRecovery(actor: Actor): boolean { return !!npcNeedKind(actor); }

/** Separate entry and exit levels prevent work/need oscillation at a threshold. */
export function npcNeedSatisfied(actor: Actor): boolean {
  switch (actor.urgentNeed?.kind) {
    case 'water': return actor.needs.water >= 60;
    case 'food': return actor.needs.hunger >= 45;
    case 'rest': return actor.needs.energy >= 60;
    case 'hygiene': return actor.needs.hygiene >= 65;
    default: return true;
  }
}
