import type { Actor, WorldState } from './types';

/** Only autonomous residents spend joint funds without an explicit player command. */
export function npcPurchaseFunds(state:WorldState,actor:Actor):number {
  const account=state.jointAccounts?.[actor.jointAccountId||''];
  const joint=state.npcs[actor.id]&&account?.active&&account.memberIds.includes(actor.id)&&Number.isFinite(account.balance)?Math.max(0,account.balance):0;
  return Math.max(0,actor.cash)+joint;
}
