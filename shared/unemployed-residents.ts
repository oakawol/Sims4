import type { Actor, WorldState } from './types';
import { building, freshNeeds } from './world';

/**
 * About 5% of the town is unemployed at any time. These are brand-new
 * residents (never converted from employed NPCs) who live at Community Aid
 * Bhavan, receive the ₹400/day aid support, freelance at their dorm desk
 * and look for work; gaining a job moves them out via ensureAidHousing.
 * The pool is larger than today's need so population growth (e.g. the
 * education district) and job gains can be topped back up to 5%.
 */
export const UNEMPLOYED_SHARE = 0.05;

const POOL: { id: string; name: string; gender: 'male' | 'female'; age: number; color: number }[] = [
  { id: 'unemployed_1', name: 'Rahul Verma', gender: 'male', age: 26, color: 0x4f7cac },
  { id: 'unemployed_2', name: 'Priya Sharma', gender: 'female', age: 24, color: 0xc1666b },
  { id: 'unemployed_3', name: 'Amit Patel', gender: 'male', age: 31, color: 0x5b8e7d },
  { id: 'unemployed_4', name: 'Sneha Gupta', gender: 'female', age: 28, color: 0xd4a373 },
  { id: 'unemployed_5', name: 'Vikash Yadav', gender: 'male', age: 23, color: 0x6d6875 },
  { id: 'unemployed_6', name: 'Kavita Singh', gender: 'female', age: 35, color: 0x9b5de5 },
  { id: 'unemployed_7', name: 'Rohit Malviya', gender: 'male', age: 29, color: 0x386641 },
  { id: 'unemployed_8', name: 'Anjali Tiwari', gender: 'female', age: 22, color: 0xf15bb5 },
  { id: 'unemployed_9', name: 'Deepak Chouhan', gender: 'male', age: 38, color: 0x264653 },
  { id: 'unemployed_10', name: 'Pooja Rathore', gender: 'female', age: 27, color: 0xe76f51 },
  { id: 'unemployed_11', name: 'Sandeep Kushwah', gender: 'male', age: 25, color: 0x2a9d8f },
  { id: 'unemployed_12', name: 'Neha Jain', gender: 'female', age: 30, color: 0xbc6c25 },
  { id: 'unemployed_13', name: 'Arjun Solanki', gender: 'male', age: 21, color: 0x4361ee },
  { id: 'unemployed_14', name: 'Divya Pandey', gender: 'female', age: 33, color: 0x7209b7 },
  { id: 'unemployed_15', name: 'Manish Dubey', gender: 'male', age: 42, color: 0x606c38 },
  { id: 'unemployed_16', name: 'Ritu Chauhan', gender: 'female', age: 26, color: 0xef476f },
  { id: 'unemployed_17', name: 'Karan Meena', gender: 'male', age: 24, color: 0x118ab2 },
  { id: 'unemployed_18', name: 'Shweta Joshi', gender: 'female', age: 29, color: 0xffd166 },
  { id: 'unemployed_19', name: 'Nikhil Agrawal', gender: 'male', age: 27, color: 0x073b4c },
  { id: 'unemployed_20', name: 'Farah Khan', gender: 'female', age: 25, color: 0x9d4edd },
];

export function unemployedCount(state: WorldState): number {
  return Object.values(state.npcs).filter(a => a.job === 'Unemployed' && !a.gangResident).length;
}

export function unemployedTarget(total: number): number {
  return Math.round(total * UNEMPLOYED_SHARE);
}

/**
 * Top the town up to round(5% of NPC population) unemployed residents by
 * adding brand-new people from the pool. Adding a person grows the
 * population too, so loop until the share holds for the new total.
 * Safe on old saves and repeated calls; small crafted test states are
 * left alone.
 */
export function ensureUnemployedShare(state: WorldState): number {
  let added = 0;
  if (Object.keys(state.npcs).length < 80) return 0;
  const spawn = building('community_aid')!.interior.spawn;
  for (const person of POOL) {
    const total = Object.keys(state.npcs).length;
    if (unemployedCount(state) >= unemployedTarget(total)) break;
    if (state.npcs[person.id]) continue;
    const actor: Actor = {
      id: person.id, name: person.name, gender: person.gender, age: person.age,
      job: 'Unemployed', home: 'community_aid', workplace: '',
      zone: 'community_aid', x: spawn.x, y: spawn.y,
      color: person.color, skin: 0xcb946d, hair: 0x252129, facing: 'down',
      activity: 'Looking for work at Community Aid Bhavan',
      cash: 400, bank: 800, needs: freshNeeds(), inventory: { groceries: 3 },
      relationships: {}, contacts: [], wanted: 0, jailUntil: 0, hospitalUntil: 0,
      salary: 0, workdays: 0, lastPaidDay: -1,
      aidResident: true, aidEnrolled: true,
      aidEnrolledDay: Math.floor(state.minutes / 1440),
    };
    state.npcs[person.id] = actor;
    added++;
  }
  return added;
}
