import type { Actor, Point, Prop } from './types';

export interface DutyShift { start: number; end: number; day: number }
const mod = (value: number, by: number) => ((value % by) + by) % by;

function dutyOnDay(actor: Actor, day: number, npcIndex = -1): DutyShift | undefined {
  if (!actor.workplace || actor.job === 'Unemployed' || actor.workdays === 0) return;
  let shift: [number, number] | null | undefined;
  // An accepted Saturday overtime offer makes that day a real shift even
  // when it is normally the player's weekly rest day.
  if (actor.employment?.overtime?.status === 'accepted' && actor.employment.overtime.day === day && actor.shift) shift = actor.shift;
  else if (actor.npcRoster?.length === 7) shift = actor.npcRoster[mod(day, 7)];
  else {
    const days = actor.workdays ?? 6;
    const works = days === 6 && npcIndex >= 0 ? mod(day, 7) !== npcIndex % 7 : mod(day, 7) < days;
    if (works) shift = actor.shift || [540, 1020];
  }
  if (!shift || !Number.isFinite(shift[0]) || !Number.isFinite(shift[1]) || shift[1] <= shift[0]) return;
  // Per-NPC schedule jitter (-20..+25) so a whole workplace never
  // leaves/hits the crosswalk in the same second. Players keep exact shifts.
  const offset = actor.scheduleOffset ?? 0;
  return { start: day * 1440 + shift[0] + offset, end: day * 1440 + shift[1] + offset, day };
}

/** Absolute duty bounds; an overnight shift belongs to the day it started. */
export function shiftAt(actor: Actor, at: number, lead = 0, npcIndex = -1): DutyShift | undefined {
  const day = Math.floor(at / 1440);
  for (let offset = -1; offset <= 1; offset++) {
    const shift = dutyOnDay(actor, day + offset, npcIndex);
    if (shift && at >= shift.start - lead && at < shift.end) return shift;
  }
}

/** The next shift whose start is at or after the supplied game minute. */
export function nextShift(actor: Actor, at: number, npcIndex = -1): DutyShift | undefined {
  const day = Math.floor(at / 1440);
  for (let offset = 0; offset <= 7; offset++) {
    const shift = dutyOnDay(actor, day + offset, npcIndex);
    if (shift && shift.start >= at) return shift;
  }
}

export function onShift(actor: Actor, at: number, npcIndex = -1, lead = 0): boolean {
  if ((actor.socialBreakUntil || 0) > at || (actor.workLeave?.kind === 'break' && (actor.workLeave.breakUntil || 0) > at)) return false;
  const leaveDay = actor.workLeave && actor.workLeave.kind !== 'break' ? actor.workLeave.day : undefined;
  if (leaveDay !== undefined) { const shift = shiftAt(actor, at, lead, npcIndex); if (shift?.day === leaveDay) return false; }
  if (actor.npcRoster?.length === 7 || npcIndex < 0) return !!shiftAt(actor, at, lead, npcIndex);
  const day = Math.floor(at / 1440);
  for (let offset = -1; offset <= 1; offset++) {
    const shift = dutyOnDay(actor, day + offset, npcIndex);
    if (shift && at >= shift.start - lead && at < shift.end) return true;
  }
  return false;
}
export function propDistance(point:Point,prop:Prop):number {
 return Math.hypot(Math.max(prop.x-point.x,0,point.x-prop.x-(prop.w||1)),Math.max(prop.y-point.y,0,point.y-prop.y-(prop.h||1)));
}
