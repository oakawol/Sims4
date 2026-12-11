import type { Actor, LeaveKind, SocialPlanKind, WorldState } from './types';
import { shiftAt } from './work';

export type InfluenceKind = 'break' | 'skip_work' | 'visit_home' | 'follow' | 'restaurant' | 'hangout'
  | 'go_to_wait' | 'meet_here' | 'coffee' | 'garden' | 'walk' | 'movie' | 'bar' | 'pub' | 'nightclub' | 'hug';
export const INFLUENCE_TRUST: Record<InfluenceKind, number> = {
  hangout: 45, restaurant: 50, follow: 55, break: 55, visit_home: 60, skip_work: 65,
  go_to_wait: 55, meet_here: 45, coffee: 45, garden: 45, walk: 45, movie: 50, bar: 55, pub: 55, nightclub: 60, hug: 50,
};
export const AUTONOMY_PLAN_BUILDING: Partial<Record<InfluenceKind, string>> = {
  restaurant: 'cafe', coffee: 'cafe', garden: 'rajwada', walk: 'rajwada', movie: 'sarafa',
  bar: 'bar', pub: 'pub', nightclub: 'nightclub', hug: 'rajwada',
};
const clamp = (n: number) => Math.max(0, Math.min(100, n));
export const dayOf = (state: WorldState) => Math.floor(state.minutes / 1440);

export function ensureLeaveBalance(actor: Actor, state: WorldState) {
  const day = dayOf(state);
  actor.leaveBalance ||= { sick: 5, holiday: 10, lastAccrualDay: day };
  const periods = Math.floor(Math.max(0, day - actor.leaveBalance.lastAccrualDay) / 30);
  if (periods > 0) {
    actor.leaveBalance.sick = Math.min(10, actor.leaveBalance.sick + periods);
    actor.leaveBalance.holiday = Math.min(20, actor.leaveBalance.holiday + periods * 2);
    actor.leaveBalance.lastAccrualDay += periods * 30;
  }
  return actor.leaveBalance;
}
/** Anti-abuse probation: paid leave unlocks after the first week in a job,
 * so nobody can join and immediately burn sick/holiday balance. Genuine
 * sickness during probation is still excused, just unpaid. */
export const LEAVE_PROBATION_DAYS = 7;
export function leaveProbation(actor: Actor, state: WorldState, targetDay = dayOf(state)) {
  const hiredAt = actor.employment?.hiredAt;
  if (hiredAt === undefined) return { locked: false, daysLeft: 0, unlockDay: targetDay, reason: '' };
  const unlockDay = Math.floor(hiredAt / 1440) + LEAVE_PROBATION_DAYS;
  const locked = targetDay < unlockDay;
  const daysLeft = Math.max(0, unlockDay - targetDay);
  return { locked, daysLeft, unlockDay, reason: locked
    ? `Probation chal raha hai — joining ke pehle ${LEAVE_PROBATION_DAYS} din paid sick/holiday leave locked hai taaki log join karke turant chhutti abuse na karein. Leave Day ${unlockDay + 1} se unlock hogi (${daysLeft} din baki). Asli bimaari ho to sick leave unpaid lekin excused milegi, fine nahi lagega.`
    : '' };
}
export function leaveOnDay(actor: Actor, day: number) {
  return actor.workLeave?.day === day && actor.workLeave.kind !== 'break' ? actor.workLeave : undefined;
}
export function onWorkBreak(actor: Actor, at: number) {
  return (actor.socialBreakUntil || 0) > at || (actor.workLeave?.kind === 'break' && (actor.workLeave.breakUntil || 0) > at);
}
export function requestWorkLeave(state: WorldState, actor: Actor, kind: LeaveKind, options: { daysAhead?: number; source?: 'self' | 'influence'; influencedBy?: string } = {}): string {
  if (!actor.job || actor.job === 'Unemployed' || actor.gangResident) return `${actor.name} does not have a regular job to take leave from.`;
  const balance = ensureLeaveBalance(actor, state);
  const now = state.minutes;
  if (kind === 'break') {
    // The player's own "Take a break" option is removed; only a trusted NPC
    // persuaded by someone else can still be sent on a break.
    if ((options.source || 'self') === 'self') return 'Take a break option hata diya gaya hai. Chhutti chahiye to sick/holiday leave lo.';
    if (onWorkBreak(actor, now)) return `${actor.name} is already on a break.`;
    actor.socialBreakUntil = now + 120;
    actor.workLeave = { kind, day: dayOf(state), requestedAt: now, paid: true, source: options.source || 'self', influencedBy: options.influencedBy, breakUntil: actor.socialBreakUntil };
    actor.activity = 'Taking a break from work';
    return `${actor.name} is taking a two-hour break. It is excused and will not count as an absence.`;
  }
  const currentShift = shiftAt(actor, now);
  const day = (currentShift?.day ?? dayOf(state)) + Math.max(0, Math.min(7, Math.floor(options.daysAhead || 0)));
  if (actor.workLeave?.day === day && actor.workLeave.kind !== 'break') return `${actor.name} already has ${actor.workLeave.kind} leave on Day ${day + 1}.`;
  const genuinelySick = actor.needs.health < 80 || actor.needs.energy < 35 || actor.hospitalUntil > now;
  const probation = (options.source || 'self') === 'self' ? leaveProbation(actor, state, day) : { locked: false, reason: '' };
  if (probation.locked && !(kind === 'sick' && genuinelySick)) return probation.reason;
  let paid = false;
  if (!probation.locked && kind === 'holiday' && balance.holiday > 0) { balance.holiday--; paid = true; }
  if (!probation.locked && kind === 'sick' && genuinelySick && balance.sick > 0) { balance.sick--; paid = true; }
  actor.workLeave = { kind, day, requestedAt: now, paid, source: options.source || 'self', influencedBy: options.influencedBy };
  if (day === dayOf(state)) actor.activity = kind === 'sick' ? 'Resting on sick leave' : 'On holiday';
  const label = kind === 'sick' ? 'sick leave' : 'a holiday';
  return `${actor.name} has ${label} on Day ${day + 1} (${paid ? 'paid' : 'unpaid, but excused'}). No absence fine will apply.${probation.locked ? ' Probation me paid leave locked hai, isliye ye unpaid hai.' : ''} Sick balance ${balance.sick}, holiday balance ${balance.holiday}.`;
}

