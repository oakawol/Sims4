import type { Actor } from './types';
import { nextShift } from './work';

const DAY = 1440;
const identityCache = new Map<string, number>();
const identity = (id: string) => {
  let seed = identityCache.get(id);
  if (seed === undefined) {
    seed = Array.from(id).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0);
    identityCache.set(id, seed);
  }
  return seed;
};

// Sleep period per resident per day: npcRestWindow/morningWakeAt ask for
// the same two days on every brain tick. Validated against the fields
// the period actually depends on (shift array, roster, workdays,
// leisure window), so a job/leave change recomputes immediately.
interface SleepCacheEntry {
  day: number; shift: Actor['shift']; roster: Actor['npcRoster']; workdays: Actor['workdays'];
  leisureStart: number; leisureLeave: number; period: { bedtime: number; wakeAt: number };
}
const sleepCache = new WeakMap<Actor, SleepCacheEntry[]>();

/** Eight hours of rest, staggered by resident and fitted around the next real shift. */
export function npcSleepPeriod(actor: Actor, day: number, npcIndex = -1): { bedtime: number; wakeAt: number } {
  const leisureStart = actor.leisure?.startedAt ?? -1, leisureLeave = actor.leisure?.leaveAt ?? -1;
  const entries = sleepCache.get(actor);
  const hit = entries?.find(e => e.day === day && e.shift === actor.shift && e.roster === actor.npcRoster
    && e.workdays === actor.workdays && e.leisureStart === leisureStart && e.leisureLeave === leisureLeave);
  if (hit) return hit.period;
  const seed = identity(actor.id);
  const duty = nextShift(actor, day * DAY);
  // Follow this day's actual roster, including shifts ending the next morning.
  let bedtime = Math.max(day * DAY + 1320 + seed % 6 * 10,
    duty?.day === day ? duty.end + 20 + seed % 3 * 10 : 0);
  if(actor.leisure&&Math.floor(actor.leisure.startedAt/DAY)===day)bedtime=Math.max(bedtime,actor.leisure.leaveAt+40);
  let wakeAt = bedtime + 480;
  const following = nextShift(actor, bedtime);
  if (following) wakeAt = Math.min(wakeAt, following.start - 40);
  bedtime = Math.min(bedtime, wakeAt - 480);
  const period = { bedtime, wakeAt };
  const entry: SleepCacheEntry = { day, shift: actor.shift, roster: actor.npcRoster, workdays: actor.workdays, leisureStart, leisureLeave, period };
  if (entries) { entries.push(entry); if (entries.length > 3) entries.splice(0, entries.length - 3); }
  else sleepCache.set(actor, [entry]);
  return period;
}

export function npcRestWindow(actor: Actor, at: number, npcIndex = -1): boolean {
  const day = Math.floor(at / DAY);
  // The previous workday's night shift can end on this morning's calendar day.
  for (const offset of [-1, 0]) {
    const period = npcSleepPeriod(actor, day + offset, npcIndex);
    if (at >= period.bedtime && at < period.wakeAt) return true;
  }
  return false;
}
