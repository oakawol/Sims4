import type { Actor, JobOpening, Role, WorldState } from './types';
import { building, CAREERS } from './world';
import { employmentDailyPay } from './employment';
import { courtJobBlock } from './court';

/**
 * Dynamic hiring board.
 *
 * Vacancies open when a post is vacated (retirement / old-age death —
 * the life-cycle system calls createVacancyForActor before clearing the
 * actor's job, or tickJobVacancies picks the post up from obituaries /
 * a retired actor who still carries their old job title). Unemployed
 * adult NPCs browse and apply — degree graduates first — the player
 * applies from the WorkPlace app, and at closesAt the best applicant
 * (degree > relevant experience > reputation) is hired for real.
 */

export interface JobVacancyHooks {
  say?: (playerId: string, text: string) => void;
  /** Player won: sim wires role/employment/company vehicle. */
  hirePlayer?: (player: Actor, opening: JobOpening) => void;
}

const DAY = 1440;
export const VACANCY_OPEN_DAYS = 2;
const MAX_OPENINGS = 30;
const MAX_APPLICANTS = 25;

let sequence = 0;
const hash = (text: string) => { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967295; };
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'job';

export function ensureJobOpenings(state: WorldState): JobOpening[] {
  if (!Array.isArray(state.jobOpenings)) state.jobOpenings = [];
  return state.jobOpenings;
}

function postNews(state: WorldState, title: string, body: string) {
  state.news.unshift({ id: `news-job-${Math.floor(state.minutes)}-${++sequence}`, title, body, at: state.minutes, kind: 'khabar' });
  state.news = state.news.slice(0, 80);
}

export function openingSalary(opening: JobOpening): number {
  if (opening.salary) return opening.salary;
  const role = opening.jobId as Role;
  if (CAREERS[role]) return employmentDailyPay(role, Math.min(3, opening.rank || 0));
  return 1000 + (opening.rank || 0) * 150;
}

export interface CreateOpeningInput {
  jobId: string; workplaceId: string; title: string; rank?: number;
  degreeRequired?: boolean; reason?: JobOpening['reason'];
  previousHolderId?: string; salary?: number; openDays?: number;
}

export function createJobOpening(state: WorldState, input: CreateOpeningInput): JobOpening | undefined {
  if (!input.title || !input.workplaceId || /unemployed|retired|gang|underworld/i.test(input.title)) return undefined;
  const openings = ensureJobOpenings(state);
  // One live posting per vacated post; re-posting the same retirement
  // (tick + explicit call) must not duplicate the board.
  const duplicate = openings.find(o => o.status !== 'filled' && o.status !== 'closed'
    && o.jobId === input.jobId && o.workplaceId === input.workplaceId
    && (input.previousHolderId ? o.previousHolderId === input.previousHolderId : !o.previousHolderId));
  if (duplicate) return duplicate;
  const rank = Math.max(0, Math.min(3, Math.floor(input.rank || 0)));
  const opening: JobOpening = {
    id: `opening-${Math.floor(state.minutes)}-${++sequence}-${slug(input.jobId)}`,
    jobId: input.jobId, workplaceId: input.workplaceId, title: input.title, rank,
    degreeRequired: input.degreeRequired ?? rank >= 1,
    applicants: [], openedAt: state.minutes,
    closesAt: state.minutes + (input.openDays ?? VACANCY_OPEN_DAYS) * DAY,
    status: 'open', reason: input.reason || 'vacancy',
    previousHolderId: input.previousHolderId, salary: input.salary,
  };
  openings.push(opening);
  // Compact state: keep open postings plus the most recent filled ones.
  state.jobOpenings = [...openings.filter(o => o.status === 'open'),
    ...openings.filter(o => o.status !== 'open').slice(-10)].slice(-MAX_OPENINGS);
  const place = building(input.workplaceId)?.name || input.workplaceId;
  postNews(state, `JOB VACANCY: ${input.title} needed at ${place}`,
    `${place} me ${input.title} ki post khaali hai${opening.degreeRequired ? ' (degree required)' : ''}. Salary takreeban ₹${openingSalary(opening)}/day. Apply now in the WorkPlace app — ${VACANCY_OPEN_DAYS} din me hiring hogi.`);
  return opening;
}

/** Call BEFORE clearing a retiring/deceased actor's job. */
export function createVacancyForActor(state: WorldState, actor: Actor, reason: 'retirement' | 'death'): JobOpening | undefined {
  if (!actor.job || actor.job === 'Unemployed' || !actor.workplace) return undefined;
  if (actor.gangResident || actor.gangCareer) return undefined;
  const rank = actor.npcCareer?.level ?? actor.jobLevel ?? actor.employment?.rewards?.level ?? 0;
  return createJobOpening(state, {
    jobId: actor.role || slug(actor.job), workplaceId: actor.workplace,
    title: actor.npcCareer?.title || actor.job, rank,
    degreeRequired: rank >= 1 || !!actor.hasDegree && rank >= 1,
    reason, previousHolderId: actor.id,
    salary: actor.salary && actor.salary > 0 ? actor.salary : undefined,
  });
}

