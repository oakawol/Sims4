import type { Actor, JobOpening, WorldState } from './types';
import { building } from './world';

/** Dynamic hiring board (shared interface with the generational/hiring work):
 *  retirement or death frees a post -> state.jobOpenings + Indore Post news,
 *  unemployed adults (degree holders first) apply, winner is hired at closesAt. */
const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 9)}`;
export const NON_VACANCY_JOBS = new Set(['Unemployed', 'Student', 'School student', 'College student', 'Retired', 'Home freelancer', '']);

export function ensureJobOpenings(state: WorldState): JobOpening[] {
  state.jobOpenings ??= [];
  return state.jobOpenings;
}

/** Create a vacancy for a freed post. Returns undefined for non-jobs / gang posts. */
export function createJobVacancy(state: WorldState, npc: Actor, opts: { urgent?: boolean } = {}): JobOpening | undefined {
  const job = npc.job?.trim();
  if (!job || NON_VACANCY_JOBS.has(job) || !npc.workplace || npc.gangResident) return undefined;
  const openings = ensureJobOpenings(state);
  // One open posting per workplace+title at a time.
  if (openings.some(o => o.workplaceId === npc.workplace && o.title === job && !o.filledBy && state.minutes < o.closesAt)) return undefined;
  const rank = Math.max(0, npc.jobLevel ?? npc.npcCareer?.level ?? 0);
  const opening: JobOpening = {
    id: uid('opening'), jobId: job, workplaceId: npc.workplace, title: job, rank,
    degreeRequired: rank >= 1, salary: npc.salary, applicants: [],
    openedAt: state.minutes, closesAt: state.minutes + 720, status: 'open',
  };
  openings.push(opening);
  state.jobOpenings = openings.slice(-30);
  const place = building(npc.workplace)?.name || npc.workplace;
  state.news.unshift({
    id: uid('news'),
    title: `JOB VACANCY: ${place} hiring ${job}`,
    body: `${place} ${opts.urgent ? 'urgently ' : ''}hiring a ${job} — Unemployed & Degree graduates apply now in WorkPlace app!${opening.degreeRequired ? ' Degree required for this promoted post.' : ''}`,
    at: state.minutes,
  });
  state.news = state.news.slice(0, 80);
  return opening;
}

const isAdult = (a: Actor) => a.ageGroup !== 'kid' && a.ageGroup !== 'teen' && (a.age === undefined || a.age >= 18);
const isUnemployed = (a: Actor) => !a.gangResident && !a.retired && NON_VACANCY_JOBS.has((a.job || '').trim());

/** Player applies from the WorkPlace app. */
export function applyJobOpening(state: WorldState, actor: Actor, openingId: string): string {
  const opening = ensureJobOpenings(state).find(o => o.id === openingId);
  if (!opening || opening.filledBy || state.minutes >= opening.closesAt) return 'That vacancy is no longer open.';
  if (opening.degreeRequired && !actor.hasDegree) return 'This promoted post needs a college degree first.';
  if (opening.applicants.includes(actor.id)) return 'You already applied for this post.';
  opening.applicants.push(actor.id);
  return `Applied for ${opening.title} at ${building(opening.workplaceId)?.name || opening.workplaceId}. ${opening.applicants.length} log applied so far.`;
}

/** NPC applications + hiring resolution. Cheap: only runs while openings exist. */
export function tickJobOpenings(state: WorldState, hooks: { news?: (title: string, body: string) => void } = {}) {
  const openings = state.jobOpenings;
  if (!openings?.length) return;
  for (const opening of openings) {
    if (opening.filledBy || opening.status === 'closed') continue;
    if (state.minutes < opening.closesAt) {
      // Unemployed adults browse the board; degree holders apply first/fastest.
      const candidates = Object.values(state.npcs)
        .filter(a => isUnemployed(a) && isAdult(a) && a.jailUntil <= state.minutes && a.hospitalUntil <= state.minutes)
        .filter(a => !opening.degreeRequired || a.hasDegree)
        .sort((x, y) => Number(!!y.hasDegree) - Number(!!x.hasDegree) || x.id.localeCompare(y.id));
      for (const a of candidates) {
        if (opening.applicants.includes(a.id)) continue;
        // Stagger applications over the posting window (degree holders sooner).
        const wait = a.hasDegree ? 30 : 180;
        if (state.minutes - opening.openedAt >= wait + (a.id.length % 5) * 20) opening.applicants.push(a.id);
      }
      continue;
    }
    // closesAt reached: hire the best applicant (degree, then reputation).
    const pool = opening.applicants
      .map(id => state.npcs[id])
      .filter((a): a is Actor => !!a && isUnemployed(a));
    const winner = pool.sort((x, y) =>
      Number(!!y.hasDegree) - Number(!!x.hasDegree) ||
      (y.civicReputation || 0) - (x.civicReputation || 0) ||
      x.id.localeCompare(y.id))[0];
    if (!winner) { opening.status = 'closed'; continue; }
    winner.job = opening.title;
    winner.workplace = opening.workplaceId;
    if (opening.salary) winner.salary = opening.salary;
    winner.aidEnrolled = false;
    opening.filledBy = winner.id;
    opening.status = 'filled';
    const place = building(opening.workplaceId)?.name || opening.workplaceId;
    const title = `${winner.name} hired as ${opening.title}`;
    const body = `${place} ne ${winner.name} ko ${opening.title} ki post par rakha. ${opening.applicants.length} log applied the.`;
    if (hooks.news) hooks.news(title, body);
    else { state.news.unshift({ id: uid('news'), title, body, at: state.minutes }); state.news = state.news.slice(0, 80); }
  }
  state.jobOpenings = openings.filter(o => !o.filledBy || state.minutes - o.closesAt < 1440).slice(-30);
}
