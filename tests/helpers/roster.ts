import type { Actor, WorldState } from '../../shared/types';

/** Pin an actor on duty every day, bypassing weekly roster rest days. */
export function pinOnDuty(actor: Actor): void { actor.npcRoster = undefined; actor.workdays = 7; }
export function pinGroupOnDuty(state: WorldState, ids: string[]): void { for (const id of ids) { const a = state.npcs[id]; if (a) pinOnDuty(a); } }
export function pinWorkplaceOnDuty(state: WorldState, workplace: string): void { for (const actor of Object.values(state.npcs) as Actor[]) if (actor.workplace === workplace) pinOnDuty(actor); }
