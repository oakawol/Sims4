import type { Actor, JobOpening, LifeStage, Obituary, WorldState } from './types';
import { building, freshNeeds } from './world';
import { flatAssignment, flatZones, isApartmentBuilding } from './flats';
import { createGramPost } from './indoregram';

/** Generational clock: 1 game-year = 12 game-days. */
export const DAYS_PER_YEAR = 12;
export const RETIREMENT_AGE = 60;
export const OLD_AGE_DEATH_AGE = 75;
export const OBITUARY_CAP = 30;
export const APARTMENT_BLOCKS = ['playerhome', 'home_market', 'home_garden', 'home_lake'];

/**
 * Adult from 21: school kids are <15 and college students are seeded
 * 17–19 (teen/student stage runs to 20), while workers are seeded from
 * 21 (relationships age backfill, unemployed pool) and must count as
 * adults for DilSe/Gram DM/voting/nightlife. 21 also matches MP's legal
 * drinking age. The 18+ gates (vote, DilSe, alcohol) stay as they are;
 * this boundary only stops 21-year-old workers being classed 'teen'.
 */
export const ADULT_AGE = 21;

export function lifeStageForAge(age: number): LifeStage {
  if (age < 15) return 'kid';
  if (age < ADULT_AGE) return 'teen';
  if (age < RETIREMENT_AGE) return 'adult';
  return 'elder';
}
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 16; h = Math.imul(h, 2246822519); h ^= h >>> 13; h = Math.imul(h, 3266489917); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
export const lifecycleRoll = (key: string) => hash(key);

function backfillAge(a: Actor): number {
  if (Number.isFinite(a.age)) return a.age!;
  const r = hash(a.id + ':' + a.name);
  if (a.ageGroup === 'kid') return 8 + Math.floor(r * 7);
  if (a.ageGroup === 'teen') return 15 + Math.floor(r * 6); // 15..20, still a student
  if (/Mayor/i.test(a.job)) return 45 + Math.floor(r * 14);
  if (/Pujari|Pandit/i.test(a.job)) return 52 + Math.floor(r * 7);
  if (a.gangResident || a.gang) return ADULT_AGE + Math.floor(r * 20); // 21..40
  if (/Teacher|Professor/i.test(a.job)) return 28 + Math.floor(r * 23);
  if (/Unemployed/i.test(a.job)) return ADULT_AGE + Math.floor(r * 35); // 21..55
  return ADULT_AGE + Math.floor(r * 38); // 21..58, nobody employed starts retired
}

const ELDERS: [string, string, 'male' | 'female', number, string][] = [
  ['elder_aangan', 'Kamla Devi Sharma', 'female', 68, 'playerhome'],
  ['elder_sukh_sagar', 'Ramesh Chandra Gupta', 'male', 71, 'home_market'],
  ['elder_gulmohar', 'Savitri Bai Verma', 'female', 66, 'home_garden'],
  ['elder_neelam', 'Mohammed Salim Khan', 'male', 73, 'home_lake'],
];

function ensureBed(state: WorldState, actor: Actor): void {
  const props = state.furniture[actor.home] ||= structuredClone(building(actor.home)?.interior.props || []);
  const blocked = (x: number, y: number) => props.some(p => !['chair', 'plant', 'door'].includes(p.kind) && x < p.x + (p.w || 1) && x + 2 > p.x && y < p.y + (p.h || 1) && y + 3 > p.y);
  if (isApartmentBuilding(actor.home)) {
    // Apartment residents sleep only in their own flat. Elders take a
    // spare flat (its furnished beds need no custom bed); a newborn
    // shares the parents' flat, so any extra bed goes inside that flat
    // with its flatId — never at the first open tile of the block,
    // which used to land inside a neighbour's flat.
    const everyone = [...Object.values(state.npcs), ...Object.values(state.players)];
    const flatId = flatAssignment(actor.home, props, everyone).get(actor.id);
    const flat = flatZones(actor.home).find(f => f.id === flatId);
    if (!flat) return;
    const own = props.filter(p => p.kind === 'bed' && p.flatId === flat.id);
    if (own.some(p => !p.bedReservedFor || p.bedReservedFor === actor.id
      || actor.marriedTo === p.bedReservedFor)) return;
    for (let y = flat.y + 1; y < flat.y + flat.h - 3; y++)
      for (let x = flat.x + 1; x < flat.x + flat.w - 2; x++) {
        if (!blocked(x, y)) {
          const bed = { id: `${actor.home}:life-bed-${actor.id}`, kind: 'bed', name: `${actor.name.split(' ')[0]} ka bed`, x, y, w: 2, h: 3, bedReservedFor: actor.id, flatId: flat.id };
          props.push(bed); actor.sleepBedId = bed.id; return;
        }
      }
    return;
  }
  if (props.some(p => p.kind === 'bed' && p.bedReservedFor === actor.id)) { actor.sleepBedId = props.find(p => p.bedReservedFor === actor.id)!.id; return; }
  const room = building(actor.home), width = room?.interior.width || 24, height = room?.interior.height || 18;
  for (let y = 1; y < height - 4; y++) for (let x = 1; x < width - 3; x++) {
    if (!blocked(x, y)) { const bed = { id: `${actor.home}:life-bed-${actor.id}`, kind: 'bed', name: `${actor.name.split(' ')[0]} ka bed`, x, y, w: 2, h: 3, bedReservedFor: actor.id }; props.push(bed); actor.sleepBedId = bed.id; return; }
  }
}