export function isAdultWorker(actor: Actor): boolean {
  if (actor.ageGroup === 'kid' || actor.ageGroup === 'teen') return false;
  if (actor.lifeStage === 'kid' || actor.lifeStage === 'teen' || actor.lifeStage === 'elder') return false;
  if (actor.age !== undefined && (actor.age < 18 || actor.age >= 60)) return false;
  return !actor.retired;
}

export function isUnemployedNpc(actor: Actor): boolean {
  return isAdultWorker(actor) && !actor.gangResident && !actor.gangCareer
    && (!actor.job || actor.job === 'Unemployed');
}

export function canApply(actor: Actor, opening: JobOpening): string | undefined {
  if (opening.status && opening.status !== 'open') return 'Ye post bhar chuki hai.';
  if (opening.applicants.includes(actor.id)) return 'Tum pehle hi apply kar chuke ho. Applied ✓';
  if (!isAdultWorker(actor)) return 'Ye post sirf adult residents ke liye hai.';
  const courtBlock = courtJobBlock(actor, opening.jobId) || courtJobBlock(actor, opening.title);
  if (courtBlock) return courtBlock;
  if (opening.degreeRequired && !actor.hasDegree) return 'Is post ke liye college degree chahiye 🎓 — pehle degree poori karo.';
  return undefined;
}

export function applyJobOpening(state: WorldState, player: Actor, openingId: string): string {
  const opening = ensureJobOpenings(state).find(o => o.id === openingId);
  if (!opening) return 'Ye vacancy ab board par nahi hai.';
  if (player.gangCareer) return 'Leave your gang career in Underworld before applying for legal work.';
  if (player.wanted) return 'Resolve your wanted status before applying for a job.';
  if (player.needs.health < 30) return 'Recover your health before applying for a job.';
  const problem = canApply(player, opening);
  if (problem) return problem;
  if (opening.applicants.length >= MAX_APPLICANTS) return 'Is post ke liye applications full ho gayi hain.';
  opening.applicants.push(player.id);
  const place = building(opening.workplaceId)?.name || opening.workplaceId;
  return `Applied ✓ — ${opening.title} at ${place}. Abhi ${opening.applicants.length} log applied hain; hiring Day ${Math.floor(opening.closesAt / DAY) + 1} ko hogi.`;
}

/** Deterministic daily browsing: degree graduates apply first and most. */
function npcApplications(state: WorldState) {
  const day = Math.floor(state.minutes / DAY);
  const unemployed = Object.values(state.npcs).filter(isUnemployedNpc)
    .sort((a, b) => Number(!!b.hasDegree) - Number(!!a.hasDegree) || a.id.localeCompare(b.id));
  for (const opening of ensureJobOpenings(state)) {
    if (opening.status && opening.status !== 'open') continue;
    for (const npc of unemployed) {
      if (opening.applicants.length >= MAX_APPLICANTS) break;
      if (canApply(npc, opening)) continue;
      // Already applied somewhere today: one application per day keeps
      // the board believable instead of everyone applying everywhere.
      const appliedToday = ensureJobOpenings(state).some(o => o.id !== opening.id
        && o.applicants.includes(npc.id) && state.minutes - o.openedAt < DAY);
      if (appliedToday && !npc.hasDegree) continue;
      const chance = npc.hasDegree ? 1 : 0.45;
      if (hash(`${npc.id}:${opening.id}:${day}`) < chance) opening.applicants.push(npc.id);
    }
  }
}

function applicantScore(state: WorldState, actor: Actor, opening: JobOpening): number {
  let score = hash(`${actor.id}:${opening.id}:hire`) * 10;
  if (actor.hasDegree) score += 50;
  score += Math.min(20, (actor.degreeProgress || 0) / 5);
  const role = opening.jobId as Role;
  if (actor.careerProgress?.[role]) score += 15 + (actor.careerProgress[role]?.level || 0) * 5;
  if (actor.npcCareer) score += Math.min(15, actor.npcCareer.level * 5);
  if (actor.role === role) score += 10;
  score += Math.min(10, actor.civicReputation || 0);
  if (!actor.job || actor.job === 'Unemployed') score += 8;
  return score;
}

