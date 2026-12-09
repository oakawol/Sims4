import type { Actor, WorldState } from '../../shared/types';
import { NPC_ROSTER_VERSION } from '../../shared/rosters';

/** Pin an actor on duty every day, bypassing weekly roster rest days. Survives reload: sets a full 7-day roster, roster version and shift (overnight end > 1440). */
export function pinOnDuty(actor: Actor, shift?: [number, number]): void {
  const base = shift ?? actor.shift ?? [540, 1020];
  const start = base[0];
  let end = base[1];
  if (end <= start) end += 1440;
  actor.shift = [start, end];
  actor.npcRoster = Array.from({ length: 7 }, () => [start, end] as [number, number]);
  actor.npcRosterVersion = NPC_ROSTER_VERSION;
  actor.workdays = 7;
}
export function pinOffDuty(actor: Actor): void {
  actor.npcRoster = Array.from({ length: 7 }, () => null);
  actor.npcRosterVersion = NPC_ROSTER_VERSION;
  actor.workdays = 0;
}
export function pinGroupOnDuty(state: WorldState, ids: string[]): void { for (const id of ids) { const a = state.npcs[id]; if (a) pinOnDuty(a); } }
export function pinWorkplaceOnDuty(state: WorldState, workplace: string): void { for (const actor of Object.values(state.npcs) as Actor[]) if (actor.workplace === workplace) pinOnDuty(actor); }