function linkFamily(a: Actor, b: Actor, status = 'family') {
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const r = x.relationships[y.id] ||= { trust: 80, affection: 70, attraction: 0, status, memories: [] };
    if (r.status === 'acquaintance' || (status === 'family' && ['friend', 'friends', 'neighbours'].includes(r.status))) r.status = status;
  }
}

/** Backfill ages/stages, seed apartment elders, link families. Idempotent. */
const lifecycleEnsured = new WeakMap<WorldState, number>();
export function ensureLifecycle(state: WorldState): void {
  // tickLifecycle calls this every tick; the full scan is O(n^2) in the
  // family-link pass. Re-run only when the population size changes.
  const population = Object.keys(state.npcs).length + Object.keys(state.players || {}).length;
  if (lifecycleEnsured.get(state) === population && state.lifecycle) return;
  lifecycleEnsured.set(state, population);
  state.obituaries ||= [];
  state.jobOpenings ||= [];
  state.lifecycle ||= { lastDay: Math.floor(state.minutes / 1440), sequence: 0 };
  const dead = new Set(state.obituaries.map(o => o.id));
  // Old saves: lifecycle beds dropped at the first open tile of an
  // apartment block (inside someone else's flat, no flatId) are removed;
  // the resident re-assigns to a bed in their own flat.
  for (const block of APARTMENT_BLOCKS) {
    const props = state.furniture[block];
    if (!props?.some(p => p.id.includes(':life-bed-') && !p.flatId)) continue;
    state.furniture[block] = props.filter(p => !(p.id.includes(':life-bed-') && !p.flatId));
    for (const a of Object.values(state.npcs))
      if (a.home === block && a.sleepBedId?.includes(':life-bed-')) delete a.sleepBedId;
  }
  // One retired elder per apartment block so blocks feel multi-generational.
  ELDERS.forEach(([id, name, gender, age, home], i) => {
    if (state.npcs[id] || dead.has(id)) return;
    const spawn = building(home)?.interior.spawn || { x: 12, y: 16 };
    state.npcs[id] = {
      id, name, gender, age, ageGroup: 'elder', lifeStage: 'elder', retired: true,
      zone: home, home, job: 'Retired', workplace: '', x: spawn.x, y: spawn.y,
      color: [0x8a6d4b, 0x6b7a8a, 0x9a7b9a, 0x5a7a6a][i % 4], skin: 0xc9946e, hair: 0xd8d8d8,
      facing: 'down', activity: 'At home', cash: 800, bank: 6000, needs: freshNeeds(),
      inventory: { groceries: 2 }, relationships: {}, contacts: [], wanted: 0, jailUntil: 0, hospitalUntil: 0, salary: 0,
    } as Actor;
    ensureBed(state, state.npcs[id]);
  });
  for (const a of [...Object.values(state.players), ...Object.values(state.npcs)]) {
    a.relationships ||= {}; a.contacts ||= []; a.inventory ||= {}; a.needs ||= freshNeeds();
    a.age = backfillAge(a);
    a.lifeStage = lifeStageForAge(a.age);
    a.ageGroup = a.lifeStage;
    if (a.lifeStage === 'elder' && state.npcs[a.id] && !a.retired && a.job && a.job !== 'Retired') retireActor(state, a, false);
    if (a.retired) { a.job = 'Retired'; a.workplace = ''; }
  }
  // Family links: students/newborns to same-surname adults in the same home,
  // apartment elders to block residents.
  const npcs = Object.values(state.npcs);
  for (const a of npcs) {
    if (a.lifeStage === 'kid' || a.lifeStage === 'teen') {
      const surname = a.name.split(' ').at(-1);
      for (const adult of npcs) if (adult.id !== a.id && adult.home === a.home && adult.lifeStage === 'adult' && adult.name.split(' ').at(-1) === surname) { linkFamily(a, adult); (a.parents ||= []); if (!a.parents.includes(adult.id) && a.parents.length < 2) a.parents.push(adult.id); }
    }
    // Block elder is everyone's respected neighbour, not everyone's
    // household family — a 'family' link to all residents collapsed
    // the whole block into one flat/bathroom queue.
    if (a.id.startsWith('elder_')) for (const r of npcs) if (r.id !== a.id && r.home === a.home && r.lifeStage !== 'elder') linkFamily(a, r, 'neighbours');
  }
}

