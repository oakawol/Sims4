import type { Actor } from './types';
import { npcSleepPeriod } from './sleep-schedule';

/**
 * Subah ka routine: uthte hi toilet, brush, nahana, kapde, chai-nashta.
 *
 * Pehle koi morning hygiene schedule nahi tha. Hygiene sabki ek hi rate se
 * girti thi, isliye dopahar ko poora restaurant ek saath "Walking ·
 * Showering" bol kar ghar bhagta tha. Ab har resident uthne ke turant baad
 * apne hi ghar ke bathroom me nahata hai (wake time pehle se staggered hai,
 * 6-9 baje ke beech), to hygiene din bhar upar rehti hai aur woh bheed
 * banti hi nahi.
 */

export interface MorningStep {
  id: 'toilet' | 'brush' | 'bath' | 'dress' | 'chai';
  /** Prop kind in the home interior this step happens at. */
  prop: string;
  activity: string;
  minutes: number;
  /** Bathroom steps serialise through the shared household bathroom. */
  bathroom: boolean;
}

export const MORNING_STEPS: MorningStep[] = [
  { id: 'toilet', prop: 'toilet', activity: 'Using the toilet', minutes: 5, bathroom: true },
  { id: 'brush', prop: 'sink', activity: 'Brushing teeth', minutes: 4, bathroom: true },
  { id: 'bath', prop: 'shower', activity: 'Taking a bath', minutes: 12, bathroom: true },
  { id: 'dress', prop: 'wardrobe', activity: 'Getting dressed', minutes: 5, bathroom: false },
  { id: 'chai', prop: 'stove', activity: 'Morning chai and breakfast', minutes: 8, bathroom: false },
];

export const EVENING_WASH = { activity: 'Washing hands before dinner', minutes: 3 };

const DAY = 1440;

/**
 * When this resident wakes up on the given calendar day, from their real
 * sleep schedule (bedtime + 8h, fitted around shifts). Normal residents
 * land between roughly 05:20 and 09:00; overnight staff wake in the
 * afternoon and do the same routine then, before their next shift.
 */
export function morningWakeAt(actor: Actor, day: number): number {
  const candidates = [day - 1, day].map(d => npcSleepPeriod(actor, d).wakeAt);
  const inDay = candidates.filter(wake => wake >= day * DAY + 240 && wake < (day + 1) * DAY);
  if (inDay.length) return Math.min(...inDay);
  return day * DAY + 420; // 07:00 fallback
}

/** Routine is due from wake-up, with a generous catch-up window. */
export function morningRoutineDue(actor: Actor, now: number): boolean {
  const day = Math.floor(now / DAY);
  if (actor.morningRoutine?.day === day && actor.morningRoutine.done) return false;
  const wake = morningWakeAt(actor, day);
  // Started but interrupted by a shift: finish it when back home today.
  if (actor.morningRoutine?.day === day) return now >= wake && now < day * DAY + 1200;
  return now >= wake && now < wake + 240;
}

export function morningStep(actor: Actor): MorningStep | undefined {
  return MORNING_STEPS[actor.morningRoutine?.step ?? 0];
}

/** Apply a finished step's effect on needs. */
export function completeMorningStep(actor: Actor, step: MorningStep): void {
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  switch (step.id) {
    case 'toilet': actor.needs.hygiene = clamp(actor.needs.hygiene + 8); break;
    case 'brush': actor.needs.hygiene = clamp(actor.needs.hygiene + 10); break;
    case 'bath': actor.needs.hygiene = Math.max(actor.needs.hygiene, 97); break;
    case 'dress': actor.needs.social = clamp(actor.needs.social + 4); break;
    case 'chai':
      actor.needs.hunger = clamp(actor.needs.hunger + 18);
      actor.needs.water = clamp(actor.needs.water + 20);
      actor.needs.energy = clamp(actor.needs.energy + 8);
      break;
  }
}