function hireNpc(state: WorldState, npc: Actor, opening: JobOpening) {
  const role = opening.jobId as Role;
  const career = CAREERS[role];
  npc.job = opening.title;
  npc.workplace = opening.workplaceId;
  npc.salary = openingSalary(opening);
  npc.workdays = career?.workdays ?? 6;
  npc.shift = career ? [...career.shift] : [540, 1020];
  if (career) npc.role = role;
  npc.jobLevel = opening.rank;
  npc.aidEnrolled = false;
  npc.activity = `New job: ${opening.title}`;
  delete npc.freelance;
  // A hired resident leaves the other boards.
  for (const other of ensureJobOpenings(state)) {
    if (other.id !== opening.id) other.applicants = other.applicants.filter(id => id !== npc.id);
  }
}

function resolveOpening(state: WorldState, opening: JobOpening, hooks: JobVacancyHooks) {
  const candidates = opening.applicants
    .map(id => state.players[id] || state.npcs[id])
    .filter((a): a is Actor => !!a && isAdultWorker(a) && (!opening.degreeRequired || !!a.hasDegree));
  const place = building(opening.workplaceId)?.name || opening.workplaceId;
  if (!candidates.length) {
    opening.extensions = (opening.extensions || 0) + 1;
    if (opening.extensions > 3) { opening.status = 'closed'; return; }
    opening.closesAt = state.minutes + DAY;
    postNews(state, `JOB VACANCY (still open): ${opening.title} at ${place}`,
      `Abhi tak koi suitable applicant nahi mila. ${opening.title} ki post ek din aur khuli hai — WorkPlace app me apply karo.`);
    return;
  }
  const winner = candidates.sort((a, b) => applicantScore(state, b, opening) - applicantScore(state, a, opening))[0];
  opening.status = 'filled';
  opening.filledBy = winner.id;
  if (state.players[winner.id]) {
    if (hooks.hirePlayer) hooks.hirePlayer(winner, opening);
    else { winner.job = opening.title; winner.workplace = opening.workplaceId; winner.salary = openingSalary(opening); }
    hooks.say?.(winner.id, `🎉 Badhai ho! Tumhe ${place} me ${opening.title} ki job mil gayi (${opening.applicants.length} log applied the). WorkPlace app me shift dekho.`);
  } else {
    hireNpc(state, winner, opening);
  }
  for (const id of opening.applicants) {
    if (id !== winner.id && state.players[id]) {
      hooks.say?.(id, `${place} ki ${opening.title} post ${winner.name} ko mil gayi. Board par dusri vacancies dekho.`);
    }
  }
  postNews(state, `${winner.name} hired as ${opening.title}`,
    `${place} ne ${opening.applicants.length} applicants me se ${winner.name} ko ${opening.title} chuna${winner.hasDegree ? ' (degree graduate 🎓)' : ''}. Badhai ho!`);
}

/** Pick up posts vacated outside this module (life-cycle part). */
function scanVacatedPosts(state: WorldState) {
  for (const npc of Object.values(state.npcs)) {
    if (npc.retired && npc.job && npc.job !== 'Unemployed' && npc.workplace) {
      createVacancyForActor(state, npc, 'retirement');
    }
  }
  const obituaries = (state as unknown as { obituaries?: Record<string, unknown>[] }).obituaries;
  if (Array.isArray(obituaries)) {
    for (const entry of obituaries.slice(-30)) {
      const job = String(entry.job || ''), workplace = String(entry.workplace || entry.workplaceId || '');
      if (!job || job === 'Unemployed' || !workplace) continue;
      createJobOpening(state, {
        jobId: String(entry.role || slug(job)), workplaceId: workplace, title: job,
        rank: Number(entry.rank || entry.jobLevel || 0) || 0, reason: 'death',
        previousHolderId: entry.id ? String(entry.id) : undefined,
      });
    }
  }
}

const lastBrowseAtByState = new WeakMap<WorldState, number>();
export function tickJobVacancies(state: WorldState, hooks: JobVacancyHooks = {}) {
  ensureJobOpenings(state);
  scanVacatedPosts(state);
  // NPCs browse the board a few times a day, not every sim step.
  const lastBrowseAt = lastBrowseAtByState.get(state) ?? -Infinity;
  if (state.minutes - lastBrowseAt >= 240 || lastBrowseAt > state.minutes) {
    lastBrowseAtByState.set(state, state.minutes);
    npcApplications(state);
  }
  for (const opening of [...ensureJobOpenings(state)]) {
    if ((!opening.status || opening.status === 'open') && state.minutes >= opening.closesAt) {
      resolveOpening(state, opening, hooks);
    }
  }
}

export function openVacancies(state: WorldState): JobOpening[] {
  return ensureJobOpenings(state)
    .filter(o => !o.status || o.status === 'open')
    .sort((a, b) => a.closesAt - b.closesAt);
}