export function createVacancy(state: WorldState, actor: Actor, reason: 'retirement' | 'death'): JobOpening | undefined {
  const job = actor.job, workplace = actor.workplace;
  if (!job || !workplace || ['Unemployed', 'Retired', 'School student', 'College student', 'Newborn'].includes(job)) return undefined;
  state.jobOpenings ||= [];
  const opening: JobOpening = {
    id: `vacancy-${actor.id}-${Math.floor(state.minutes)}`, jobId: actor.role || job, workplaceId: workplace,
    title: job, rank: actor.jobLevel || 0, degreeRequired: false, applicants: [],
    openedAt: state.minutes, closesAt: state.minutes + 3 * 1440, reason, previousHolderId: actor.id,
  };
  if (!state.jobOpenings.some(o => o.previousHolderId === actor.id && !o.filledBy && o.title === job)) state.jobOpenings.push(opening);
  return opening;
}

export function retireActor(state: WorldState, actor: Actor, vacancy = true): void {
  if (actor.retired) return;
  if (vacancy) createVacancy(state, actor, 'retirement');
  actor.retired = true; actor.retiredAt = state.minutes;
  actor.job = 'Retired'; actor.workplace = ''; actor.salary = 0;
  delete actor.role; delete actor.shift; delete actor.npcRoster; delete actor.taskUntil;
  actor.activity = 'Retired · ghar par aaram';
}

const FIRST_NAMES: [string, 'male' | 'female'][] = [['Aarush', 'male'], ['Ishita', 'female'], ['Vihaan', 'male'], ['Anvi', 'female'], ['Kabir', 'male'], ['Myra', 'female'], ['Arjun', 'male'], ['Saanvi', 'female'], ['Reyansh', 'male'], ['Aadhya', 'female']];

export interface LifecycleHooks { news: (title: string, body: string) => void; stop?: (id: string) => void; }

function birth(state: WorldState, a: Actor, b: Actor, hooks: LifecycleHooks): Actor {
  state.lifecycle ||= { lastDay: 0, sequence: 0 };
  const seq = ++state.lifecycle.sequence;
  const [first, gender] = FIRST_NAMES[seq % FIRST_NAMES.length];
  const surname = a.name.split(' ').at(-1) || 'Indore';
  const id = `baby_${a.id}_${seq}`;
  const spawn = building(a.home)?.interior.spawn || { x: a.x, y: a.y };
  const baby: Actor = {
    id, name: `${first} ${surname}`, gender, age: 0, ageGroup: 'kid', lifeStage: 'kid',
    parents: [a.id, b.id], bornAt: state.minutes,
    zone: a.home, home: a.home, job: 'Newborn', workplace: '', x: spawn.x, y: spawn.y,
    color: a.color, skin: a.skin, hair: a.hair, facing: 'down', activity: 'At home with family',
    cash: 0, bank: 0, needs: freshNeeds(), inventory: {}, relationships: {}, contacts: [],
    wanted: 0, jailUntil: 0, hospitalUntil: 0, salary: 0,
  } as Actor;
  state.npcs[id] = baby;
  ensureBed(state, baby);
  linkFamily(baby, a); linkFamily(baby, b);
  hooks.news('Indore me khushi ki khabar', `${a.name} aur ${b.name} ke ghar ${baby.name} ka janm hua hai. Poora mohalla badhai de raha hai!`);
  try { createGramPost(state, a, { caption: `Welcome to Indore, ${baby.name}! 👶 Hamare ghar khushi aayi hai.`, category: 'buzz' } as any); } catch { /* gram optional */ }
  return baby;
}

function death(state: WorldState, actor: Actor, hooks: LifecycleHooks): void {
  createVacancy(state, actor, 'death');
  const obituary: Obituary = { id: actor.id, name: actor.name, age: Math.floor(actor.age || 0), job: actor.job, home: actor.home, diedAt: state.minutes, cause: 'natural old age' };
  state.obituaries = [...(state.obituaries || []), obituary].slice(-OBITUARY_CAP);
  // Spouse/family notified via memories; clear marriage pointer.
  for (const other of [...Object.values(state.players), ...Object.values(state.npcs)]) {
    if (other.marriedTo === actor.id) { delete other.marriedTo; delete other.marriedAt; }
    const r = other.relationships?.[actor.id];
    if (r) { r.memories = [...(r.memories || []), `${actor.name} passed away peacefully at ${obituary.age}.`].slice(-32); if (r.status === 'married') r.status = 'family'; }
    other.contacts = (other.contacts || []).filter(id => id !== actor.id);
  }
  for (const v of state.vehicles) { if (v.driver === actor.id) delete v.driver; if (v.ownerId === actor.id) delete v.ownerId; if (v.assignedTo === actor.id) delete v.assignedTo; v.occupants = (v.occupants || []).filter(id => id !== actor.id); }
  hooks.stop?.(actor.id);
  delete state.npcs[actor.id];
  hooks.news('Shraddhanjali', `${actor.name} (${obituary.age}) ka nidhan ho gaya. Indore unhe hamesha yaad rakhega.`);
}