export function parseInfluenceRequest(text: string): InfluenceKind | undefined {
  const t = text.toLowerCase();
  if (/(restaurant|aangan).*(chale|chalo|khana|eat|food)|khana.*(saath|together)|eat together|dinner together|lunch together/.test(t)) return 'restaurant';
  if (/(mere|my) (ghar|house|home)|come (to )?(my|mere) (house|home|ghar)|ghar (aa|aao|chalo)/.test(t)) return 'visit_home';
  if (/don'?t go to work|skip work|kaam (par|pe) mat (ja|jao)|work mat|chhutti le|holiday le|leave le/.test(t)) return 'skip_work';
  if (/take (a )?break|break le|aaram kar|rest kar|thak gaye|relax today/.test(t)) return 'break';
  if (/follow me|mere (saath|peeche) (chalo|aa)|saath chalo|come with me/.test(t)) return 'follow';
  if (/hang ?out|ghumne chale|time spend|saath time|chai peene chale|walk par chale/.test(t)) return 'hangout';
  return undefined;
}
export function influenceReadiness(state: WorldState, player: Actor, npc: Actor, kind: InfluenceKind): { ready: boolean; reason: string; trust: number; required: number } {
  const trust = npc.relationships[player.id]?.trust ?? 35;
  const required = INFLUENCE_TRUST[kind];
  let reason = '';
  if (!state.npcs[npc.id]) reason = 'Only a resident can be persuaded this way.';
  else if (npc.jailUntil > state.minutes || npc.hospitalUntil > state.minutes || npc.needs.health < 25) reason = `${npc.name} is not well enough or is unavailable right now.`;
  else if (state.incidents.some(i => i.responderId === npc.id && !['resolved', 'treated', 'extinguished'].includes(i.status))) reason = `${npc.name} is handling an emergency and cannot leave.`;
  else if (trust < required) reason = `${npc.name} trusts you ${Math.round(trust)}/100; ${required} is needed before they will agree to this. Spend more time together first.`;
  else if (!['break','skip_work','follow'].includes(kind) && state.socialPlans?.some(p => !['finished', 'cancelled'].includes(p.phase) && (p.guestId === npc.id || p.hostId === npc.id))) reason = `${npc.name} already has a social plan.`;
  return { ready: !reason, reason: reason || `${npc.name} trusts you enough to consider this.`, trust, required };
}
export function socialPlanKind(kind: InfluenceKind): SocialPlanKind | undefined {
  if (kind === 'meet_here') return 'meet';
  return ['visit_home','restaurant','hangout','go_to_wait','coffee','garden','walk','movie','bar','pub','nightclub','hug'].includes(kind)
    ? kind as SocialPlanKind : undefined;
}

/** Generic autonomy intent from natural language — works even when the exact
 *  request was never coded: "Sharma House jaakar khade ho jao, main aa raha
 *  hoon", "aaj hangout karte hain", "yahan aao", "coffee chalein?" etc.
 *  Place resolution is done by the caller (ai-context resolvePlace). */
export function parseAutonomyRequest(text: string): { kind: InfluenceKind; waitOnly?: boolean } | undefined {
  const t = text.toLowerCase();
  if (/(jaakar|ja kar|jakar|go to|walk to|pahunch).*(khade|khada|khadi|stand|wait|intezaar|ruko|rukna)|stand there|wait there|wahan (khade|wait|ruko)/.test(t))
    return { kind: 'go_to_wait', waitOnly: true };
  if (/hug|gale lag|gale mil/.test(t)) return { kind: 'hug' };
  if (/movie|film dekh/.test(t)) return { kind: 'movie' };
  if (/nightclub|club chale|dance karne/.test(t)) return { kind: 'nightclub' };
  if (/pub|taproom/.test(t)) return { kind: 'pub' };
  if (/bar|drinks? (par|peene|chale)/.test(t)) return { kind: 'bar' };
  if (/coffee|chai (peene|par|chale)|cafe chale/.test(t)) return { kind: 'coffee' };
  if (/garden|rajwada (chale|ghumne|walk)/.test(t)) return { kind: 'garden' };
  if (/walk (par|karne|chale)|ghumne chale|tehelne/.test(t)) return { kind: 'walk' };
  if (/yahan aao|yaha aao|come here|mere paas aao|idhar aao|aa jao yahan/.test(t)) return { kind: 'meet_here' };
  const influence = parseInfluenceRequest(text);
  if (influence) return { kind: influence };
  if (/hang ?out|aaj milte|milte hain|meet (me|up)|saath time|time spend|bahar chale/.test(t)) return { kind: 'hangout' };
  return undefined;
}
export function boostSocial(a: Actor, b: Actor, amount = 8) {
  a.needs.social = clamp(a.needs.social + amount); b.needs.social = clamp(b.needs.social + amount);
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const r = x.relationships[y.id] ||= { trust: 35, affection: 5, attraction: 0, status: 'acquaintance', memories: [] };
    r.trust = clamp(r.trust + 2); r.affection = clamp(r.affection + 2);
  }
}
