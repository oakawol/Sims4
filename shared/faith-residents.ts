import type { WorldState } from './types';
import { ensureFaithPlace, isMuslimName } from './prayer';
import { ADULT_AGE } from './lifecycle';

/**
 * ~15% Muslim residents, visible in town: deterministic subset of adult
 * residents renamed to Muslim names (gender-matched), faithPlace=masjid,
 * namaz routine via worshipThink, topi/hijab visual in npc-art.
 * Ids/jobs/homes/beds/relationships/money untouched — rename only, so
 * old saves migrate safely. Everyone else is Hindu, faithPlace=mandir.
 * Protected: Mayor, candidates, pujari, gang, kids/teens, married NPCs.
 */
const MALE = ['Arman Sheikh','Bilal Ansari','Yusuf Pathan','Hamid Qureshi','Zafar Iqbal','Asif Raza','Kamran Siddiqui','Sohail Akhtar','Tanveer Ansari','Zubair Sheikh','Faisal Mansoori','Haroon Rashid','Nadeem Farooqui','Shahid Afridi','Irfan Qureshi','Javed Ansari','Rizwan Sheikh','Danish Pathan','Usman Ghani','Farhan Akhtar'];
const FEMALE = ['Ayesha Sheikh','Fatima Ansari','Zoya Pathan','Sana Qureshi','Amina Siddiqui','Reshma Bano','Shabana Parveen','Nazia Khatoon','Heena Kausar','Rubina Shaikh','Nasreen Bano','Farida Khatoon','Ruksana Begum','Shahnaz Fatima','Afsana Khanam','Noor Jahan','Aisha Siddiqui','Mariam Ansari','Hina Sheikh','Sameena Pathan'];
const hash = (s: string) => Array.from(s).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
const PROTECTED = new Set(['civic_pujari', 'civic_imam', 'civic_mayor', 'freelancer_1']);

export function ensureMuslimResidents(state: WorldState): number {
  const npcs = Object.values(state.npcs || {});
  const target = Math.round(npcs.length * .15);
  let muslims = npcs.filter(a => isMuslimName(a.name) || a.id === 'civic_imam');
  const taken = new Set(npcs.map(a => a.name));
  const renames = new Map<string, string>();
  if (muslims.length < target) {
    const eligible = npcs.filter(a => !PROTECTED.has(a.id) && !a.gang && !a.gangResident
      && (a.age === undefined || a.age >= ADULT_AGE) && !(a as any).spouseId && a.job !== 'Mayor'
      && !isMuslimName(a.name))
      .sort((x, y) => hash('muslim:' + x.id) - hash('muslim:' + y.id));
    for (const actor of eligible) {
      if (muslims.length >= target) break;
      const pool = actor.gender === 'female' ? FEMALE : MALE;
      const next = pool.find(n => !taken.has(n));
      if (!next) break;
      renames.set(actor.name, next); taken.delete(actor.name); taken.add(next);
      actor.name = next; muslims.push(actor);
    }
  }
  for (const actor of npcs) ensureFaithPlace(actor);
  if (renames.size) {
    const olds = [...renames.keys()].sort((a, b) => b.length - a.length);
    const pattern = new RegExp(olds.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
    const seen = new Set<object>();
    const walk = (v: unknown, d: number): unknown => {
      if (typeof v === 'string') return v.replace(pattern, m => renames.get(m) || m);
      if (!v || typeof v !== 'object' || d > 10 || seen.has(v as object)) return v;
      seen.add(v as object);
      if (Array.isArray(v)) v.forEach((e, i) => { v[i] = walk(e, d + 1); });
      else for (const [k, e] of Object.entries(v as Record<string, unknown>)) {
        if (k === 'id' || k.endsWith('Id') || k.endsWith('Ids') || k === 'name') continue;
        (v as Record<string, unknown>)[k] = walk(e, d + 1);
      }
      return v;
    };
    walk(state, 0);
  }
  return npcs.filter(a => a.faithPlace === 'masjid').length;
}