/** Advance aging by gm game-minutes; daily births/deaths/retirement checks. */
export function tickLifecycle(state: WorldState, gm: number, hooks: LifecycleHooks): void {
  if (!(gm > 0)) return;
  ensureLifecycle(state);
  const years = gm / (DAYS_PER_YEAR * 1440);
  for (const a of [...Object.values(state.players), ...Object.values(state.npcs)]) {
    const before = a.lifeStage || lifeStageForAge(a.age || 25);
    a.age = (a.age ?? backfillAge(a)) + years;
    a.lifeStage = lifeStageForAge(a.age);
    a.ageGroup = a.lifeStage;
    if (before !== a.lifeStage) {
      if (a.lifeStage === 'teen' && state.npcs[a.id]) { a.job = 'College student'; a.workplace = 'college'; a.education = { kind: 'college', seatIndex: Math.abs([...a.id].reduce((s, c) => s + c.charCodeAt(0), 0)) % 10, busStopId: a.education?.busStopId || 'stop_playerhome', classRoom: 'a' }; }
      if (a.lifeStage === 'adult' && state.npcs[a.id] && ['School student', 'College student'].includes(a.job)) { a.job = 'Unemployed'; a.workplace = ''; delete a.education; a.activity = 'Degree ke baad kaam dhundh raha hai'; }
      if (a.lifeStage === 'elder' && state.npcs[a.id]) retireActor(state, a);
    }
    // School enrolment at age 5 for newborns.
    if (state.npcs[a.id] && a.job === 'Newborn' && (a.age || 0) >= 5) {
      a.job = 'School student'; a.workplace = 'school';
      a.education = { kind: 'school', seatIndex: Object.values(state.npcs).filter(n => n.education?.kind === 'school').length % 12, busStopId: 'stop_playerhome', classRoom: 'a' };
      hooks.news('School admission', `${a.name} ka Indore Public School me admission ho gaya hai.`);
    }
  }
  const day = Math.floor(state.minutes / 1440);
  state.lifecycle ||= { lastDay: day, sequence: 0 };
  if (day <= state.lifecycle.lastDay) return;
  for (let d = state.lifecycle.lastDay + 1; d <= day; d++) {
    // Natural old-age death, probability rising with age.
    for (const a of Object.values(state.npcs)) {
      if ((a.age || 0) < OLD_AGE_DEATH_AGE) continue;
      const p = Math.min(0.05, 0.002 + ((a.age || 75) - 75) * 0.004);
      if (hash(`${a.id}:death:${d}`) < p) death(state, a, hooks);
    }
    // Births to married couples living together.
    const seen = new Set<string>();
    for (const a of Object.values(state.npcs)) {
      const b = a.marriedTo ? state.npcs[a.marriedTo] : undefined;
      if (!b || seen.has(a.id)) continue;
      seen.add(a.id); seen.add(b.id);
      if (a.home !== b.home) continue;
      if (![a, b].every(x => (x.age || 0) >= 22 && (x.age || 0) <= 45)) continue;
      const kids = Object.values(state.npcs).filter(n => n.parents?.includes(a.id)).length;
      if (kids >= 3) continue;
      const residents = Object.values(state.npcs).filter(n => n.home === a.home).length;
      const beds = (state.furniture[a.home] || []).filter(p => p.kind === 'bed').length;
      // Bed cap: sleeping capacity is beds + married couples in the home
      // (each couple shares one bed). No birth into a full house.
      const couplesAtHome = Object.values(state.npcs)
        .filter(n => n.home === a.home && n.marriedTo && state.npcs[n.marriedTo]?.home === a.home).length / 2;
      if (beds && residents >= beds + couplesAtHome) continue;
      if (a.cash + a.bank + b.cash + b.bank < 2000) continue;
      // Phase 3 band 420-480: births taper as the town fills so ~110
      // couples do not overshoot; below the band they recover faster.
      const population = Object.keys(state.npcs).length;
      if (population >= 480) continue;
      const chance = population < 420 ? 0.02 : population < 440 ? 0.008
        : population < 460 ? 0.003 : 0.001;
      if (hash(`${a.id}:${b.id}:birth:${d}`) < chance) birth(state, a, b, hooks);
    }
  }
  state.lifecycle.lastDay = day;
}
