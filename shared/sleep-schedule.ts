import type { Actor } from './types';
import { nextShift } from './work';

const DAY = 1440;
const identity = (id: string) => Array.from(id).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0);

/** Eight hours of rest, staggered by resident and fitted around the next real shift. */
export function npcSleepPeriod(actor: Actor, day: number, npcIndex = -1): { bedtime: number; wakeAt: number } {
  const seed = identity(actor.id);
  const duty = nextShift(actor, day * DAY);
  // Follow this day's actual roster, including shifts ending the next morning.
  let bedtime = Math.max(day * DAY + 1380 + seed % 7 * 10,
    duty?.day === day ? duty.end + 20 + seed % 3 * 10 : 0);
  if(actor.leisure&&Math.floor(actor.leisure.startedAt/DAY)===day)bedtime=Math.max(bedtime,actor.leisure.leaveAt+40);
  let wakeAt = (bedtime % DAY >= 1200 || bedtime % DAY < 360) && !(duty && duty.end > day * DAY + DAY) ? Math.max(bedtime + 360, (day + 1) * DAY + 360 + seed % 19 * 10) : bedtime + 480; if (wakeAt > (day + 1) * DAY + 540 && bedtime % DAY >= 1200) wakeAt = (day + 1) * DAY + 540;
  const following = nextShift(actor, bedtime);
  if (following) wakeAt = Math.min(wakeAt, following.start - 40);
  bedtime = Math.min(bedtime, wakeAt - 360);
  return { bedtime, wakeAt };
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
