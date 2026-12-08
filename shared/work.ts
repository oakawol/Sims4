import type { Actor, Point, Prop } from './types';

export interface DutyShift { start: number; end: number; day: number }
const mod = (value: number, by: number) => ((value % by) + by) % by;

function dutyOnDay(actor: Actor, day: number, npcIndex = -1): DutyShift | undefined {
  if (!actor.workplace || actor.job === 'Unemployed' || actor.workdays === 0) return;
  let shift: [number, number] | null | undefined;
  if (actor.npcRoster?.length === 7) shift = actor.npcRoster[mod(day, 7)];
  else {
    const days = actor.workdays ?? 6;
    const works = days === 6 && npcIndex >= 0 ? mod(day, 7) !== npcIndex % 7 : mod(day, 7) < days;
    if (works) shift = actor.shift || [540, 1020];
  }
  if (!shift || !Number.isFinite(shift[0]) || !Number.isFinite(shift[1]) || shift[1] <= shift[0]) return;
  return { start: day * 1440 + shift[0], end: day * 1440 + shift[1], day };
}

/** Absolute duty bounds; an overnight shift belongs to the day it started. */
export function shiftAt(actor: Actor, at: number, lead = 0): DutyShift | undefined {
  const day = Math.floor(at / 1440);
  for (let offset = -1; offset <= 1; offset++) {
    const shift = dutyOnDay(actor, day + offset);
    if (shift && at >= shift.start - lead && at < shift.end) return shift;
  }
}

/** The next shift whose start is at or after the supplied game minute. */
export function nextShift(actor: Actor, at: number): DutyShift | undefined {
  const day = Math.floor(at / 1440);
  for (let offset = 0; offset <= 7; offset++) {
    const shift = dutyOnDay(actor, day + offset);
    if (shift && shift.start >= at) return shift;
  }
}

export function onShift(actor: Actor, at: number, npcIndex = -1, lead = 0): boolean {
  if (actor.npcRoster?.length === 7 || npcIndex < 0) return !!shiftAt(actor, at, lead);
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
