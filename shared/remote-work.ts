import type { Actor, WorldState } from './types';
import { building } from './world';
import { propDistance } from './work';
import { flatForActor } from './flats';

export const REMOTE_WORK_DAYS_PER_WEEK = 2;
export const REMOTE_WORK_POLICY = 'Software developers may work from their own home laptop on at most two distinct days per calendar week (Monday–Sunday). Start a normal paid task beside that laptop during your scheduled shift to use a home day. Starting a home day uses the allowance even if a task is cancelled. Completing the first home task verifies the day by email. The allowance resets on Monday; office and home tasks share the same six-task daily limit, pay, attendance and uniform requirements.';

export function remoteWorkStatus(actor: Actor, at: number) {
  const day = Math.floor(at / 1440), week = Math.floor(day / 7);
  const saved = actor.remoteWork?.week === week ? actor.remoteWork : undefined;
  const days = [...new Set(saved?.days || [])].filter(value => Number.isInteger(value) && Math.floor(value / 7) === week).sort((a,b) => a-b);
  const today = days.includes(day), used = days.length;
  return { week, days, used, remaining: Math.max(0,REMOTE_WORK_DAYS_PER_WEEK-used), today,
    verified: today && !!saved?.verifiedDays.includes(day) };
}

export function isRemoteWorkDay(actor: Actor, at: number): boolean {
  return (actor.role === 'coder' || !actor.role && actor.job === 'Software developer') && remoteWorkStatus(actor,at).today;
}

/** Stored on the actor so changing jobs or reconnecting cannot renew the allowance. */
export function beginRemoteWorkDay(actor: Actor, at: number): boolean {
  if (actor.role !== 'coder' && (actor.role || actor.job !== 'Software developer')) return false;
  const status = remoteWorkStatus(actor,at);
  if (status.today || !status.remaining) return false;
  actor.remoteWork = { week:status.week,days:[...status.days,Math.floor(at/1440)],
    verifiedDays:actor.remoteWork?.week===status.week ? actor.remoteWork.verifiedDays.filter(day=>status.days.includes(day)) : [] };
  return true;
}

export function verifyRemoteWorkDay(actor: Actor, at: number): boolean {
  if (!isRemoteWorkDay(actor,at) || remoteWorkStatus(actor,at).verified) return false;
  actor.remoteWork!.verifiedDays.push(Math.floor(at/1440));
  return true;
}

/** Home attendance requires an approved day and presence at the actual laptop. */
export function atRemoteWorkstation(actor: Actor, state: WorldState, at=state.minutes): boolean {
  if (!isRemoteWorkDay(actor,at) || actor.zone!==actor.home || actor.vehicle) return false;
  if (/Sleeping|Relaxing|Eating|Cooking|Showering|Drinking|Sitting at table|Waiting.*meal|Talking|emote:/i.test(actor.activity)) return false;
  const props = state.furniture[actor.home] || building(actor.home)?.interior.props || [];
  // Apartment homes are whole blocks with a desk in every flat: only the
  // resident's own flat laptop counts, never a neighbour's across the
  // corridor (mirrors workplaceStatus/homeDesk). Standing in flat 105
  // beside its desk used to credit flat 101's owner with attendance.
  const ownFlat = flatForActor(actor, props, [...Object.values(state.npcs), ...Object.values(state.players)]);
  return props.some(prop=>['desk','computer','laptop'].includes(prop.kind)
    && (!ownFlat || !prop.flatId || prop.flatId === ownFlat.id)
    && propDistance(actor,prop)<=2.5);
}
