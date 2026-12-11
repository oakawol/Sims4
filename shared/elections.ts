import type { Actor, Point, Vehicle, WorldState } from './types';
import { building, freshNeeds } from './world';
import { clampTaxRates, createCommunityAid, ensureAidFunds, recordAidSpend, retainSalaryTax, salaryTaxRateOf } from './community-aid';
import { deductPF } from './pension';
import { advanceAlongRoute, driveRoute, insideBuildingFootprint, isOpen, roadPointNear, standAt } from './pathfinding';
import { vehicleSpeed } from './movement';
import { recordBurst } from './gunfire';
import { candidacyBlock } from './court';

/** Convicted residents cannot file Mayor candidacy until expunged. */
export function mayorCandidacyBlock(actor: Actor): string | undefined { return candidacyBlock(actor); }

/**
 * Mayor elections every 15 game days: polling on Day 15, 30, 45, 60, ...
 *
 * Plan
 * ----
 * - Two real resident candidates: Rakesh Malviya (BJP, incumbent civic_mayor)
 *   and Meera Chauhan (Congress, freelancer_1). Winner is Mayor, loser is
 *   Opposition Leader; both keep living in town, nobody is spawned.
 * - Each party publishes a different policy bundle: salary tax, business
 *   tax, petrol price multiplier and food price multiplier. The winning
 *   bundle is applied to Community Aid tax rates and to the actual petrol
 *   and restaurant/shop food prices charged in the simulation.
 * - Campaign runs for 3 days before polling (rallies at Election Bhavan,
 *   manifestos in News + the phone Election app). Kilo Auto (background,
 *   non-immediate) may rewrite slogans and nudge each bundle inside hard
 *   bounds; authored bundles are the fallback and are never labelled AI.
 * - Polling day 08:00-18:00 at the dedicated Election Bhavan. NPC voters
 *   physically travel there in batches and vote; the player votes there too.
 *   On-duty police are deployed around the building for the whole day.
 * - Sarafa supports Congress, Malwa Riders support BJP. On polling day each
 *   gang sends armed members to disrupt the other side: intimidation first,
 *   and sometimes firing near the queue. Bystanders can be hurt by stray
 *   fire, shooters get wanted/crime records, deployed police respond and
 *   handcuff them, and frightened voters may stay home (turnout drops).
 * - Counting 18:00-20:00, then the result, new Mayor and new rates apply
 *   for the next 15-day term, until the next polling day.
 */
export type Party = 'bjp' | 'congress';
export interface PartyPolicy {
  salaryTaxRate: number; businessTaxRate: number;
  petrolMultiplier: number; foodMultiplier: number; slogan: string;
}
export interface ElectionCandidate { party: Party; actorId: string; name: string; policy: PartyPolicy }
export interface ElectionIncident { at: number; gang: 'malwa' | 'sarafa'; kind: 'intimidation' | 'firing'; actorId: string; injuredIds: string[]; arrestedIds: string[] }
export interface ElectionState {
  term: number; mayorParty: Party; mayorId: string;
  electionDay: number; phase: 'term' | 'campaign' | 'polling' | 'counting';
  candidates: Record<Party, ElectionCandidate>;
  votes: Record<Party, number>; votedBy: string[]; eligibleVoters: number;
  /** Every actor's cast ballot (NPCs and players), by actor id. */
  votedActorIds?: Record<string, Party>;
  /** Snapshot of every active NPC who must vote this election (100% turnout). */
  eligibleNpcIds?: string[];
  candidateHomes?: Partial<Record<Party, string>>;
  pendingAnnouncement?: { day: number; winner: Party; votes: Record<Party, number>; turnout: number; mayorId: string; mayorName: string };
  resultAnnouncedDay?: number;
  securityGuardIds?: string[]; mayorVehicleIds?: string[];
  mayorSalaryDay?: number; mayorSalaryShortfall?: number;
  policeDeployedIds: string[]; voterQueueIds: string[]; gangActorIds: string[];
  incidents: ElectionIncident[]; shotsFired: number; suppressedVoters: number;
  manifestoSource: 'authored' | 'ai'; manifestoDay?: number;
  lastResult?: { day: number; winner: Party; votes: Record<Party, number>; turnout: number; mayorId?: string; mayorName?: string };
  announcedPhase?: string; lastDisruptionAt?: number; disruptionPlan?: Record<'malwa' | 'sarafa', number>;
}
export const ELECTION_BUILDING_ID = 'election_bhavan';
export const MAYOR_HOUSE_ID = 'mayor_house';
export const MAYOR_DAILY_SALARY = 2000;
export const MAYOR_GUARD_IDS = ['mayor_guard_1', 'mayor_guard_2', 'mayor_guard_3', 'mayor_guard_4'];
export const MAYOR_SUV_IDS = ['mayor_suv_1', 'mayor_suv_2'];
export const MAYOR_SUV_COLOR = 0x111111;
export const ELECTION_INTERVAL_DAYS = 15;
/** First polling day as shown to players (internal day index is 14). */
export const FIRST_POLLING_DISPLAY_DAY = 15;
export const CAMPAIGN_DAYS = 3;
export const POLLING_START = 480; // 08:00
export const POLLING_END = 1080; // 18:00
export const COUNTING_END = 1200; // 20:00
export const PARTY_LABEL: Record<Party, string> = { bjp: 'BJP', congress: 'Congress' };
export const PARTY_GANG: Record<Party, 'malwa' | 'sarafa'> = { bjp: 'malwa', congress: 'sarafa' };
export const GANG_PARTY: Record<'malwa' | 'sarafa', Party> = { malwa: 'bjp', sarafa: 'congress' };
const CANDIDATE_IDS: Record<Party, string> = { bjp: 'civic_mayor', congress: 'freelancer_1' };
const CANDIDATE_NAMES: Record<Party, string> = { bjp: 'Rakesh Malviya', congress: 'Meera Chauhan' };
export const AUTHORED_POLICIES: Record<Party, PartyPolicy> = {
  // BJP: lower tax + cheaper petrol, food a little dearer.
  bjp: { salaryTaxRate: 0.04, businessTaxRate: 0.25, petrolMultiplier: 0.95, foodMultiplier: 1.0, slogan: 'Kam tax, sasta petrol, tez vikas!' },
  // Congress: higher tax funds aid, dearer petrol, cheaper food.
  congress: { salaryTaxRate: 0.07, businessTaxRate: 0.38, petrolMultiplier: 1.2, foodMultiplier: 0.85, slogan: 'Sasta khana, sabka sahara, mazboot Community Aid!' },
};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Consecutive no-progress ticks per escort SUV (stuck rescue). */
const escortStuck = new Map<string, number>();
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** Stable Z+ formation slot behind the Mayor, relative to the Mayor's
 * facing (not a fixed south offset, which swung the SUVs around him
 * every time he turned — the escort wobble). Rank 0/1 = left/right rear. */
export function escortFormationPoint(mayor: Point & { facing?: string }, rank: number): Point {
  const dir = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } }[mayor.facing || 'down'] || { x: 0, y: 1 };
  const side = rank === 0 ? -1 : 1;
  return { x: mayor.x - dir.x * 3.2 + -dir.y * side * 2.2, y: mayor.y - dir.y * 3.2 + dir.x * side * 2.2 };
}
/** Deadband + proportional approach: inside the slot the SUV holds still
 * instead of orbiting the target at full speed. */
export function escortStepFactor(distToSlot: number): number {
  if (distToSlot <= 1.6) return 0;
  return Math.min(1, (distToSlot - 1.2) / 7);
}
/** Cached convoy target per SUV: recomputing roadPointNear every tick made
 *  the target flip between equal road points and the SUV wobble in place. */
const escortTargets = new Map<string, Point>();
/** Stable pseudo-random in [0,1) so elections are reproducible in tests. */
export function electionHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}
export function electionDayOf(minutes: number): number { return Math.floor(minutes / 1440); }
/** Player-facing day number for an internal (0-based) day index. */
export const displayDay = (internalDay: number): number => internalDay + 1;
/**
 * Polling days are Day 15, 30, 45, 60, ... as shown to players, i.e.
 * internal day indices 14, 29, 44, 59, ... This returns the first such
 * internal day on/after `internalDay` (strictly after when asked).
 */
export function nextPollingDay(internalDay: number, strict = false): number {
  const first = FIRST_POLLING_DISPLAY_DAY - 1;
  const target = strict ? internalDay + 1 : internalDay;
  if (target <= first) return first;
  return first + Math.ceil((target - first) / ELECTION_INTERVAL_DAYS) * ELECTION_INTERVAL_DAYS;
}
export const isPollingDay = (internalDay: number): boolean =>
  internalDay >= FIRST_POLLING_DISPLAY_DAY - 1
  && (internalDay - (FIRST_POLLING_DISPLAY_DAY - 1)) % ELECTION_INTERVAL_DAYS === 0;
/** e.g. "Agla polling day: Day 30 (har 15 din me — Day 30, 45, 60...)" */
export function electionScheduleText(electionDay: number, currentDay = electionDay): string {
  // If a save slept past polling day, the next one is the following grid
  // day — never advertise a polling day that is already in the past.
  const next = displayDay(nextPollingDay(Math.max(electionDay, currentDay)));
  return `Agla polling day: Day ${next} (har ${ELECTION_INTERVAL_DAYS} din me — Day ${next}, ${next + ELECTION_INTERVAL_DAYS}, ${next + 2 * ELECTION_INTERVAL_DAYS}...)`;
}
export function electionPhaseAt(state: WorldState): ElectionState['phase'] {
  const e = ensureElection(state), day = electionDayOf(state.minutes), minute = ((state.minutes % 1440) + 1440) % 1440;
  if (day === e.electionDay) return minute < POLLING_START ? 'campaign' : minute < POLLING_END ? 'polling' : minute < COUNTING_END ? 'counting' : 'term';
  if (day > e.electionDay) return 'term';
  return day >= e.electionDay - CAMPAIGN_DAYS ? 'campaign' : 'term';
}
function candidate(party: Party): ElectionCandidate {
  return { party, actorId: CANDIDATE_IDS[party], name: CANDIDATE_NAMES[party], policy: { ...AUTHORED_POLICIES[party] } };
}
export function ensureElection(state: WorldState): ElectionState {
  const day = electionDayOf(state.minutes);
  if (!state.election) {
    state.election = {
      term: 1, mayorParty: 'bjp', mayorId: CANDIDATE_IDS.bjp,
      electionDay: nextPollingDay(day),
      phase: 'term',
      candidates: { bjp: candidate('bjp'), congress: candidate('congress') },
      votes: { bjp: 0, congress: 0 }, votedBy: [], eligibleVoters: 0,
      policeDeployedIds: [], voterQueueIds: [], gangActorIds: [],
      incidents: [], shotsFired: 0, suppressedVoters: 0, manifestoSource: 'authored',
    };
    applyMayor(state, 'bjp');
  }
  const e = state.election;
  // Migration from the old 14-day cycle (Day 15, 29, 43, ...): snap a
  // future polling day up to the 15/30/45/60 grid, preserving mayor,
  // candidates, votes and term. A polling day already in the past is
  // left alone so tick() can settle that election first.
  if (Number.isFinite(e.electionDay) && e.electionDay >= day && !isPollingDay(e.electionDay))
    e.electionDay = nextPollingDay(e.electionDay);
  e.votedActorIds ??= {};
  e.candidateHomes ??= {};
  for (const party of ['bjp', 'congress'] as Party[]) {
    e.candidates[party] ??= candidate(party);
    const actor = state.npcs[e.candidates[party].actorId];
    if (actor) { actor.name = e.candidates[party].name; actor.party = party; }
  }
  return e;
}
/** Spawn/maintain the Mayor's Z+ black-suit guards and black SUVs. */
export function ensureMayorSecurity(state: WorldState): void {
  const e = state.election; if (!e) return;
  const house = building(MAYOR_HOUSE_ID);
  const door = house?.door ?? { x: 80, y: 92 };
  const names = ['Arjun Rathore', 'Vikram Chauhan', 'Sameer Khan', 'Rohit Yadav'];
  e.securityGuardIds = [...MAYOR_GUARD_IDS];
  MAYOR_GUARD_IDS.forEach((id, i) => {
    // Two day guards (escort) + two night guards (house detail), so the
    // detail is covered 24h and off-duty guards actually sleep.
    const shift: [number, number] = i < 2 ? [480, 1200] : [1200, 1920];
    let guard = state.npcs[id];
    if (!guard) {
      guard = {
        id, name: names[i], age: 28 + i * 3, gender: 'male', job: 'Z+ Security Guard',
        home: MAYOR_HOUSE_ID, workplace: MAYOR_HOUSE_ID, zone: MAYOR_HOUSE_ID,
        x: 10 + i * 1.6, y: 14, sleepBedId: `${MAYOR_HOUSE_ID}:guard-bed${i + 1}`,
        color: 0x111111, skin: 0xb97a56, hair: 0x141414, facing: 'down',
        activity: 'Z+ security duty at Mayor House', cash: 1500, bank: 6000,
        needs: freshNeeds(), inventory: { pistol: 1, ammo: 24, 'clothing:uniform-zplus': 1 }, relationships: {},
        contacts: [], wanted: 0, jailUntil: 0, hospitalUntil: 0,
        salary: 1600, shift, workdays: 6, lastPaidDay: -1,
        outfitId: 'uniform-zplus', casualOutfitId: 'uniform-zplus',
      } as Actor;
      state.npcs[id] = guard;
    }
    Object.assign(guard, { job: 'Z+ Security Guard', home: MAYOR_HOUSE_ID, workplace: MAYOR_HOUSE_ID,
      salary: 1600, shift, workdays: 6, color: 0x111111,
      sleepBedId: `${MAYOR_HOUSE_ID}:guard-bed${i + 1}`,
      outfitId: 'uniform-zplus', casualOutfitId: 'uniform-zplus' });
    // Migrate a saved roster installed under the old all-day shift.
    if (guard.npcRoster?.length === 7 && guard.npcRoster.some(s => s && s[0] !== shift[0]))
      guard.npcRoster = guard.npcRoster.map(s => s ? [...shift] as [number, number] : null);
    guard.inventory['clothing:uniform-zplus'] = 1;
    guard.inventory.pistol = Math.max(1, guard.inventory.pistol || 0);
    guard.inventory.ammo ??= 24;
  });
  e.mayorVehicleIds = [...MAYOR_SUV_IDS];
  MAYOR_SUV_IDS.forEach((id, i) => {
    let suv: Vehicle | undefined = state.vehicles.find(v => v.id === id);
    const spot = { x: door.x - 2.2 + i * 4.4, y: 48 }; // marked driveway bay, clear of y=52 avenue
    if (!suv) {
      suv = { id, kind: 'suv', name: `Mayor Z+ black SUV ${i + 1}`, ...spot, zone: 'town',
        color: MAYOR_SUV_COLOR, facing: 'down', fuel: 100, health: 100,
        companyId: MAYOR_HOUSE_ID, assignedTo: MAYOR_GUARD_IDS[i], ownerId: e.mayorId,
        occupants: [], parking: { ...spot, road: { x: spot.x, y: 52 }, facing: 'down', buildingId: MAYOR_HOUSE_ID } } as any;
      state.vehicles.push(suv as Vehicle);
    }
    suv = suv as Vehicle;
    suv.kind = 'suv'; suv.color = MAYOR_SUV_COLOR; suv.companyId = MAYOR_HOUSE_ID;
    suv.assignedTo = MAYOR_GUARD_IDS[i]; suv.ownerId = e.mayorId;
    suv.name = `Mayor Z+ black SUV ${i + 1}`;
    if (!suv.driver && suv.zone === 'town' && distance(suv, spot) <= .8 && !suv.parking)
      suv.parking = { ...spot, road: { x: spot.x, y: 52 }, facing: 'down', buildingId: MAYOR_HOUSE_ID };
    // An SUV left anywhere else (old central plot, road, even a roof from
    // the pre-fix escort) is never teleported home: securityTick drives it
    // back along the carriageway, egressing to the road first if needed.
  });
  // Mayor/guards standing at the old central plot in an old save move to
  // the new house door; anyone inside the interior keeps their place
  // (beds/furniture are keyed by building id, so they carry over).
  for (const id of [e.mayorId, ...MAYOR_GUARD_IDS]) {
    const actor = id ? state.npcs[id] : undefined;
    if (actor && actor.zone === 'town' && !actor.vehicle
      && actor.x > 38 && actor.x < 54 && actor.y > 34 && actor.y < 58) {
      actor.x = door.x; actor.y = door.y + 1.5; delete actor.target; delete actor.targetZone;
    }
  }
}
/** Put the winner in the Mayor job + Mayor House; loser vacates to own home. */
export function applyMayor(state: WorldState, party: Party): void {
  const e = state.election!;
  e.candidateHomes ??= {};
  for (const p of ['bjp', 'congress'] as Party[]) {
    const actor = state.npcs[e.candidates[p].actorId];
    if (actor && actor.home !== MAYOR_HOUSE_ID && actor.home !== 'community_aid' && !e.candidateHomes[p])
      e.candidateHomes[p] = actor.home;
  }
  e.mayorParty = party; e.mayorId = e.candidates[party].actorId;
  for (const p of ['bjp', 'congress'] as Party[]) {
    const actor = state.npcs[e.candidates[p].actorId];
    if (!actor) continue;
    actor.party = p;
    if (p === party) { Object.assign(actor, { job: 'Mayor', workplace: 'community_aid', home: MAYOR_HOUSE_ID,
      sleepBedId: `${MAYOR_HOUSE_ID}:bed1`, salary: MAYOR_DAILY_SALARY, shift: [540, 1020], workdays: 6 });
      delete actor.aidEnrolled; delete actor.aidResident;
      for (const bed of state.furniture.community_aid || []) if (bed.bedReservedFor === actor.id) delete bed.bedReservedFor; }
    else {
      const ownHome = e.candidateHomes[p] || (p === 'bjp' ? 'home_market' : 'home_craft');
      Object.assign(actor, { job: 'Opposition Leader', workplace: ELECTION_BUILDING_ID, home: ownHome,
        salary: 1200, shift: [540, 1020], workdays: 6 });
      if (actor.sleepBedId?.startsWith(MAYOR_HOUSE_ID) || actor.sleepBedId?.startsWith('community_aid:')) delete actor.sleepBedId;
      delete actor.aidEnrolled; delete actor.aidResident;
      for (const bed of state.furniture.community_aid || []) if (bed.bedReservedFor === actor.id) delete bed.bedReservedFor;
      if (actor.zone === MAYOR_HOUSE_ID || actor.zone === 'community_aid') { actor.zone = ownHome; const spawn = building(ownHome)?.interior.spawn; if (spawn) { actor.x = spawn.x; actor.y = spawn.y; } }
    }
  }
  ensureMayorSecurity(state);
  const aid = state.communityAid ??= createCommunityAid();
  aid.salaryTaxRate = e.candidates[party].policy.salaryTaxRate;
  aid.businessTaxRate = e.candidates[party].policy.businessTaxRate;
  clampTaxRates(aid); // election bundle can never break the tax-rate floor
}
/**
 * Mayor's ₹2,000/day salary, paid only from the Community Aid Fund.
 * Deducts clamped at zero (no silent borrowing for this line), credits the
 * Mayor the amount actually paid, and logs the exact ledger reason plus any
 * shortfall so the fund accounts stay transparent.
 */
export function payMayorDailySalary(state: WorldState): number {
  const e = ensureElection(state), day = electionDayOf(state.minutes);
  if (e.mayorSalaryDay === day) return 0;
  const mayor = state.npcs[e.mayorId]; if (!mayor) return 0;
  e.mayorSalaryDay = day;
  const aid = state.communityAid ??= createCommunityAid();
  // Fund pays the full gross like every department salary: short fund
  // borrows from the community bank (visible debt), never a silent
  // shortfall and never thin air. Single salary tax + 2% PF deducted.
  ensureAidFunds(aid, day, MAYOR_DAILY_SALARY);
  e.mayorSalaryShortfall = 0;
  aid.balance -= MAYOR_DAILY_SALARY; recordAidSpend(aid, day, MAYOR_DAILY_SALARY);
  const reason = 'Mayor Daily Salary (Community Aid Fund)';
  aid.ledger.push({ day, source: 'community-aid', destination: mayor.id, amount: MAYOR_DAILY_SALARY, reason });
  const tax = retainSalaryTax(aid, day, mayor, MAYOR_DAILY_SALARY);
  const pf = deductPF(state, mayor, MAYOR_DAILY_SALARY);
  const net = MAYOR_DAILY_SALARY - tax - pf;
  mayor.cash += net; mayor.lastPaidDay = day;
  state.ledger.push({ actor: mayor.id, amount: net, at: state.minutes,
    reason: `${reason} (gross ₹${MAYOR_DAILY_SALARY} · salary tax ${Math.round(salaryTaxRateOf(aid) * 100)}% ₹${tax} to Community Aid · PF 2% ₹${pf} · net ₹${net})` });
  return MAYOR_DAILY_SALARY;
}
export function currentPolicy(state: WorldState): PartyPolicy {
  const e = ensureElection(state);
  return e.candidates[e.mayorParty].policy;
}
/** Actual food price charged under the sitting Mayor. */
export function electionFoodPrice(state: WorldState, basePrice: number): number {
  return Math.max(1, Math.round(basePrice * currentPolicy(state).foodMultiplier));
}
/** Actual petrol price per fuel percent under the sitting Mayor. */
export function electionPetrolPrice(state: WorldState, basePrice: number): number {
  return Math.round(basePrice * currentPolicy(state).petrolMultiplier * 100) / 100;
}
/** Validate + clamp an AI manifesto proposal; never trusts raw AI numbers. */
export function applyAiManifesto(state: WorldState, proposal: unknown): boolean {
  const e = ensureElection(state);
  if (!proposal || typeof proposal !== 'object') return false;
  const raw = proposal as Record<string, any>;
  let changed = false;
  for (const party of ['bjp', 'congress'] as Party[]) {
    const p = raw[party];
    if (!p || typeof p !== 'object') continue;
    const policy = e.candidates[party].policy, base = AUTHORED_POLICIES[party];
    const num = (v: unknown, lo: number, hi: number, fallback: number) =>
      Number.isFinite(Number(v)) ? clamp(Number(v), lo, hi) : fallback;
    // AI may nudge a bundle, but each party must stay recognisably itself:
    // BJP never taxes more than Congress, Congress food stays cheaper.
    policy.salaryTaxRate = num(p.salaryTaxRate, party === 'bjp' ? 0.03 : 0.05, party === 'bjp' ? 0.05 : 0.09, base.salaryTaxRate);
    policy.businessTaxRate = num(p.businessTaxRate, party === 'bjp' ? 0.18 : 0.3, party === 'bjp' ? 0.3 : 0.45, base.businessTaxRate);
    policy.petrolMultiplier = num(p.petrolMultiplier, party === 'bjp' ? 0.85 : 1.05, party === 'bjp' ? 1.0 : 1.3, base.petrolMultiplier);
    policy.foodMultiplier = num(p.foodMultiplier, party === 'bjp' ? 0.95 : 0.75, party === 'bjp' ? 1.05 : 0.95, base.foodMultiplier);
    if (typeof p.slogan === 'string' && p.slogan.trim()) policy.slogan = p.slogan.trim().slice(0, 90);
    changed = true;
  }
  if (changed) { e.manifestoSource = 'ai'; e.manifestoDay = electionDayOf(state.minutes); }
  return changed;
}
export function electionAppData(state: WorldState, playerId?: string) {
  const e = ensureElection(state), day = electionDayOf(state.minutes);
  return {
    phase: electionPhaseAt(state), term: e.term, mayorParty: e.mayorParty,
    mayorName: e.candidates[e.mayorParty].name, electionDay: e.electionDay,
    pollingDisplayDay: displayDay(e.electionDay), electionIntervalDays: ELECTION_INTERVAL_DAYS,
    scheduleText: electionScheduleText(e.electionDay, day),
    daysToElection: Math.max(0, e.electionDay - day),
    candidates: (['bjp', 'congress'] as Party[]).map(party => ({
      party, label: PARTY_LABEL[party], name: e.candidates[party].name,
      supportedBy: party === 'bjp' ? 'Malwa Riders' : 'Sarafa Crew',
      policy: e.candidates[party].policy, votes: electionPhaseAt(state) === 'counting' ? e.votes[party] : 0,
    })),
    turnout: e.votedBy.length, eligibleVoters: e.eligibleVoters,
    policeDeployed: e.policeDeployedIds.length, incidents: e.incidents.slice(-6),
    manifestoSource: e.manifestoSource, lastResult: e.lastResult,
    youVoted: !!playerId && e.votedBy.includes(playerId),
    yourParty: playerId ? e.votedActorIds?.[playerId] : undefined,
    mayorHome: MAYOR_HOUSE_ID, mayorSalary: MAYOR_DAILY_SALARY,
    securityGuards: e.securityGuardIds?.length || 0,
    mayorVehicles: (e.mayorVehicleIds || []).map(id => state.vehicles.find(v => v.id === id)).filter(Boolean)
      .map(v => ({ id: v!.id, kind: v!.kind, color: v!.color, name: v!.name })),
    pendingAnnouncement: !!e.pendingAnnouncement,
    building: building(ELECTION_BUILDING_ID)?.name || 'Election Bhavan',
  };
}

interface ElectionHooks {
  goal(actor: Actor, zone: string, point: Point, activity: string): void;
  stop(id: string): void;
  injure(actor: Actor, damage: number, reason: string): void;
  crime(actor: Actor, kind: string, targetId?: string): boolean;
  news(title: string, body: string): void;
  broadcast(text: string): void;
  activeShift(actor: Actor): boolean;
}
const living = (a: Actor, at: number) => a.needs.health > 25 && a.jailUntil <= at && a.hospitalUntil <= at && a.online !== false;

export class ElectionService {
  constructor(private state: WorldState, private hooks: ElectionHooks) { ensureElection(state); }
  private get e() { return ensureElection(this.state); }
  private actors() { return [...Object.values(this.state.players), ...Object.values(this.state.npcs)]; }
  /** Actors whose routine the election owns right now (think() must yield). */
  assigned(actor: Actor): boolean {
    const e = this.e, phase = electionPhaseAt(this.state);
    if ((e.securityGuardIds || MAYOR_GUARD_IDS).includes(actor.id)) return this.hooks.activeShift(actor);
    if (phase === 'term') return false;
    if (Object.values(e.candidates).some(c => c.actorId === actor.id)) return true;
    return e.policeDeployedIds.includes(actor.id) || e.voterQueueIds.includes(actor.id) || e.gangActorIds.includes(actor.id);
  }
  /** Booth prop centres inside Election Bhavan (privacy booths / EVMs). */
  boothPoints(): Point[] {
    const props = (this.state.furniture[ELECTION_BUILDING_ID] || [])
      .filter(p => ['voting_booth', 'evm'].includes(p.kind) || /voting booth/i.test(p.name || ''));
    if (props.length) return props.map(p => ({ x: p.x + (p.w || 1) / 2, y: p.y + (p.h || 1) + 0.8 }));
    return [{ x: 6.5, y: 7 }, { x: 10.5, y: 7 }, { x: 14.5, y: 7 }, { x: 18.5, y: 7 }];
  }
  nearBooth(actor: Actor): boolean {
    return actor.zone === ELECTION_BUILDING_ID
      && this.boothPoints().some(point => distance(actor, point) <= 3.5);
  }
  private castBallot(actor: Actor, party: Party, how: string): void {
    const e = this.e;
    if (e.votedBy.includes(actor.id)) return;
    e.votedBy.push(actor.id); (e.votedActorIds ??= {})[actor.id] = party; e.votes[party]++;
    actor.activity = how;
  }
  vote(actor: Actor, party: Party): string {
    const e = this.e;
    if (party !== 'bjp' && party !== 'congress') return 'Choose BJP or Congress.';
    if (electionPhaseAt(this.state) !== 'polling') return `Voting sirf polling day par hota hai — ${electionScheduleText(e.electionDay, electionDayOf(this.state.minutes))}, 8am-6pm at Election Bhavan.`;
    if (e.votedBy.includes(actor.id)) return 'You have already voted in this election.';
    if (!this.nearBooth(actor))
      return 'Stand beside a voting booth inside Election Bhavan, then press 1 for BJP or 2 for Congress.';
    this.castBallot(actor, party, `Voted for ${PARTY_LABEL[party]} at Election Bhavan`);
    return `Vote cast for ${e.candidates[party].name} (${PARTY_LABEL[party]}). Result announced tomorrow morning in Indore Post.`;
  }
  tick(_minutes: number): void {
    const e = this.e, day = electionDayOf(this.state.minutes);
    const minute = ((this.state.minutes % 1440) + 1440) % 1440;
    // A save slept through polling/counting: settle the missed election.
    if (day > e.electionDay) this.declareResult();
    const phase = electionPhaseAt(this.state);
    if (phase !== e.phase) this.enterPhase(phase);
    e.phase = phase;
    if (phase === 'campaign') this.campaign(day, minute);
    else if (phase === 'polling') this.polling(day, minute);
    else if (phase === 'counting' && minute >= COUNTING_END - 1) this.declareResult();
    this.publishPendingAnnouncement(day, minute);
    this.securityTick(_minutes);
  }
  private announce(key: string, title: string, body: string) {
    const e = this.e;
    if (e.announcedPhase === key) return;
    e.announcedPhase = key; this.hooks.news(title, body); this.hooks.broadcast(`${title}: ${body}`);
  }
  private enterPhase(phase: ElectionState['phase']) {
    const e = this.e, day = electionDayOf(this.state.minutes);
    if (phase === 'campaign') {
      e.votes = { bjp: 0, congress: 0 }; e.votedBy = []; e.votedActorIds = {}; e.incidents = [];
      e.eligibleNpcIds = Object.values(this.state.npcs).filter(a => a.ageGroup !== 'kid' && a.ageGroup !== 'teen' && (a.age === undefined || a.age >= 18)).map(a => a.id); // minors don't vote
      e.shotsFired = 0; e.suppressedVoters = 0; e.policeDeployedIds = [];
      e.voterQueueIds = []; e.gangActorIds = []; e.disruptionPlan = undefined;
      e.eligibleVoters = (e.eligibleNpcIds?.length || Object.keys(this.state.npcs).length)
        + Object.keys(this.state.players).length;
      const b = e.candidates.bjp, c = e.candidates.congress;
      this.announce(`campaign-${e.electionDay}`, 'Mayor election campaign begins',
        `${electionScheduleText(e.electionDay)} at Election Bhavan, 8am-6pm. ${b.name} (BJP): salary tax ${Math.round(b.policy.salaryTaxRate * 100)}%, business tax ${Math.round(b.policy.businessTaxRate * 100)}%, petrol x${b.policy.petrolMultiplier}, food x${b.policy.foodMultiplier}. ${c.name} (Congress): salary tax ${Math.round(c.policy.salaryTaxRate * 100)}%, business tax ${Math.round(c.policy.businessTaxRate * 100)}%, petrol x${c.policy.petrolMultiplier}, food x${c.policy.foodMultiplier}.`);
    } else if (phase === 'polling') {
      this.announce(`polling-${e.electionDay}`, 'Polling day: Mayor election',
        `Voting today (Day ${displayDay(e.electionDay)}), 8am-6pm at Election Bhavan — elections har ${ELECTION_INTERVAL_DAYS} din me hote hain, agla Day ${displayDay(e.electionDay) + ELECTION_INTERVAL_DAYS}. Police deployed outside. Sarafa backs Congress, Malwa Riders back BJP - stay alert near the queue.`);
      // Each gang plans one disruption attempt at a seeded polling hour.
      e.disruptionPlan = {
        sarafa: POLLING_START + 90 + Math.floor(electionHash(`sarafa-${e.electionDay}`) * 360),
        malwa: POLLING_START + 90 + Math.floor(electionHash(`malwa-${e.electionDay}`) * 360),
      };
    } else if (phase === 'counting') {
      this.catchUpBallots();
      this.announce(`counting-${e.electionDay}`, 'Counting begins',
        `Polling closed. Turnout ${e.votedBy.length}/${e.eligibleVoters}. Result tomorrow morning in Indore Post. ${electionScheduleText(nextPollingDay(e.electionDay, true))}.`);
      e.policeDeployedIds = []; e.voterQueueIds = []; e.gangActorIds = [];
    }
    void day;
  }
  private campaign(day: number, minute: number) {
    const e = this.e, booth = building(ELECTION_BUILDING_ID)!;
    if (minute < 540 || minute > 1140) return;
    for (const party of ['bjp', 'congress'] as Party[]) {
      const actor = this.state.npcs[e.candidates[party].actorId];
      if (!actor || !living(actor, this.state.minutes)) continue;
      const rally = party === 'bjp' ? { x: booth.door.x - 3, y: booth.door.y + 2 } : { x: booth.door.x + 3, y: booth.door.y + 2 };
      this.hooks.goal(actor, 'town', rally, `Campaign rally for ${PARTY_LABEL[party]} - ${e.candidates[party].policy.slogan}`);
      if (distance(actor, rally) < 2 && electionHash(`${actor.id}-${day}-${Math.floor(minute / 30)}`) < 0.5)
        actor.speech = { text: e.candidates[party].policy.slogan, until: this.state.minutes + 6 };
    }
  }
  private polling(day: number, minute: number) {
    const e = this.e, booth = building(ELECTION_BUILDING_ID)!, at = this.state.minutes;
    e.eligibleNpcIds ??= Object.values(this.state.npcs).filter(a => a.ageGroup !== 'kid' && a.ageGroup !== 'teen' && (a.age === undefined || a.age >= 18)).map(a => a.id);
    e.eligibleVoters = e.eligibleNpcIds.length + Object.keys(this.state.players).length;
    // Police tainat: on-duty officers hold a perimeter, then vote in turn.
    const officers = Object.values(this.state.npcs)
      .filter(a => a.job === 'Police officer' && living(a, at) && this.hooks.activeShift(a))
      .sort((a, b) => a.id.localeCompare(b.id)).slice(0, 8);
    e.policeDeployedIds = officers.map(a => a.id);
    officers.forEach((officer, i) => {
      if (e.voterQueueIds.includes(officer.id) && !e.votedBy.includes(officer.id)) return;
      const angle = (i / Math.max(1, officers.length)) * Math.PI;
      const post = { x: booth.door.x + Math.cos(angle) * 5, y: booth.door.y + 1.5 + Math.sin(angle) * 2.5 };
      if (officer.zone !== 'town' || distance(officer, post) > 1.2)
        this.hooks.goal(officer, 'town', post, 'Election duty at Election Bhavan');
      else { this.hooks.stop(officer.id); officer.activity = 'Election duty at Election Bhavan'; }
    });
    // Every active NPC votes: residents, candidates, police, gang members
    // and guards alike. Slots stagger across 08:00-15:30 so ~150 people do
    // not jam the door; anyone already inside votes immediately. Jail /
    // hospital residents cannot travel, so officials collect their catch-up
    // ballot before close (see catchUpBallots) — turnout is 100% of NPCs.
    const booths = this.boothPoints();
    const remaining = e.eligibleNpcIds
      .map(id => this.state.npcs[id]).filter(Boolean)
      .filter(a => !e.votedBy.includes(a.id));
    const slot = (a: Actor) => POLLING_START + electionHash(`slot-${a.id}-${e.electionDay}`) * 450;
    const due = remaining
      .filter(a => living(a, at) && (minute >= slot(a) || a.zone === ELECTION_BUILDING_ID || minute >= 1020))
      .sort((a, b) => Number(b.zone === ELECTION_BUILDING_ID) - Number(a.zone === ELECTION_BUILDING_ID) || slot(a) - slot(b));
    const active = due.slice(0, 36);
    e.voterQueueIds = active.map(a => a.id);
    active.forEach((voter, i) => {
      const point = booths[i % booths.length];
      if (voter.zone === ELECTION_BUILDING_ID && distance(voter, point) <= 3.2) {
        const party = this.voterChoice(voter);
        this.castBallot(voter, party, `Voted for ${PARTY_LABEL[party]} at the booth`);
        this.hooks.goal(voter, 'town', booth.door, 'Leaving Election Bhavan after voting');
      } else if (voter.zone === ELECTION_BUILDING_ID) {
        this.hooks.goal(voter, ELECTION_BUILDING_ID, point, 'Queueing at the voting booth');
      } else if (voter.zone === 'town' && distance(voter, booth.door) < 2.5) {
        this.hooks.goal(voter, ELECTION_BUILDING_ID, point, 'Voting at Election Bhavan');
      } else {
        this.hooks.goal(voter, 'town', booth.door, 'Going to vote at Election Bhavan');
      }
    });
    // Final safety net at 17:45: nobody is left uncounted.
    if (minute >= POLLING_END - 15) this.catchUpBallots();
    this.disruption(day, minute);
  }
  /**
   * Catch-up ballots before polls close: any eligible NPC who has not cast
   * a ballot in person (jailed, hospitalised, stuck travelling, or hurt in
   * election violence) has their ballot collected by election officials, so
   * NPC turnout is always 100% of active NPCs.
   */
  catchUpBallots(): number {
    const e = this.e;
    e.eligibleNpcIds ??= Object.values(this.state.npcs).filter(a => a.ageGroup !== 'kid' && a.ageGroup !== 'teen' && (a.age === undefined || a.age >= 18)).map(a => a.id);
    let cast = 0;
    for (const id of e.eligibleNpcIds) {
      const voter = this.state.npcs[id];
      if (!voter || e.votedBy.includes(id)) continue;
      const party = this.voterChoice(voter);
      const where = voter.jailUntil > this.state.minutes ? 'catch-up ballot collected at the police station'
        : voter.hospitalUntil > this.state.minutes ? 'catch-up ballot collected at hospital'
        : 'catch-up ballot collected by election officials';
      this.castBallot(voter, party, `Voted for ${PARTY_LABEL[party]} (${where})`);
      cast++;
    }
    e.voterQueueIds = [];
    return cast;
  }
  private voterChoice(voter: Actor): Party {
    const e = this.e;
    if (voter.gangResident) return GANG_PARTY[voter.gangResident.gang];
    if (voter.party === 'bjp' || voter.party === 'congress') return voter.party;
    // Policy appeal: poorer residents lean to cheap food (Congress),
    // vehicle owners / higher earners lean to cheap petrol + low tax (BJP).
    let score = electionHash(`choice-${voter.id}-${e.electionDay}`) - 0.5;
    if ((voter.salary || 0) >= 1500) score += 0.18;
    if (voter.cash + voter.bank < 1500) score -= 0.18;
    if (this.state.vehicles.some(v => v.ownerId === voter.id)) score += 0.12;
    if (voter.job === 'Unemployed') score -= 0.15;
    if (['Safai Karmachari', 'Road Repair Worker', 'Bill Clerk', 'Bijli Lineman'].includes(voter.job)) score -= 0.1;
    if (['Police officer', 'Z+ Security Guard'].includes(voter.job)) score += 0.08;
    return score >= 0 ? 'bjp' : 'congress';
  }
  /** Next-morning Indore Post result announcement, exactly once. */
  private publishPendingAnnouncement(day: number, minute: number) {
    const e = this.e, pending = e.pendingAnnouncement;
    if (!pending) return;
    if (day <= pending.day || (day === pending.day + 1 && minute < 480)) return;
    e.pendingAnnouncement = undefined;
    e.resultAnnouncedDay = day;
    const loser: Party = pending.winner === 'bjp' ? 'congress' : 'bjp';
    this.hooks.news(`Indore Post: ${PARTY_LABEL[pending.winner]} wins Mayor election`,
      `BREAKING: ${pending.mayorName} (${PARTY_LABEL[pending.winner]}) is Indore's new Mayor. Final count: BJP ${pending.votes.bjp} votes, Congress ${pending.votes.congress} votes (${PARTY_LABEL[loser]} ${pending.votes[loser]}). Turnout ${pending.turnout}. ${pending.mayorName} moves into Mayor House with Z+ security; salary ₹${MAYOR_DAILY_SALARY}/day from the Community Aid Fund. ${electionScheduleText(e.electionDay)}.`);
    this.hooks.broadcast(`Indore Post breaking: ${pending.mayorName} (${PARTY_LABEL[pending.winner]}) is the new Mayor — BJP ${pending.votes.bjp}, Congress ${pending.votes.congress}.`);
  }
  /** Z+ detail: two guards at Mayor House, two escorting the Mayor/convoy.
   *  SUVs are DRIVEN along carriageway routes at vehicle speed - never
   *  teleported to a mayor-relative offset, which used to drop them (and
   *  their guards) onto building roofs beside the Mayor. */
  private securityTick(minutes = 1) {
    const e = this.e;
    // Guards/SUVs are real residents/vehicles ensured once on load
    // (Simulation constructor) and on applyMayor. Re-ensuring every tick
    // respawned them instantly if removed and re-assigned their fields
    // each step; a missing guard now simply stays missing.
    const mayor = this.state.npcs[e.mayorId];
    const house = building(MAYOR_HOUSE_ID), door = house?.door ?? { x: 80, y: 92 };
    const guards = MAYOR_GUARD_IDS.map(id => this.state.npcs[id]).filter(Boolean);
    const suvs = MAYOR_SUV_IDS.map(id => this.state.vehicles.find(v => v.id === id)).filter(Boolean);
    const mayorOut = !!mayor && mayor.zone === 'town';
    const step = vehicleSpeed('suv') * Math.max(0, minutes);
    const driveSuv = (suv: Vehicle, guard: Actor, route: Point[], activity: string, factor = 1) => {
      // Clear any walking goal: followGoal would otherwise drag the SUV
      // along the guard's footpath, straight across lawns and roofs.
      this.hooks.stop(guard.id);
      const { point, moved, facing } = advanceAlongRoute(suv, route, step * factor);
      suv.zone = 'town'; suv.x = point.x; suv.y = point.y;
      if (moved > .01) suv.facing = facing;
      suv.driver = guard.id; delete suv.parking;
      if (moved > .01) suv.fuel = Math.max(0, suv.fuel - moved * 0.02);
      guard.zone = 'town'; guard.x = suv.x; guard.y = suv.y; guard.vehicle = suv.id;
      guard.activity = activity;
      return moved;
    };
    const escortIds = mayorOut
      ? guards.filter(g => this.hooks.activeShift(g) || g.vehicle).slice(0, 2).map(g => g.id) : [];
    guards.forEach((guard, i) => {
      if (guard.jailUntil > this.state.minutes || guard.hospitalUntil > this.state.minutes) return;
      // Off-duty guards sleep/relax at Mayor House; only a guard still
      // in an SUV finishes parking it first.
      if (!this.hooks.activeShift(guard) && !guard.vehicle) return;
      const escort = escortIds.includes(guard.id);
      if (escort && mayor) {
        // Slot by escort rank, not guard index: night guards (index 2/3)
        // escorting used to get no/wrong SUV and chase the Mayor on foot.
        const rank = escortIds.indexOf(guard.id);
        const suv = suvs[rank];
        if (suv && suv.fuel > 5) {
          // Convoy target just behind the Mayor, snapped onto the
          // carriageway and kept clear of the other SUV; the SUV then
          // drives the road route there (egressing first if an old save
          // stranded it off-road), so it can never cross a roof or lawn.
          const behind = escortFormationPoint(mayor, rank);
          const other = suvs[1 - rank];
          // While the Mayor is still on the Mayor House driveway strip,
          // SUVs hold single-file at the wide gate / their bays instead
          // of cutting across hedges to a formation slot; once he reaches
          // the avenue the convoy forms up behind him.
          const onDriveway = mayor.x >= door.x - 6 && mayor.x <= door.x + 6
            && mayor.y >= door.y - 2 && mayor.y < 50;
          const gate = { x: door.x + (rank === 0 ? -2.2 : 2.2), y: 48 };
          let target = onDriveway ? gate : escortTargets.get(suv.id);
          if (!target || distance(target, behind) > 3.5) {
            target = onDriveway ? gate : roadPointNear(behind, other ? [other, mayor] : [mayor]);
            escortTargets.set(suv.id, target);
          }
          const factor = escortStepFactor(distance(suv, target));
          if (factor > 0) {
            const moved = driveSuv(suv, guard,
              onDriveway && distance(suv, gate) < 8 ? [gate]
                : driveRoute(suv, target, other ? [other] : []),
              'Z+ escort convoy with the Mayor (black SUV)',
              Math.min(factor, Math.max(0, distance(suv, target) - 1.2) / Math.max(.01, step)));
            // Stuck rescue: no progress for several ticks (hedge/gate
            // wedge) -> reroute through the gate centre onto the avenue,
            // then to the formation slot; never stay stuck.
            const stuck = (escortStuck.get(suv.id) || 0) + (moved < .01 ? 1 : -99);
            escortStuck.set(suv.id, Math.max(0, stuck));
            if (stuck >= 3) {
              escortStuck.set(suv.id, 0);
              const rescue = roadPointNear({ x: door.x, y: 52 });
              driveSuv(suv, guard, [{ x: door.x, y: 49.5 }, rescue, target],
                'Z+ escort convoy with the Mayor (black SUV)', 1);
            }
          }
          else { guard.zone = 'town'; guard.x = suv.x; guard.y = suv.y; guard.vehicle = suv.id; guard.activity = 'Z+ escort convoy with the Mayor (black SUV)'; }
          guard.parkedVehicle = { vehicleId: suv.id, x: suv.x, y: suv.y, facing: suv.facing, buildingId: MAYOR_HOUSE_ID, at: this.state.minutes };
        } else {
          const post = standAt('town', escortFormationPoint(mayor, rank));
          if (guard.zone !== 'town' || distance(guard, post) > 1.6)
            this.hooks.goal(guard, 'town', post, 'Z+ escort walking with the Mayor');
          else guard.activity = 'Z+ escort walking with the Mayor';
        }
      } else if (suvs[i] && (suvs[i].zone !== 'town' || insideBuildingFootprint(suvs[i])
        || distance(suvs[i], { x: door.x - 2.2 + i * 4.4, y: 48 }) > .8)) {
        // Mayor home: drive the SUV back to its marked driveway bay along
        // the road, then up the driveway strip - no teleport home.
        const suv = suvs[i];
        const bay = { x: door.x - 2.2 + i * 4.4, y: 48 };
        if (suv.zone !== 'town') { suv.zone = 'town'; suv.x = bay.x; suv.y = bay.y; }
        // On the driveway strip itself, drive straight into the bay when
        // the strip is clear; re-egressing to the road every tick would
        // ping-pong the SUV between road and driveway forever.
        const stripClear = distance(suv, bay) < 14 && Array.from({ length: 21 }, (_, k) => k / 20)
          .every(t => isOpen('town', suv.x + (bay.x - suv.x) * t, suv.y + (bay.y - suv.y) * t)
            && !insideBuildingFootprint({ x: suv.x + (bay.x - suv.x) * t, y: suv.y + (bay.y - suv.y) * t }));
        const route = stripClear ? [bay] : [...driveRoute(suv, { x: door.x, y: 52 }), bay];
        driveSuv(suv, guard, route, 'Z+ returning SUV to Mayor House driveway');
        if (distance(suv, bay) <= .8) {
          suv.x = bay.x; suv.y = bay.y; suv.facing = 'down';
          suv.parking = { ...bay, road: { x: bay.x, y: 52 }, facing: 'down', buildingId: MAYOR_HOUSE_ID };
          delete suv.driver; delete guard.vehicle;
          guard.x = bay.x; guard.y = bay.y + 1.6;
          guard.parkedVehicle = { vehicleId: suv.id, x: bay.x, y: bay.y, facing: 'down', buildingId: MAYOR_HOUSE_ID, at: this.state.minutes };
        }
      } else {
        // House detail: entrance posts inside the security lobby / driveway.
        if (guard.vehicle) { const suv = this.state.vehicles.find(v => v.id === guard.vehicle); if (suv && suv.driver === guard.id) delete suv.driver; delete guard.vehicle; }
        const post = i % 2 === 0 ? { x: 9.5, y: 14.5 } : { x: 14.5, y: 14.5 };
        if (guard.zone !== MAYOR_HOUSE_ID || distance(guard, post) > 1.6)
          this.hooks.goal(guard, MAYOR_HOUSE_ID, post, 'Z+ security duty at Mayor House entrance');
        else guard.activity = 'Z+ security duty at Mayor House entrance';
      }
    });
  }
  private disruption(day: number, minute: number) {
    const e = this.e, booth = building(ELECTION_BUILDING_ID)!, at = this.state.minutes;
    for (const gang of ['sarafa', 'malwa'] as const) {
      const planned = e.disruptionPlan?.[gang];
      if (planned === undefined || minute < planned) continue;
      delete e.disruptionPlan![gang];
      const party = GANG_PARTY[gang];
      const crew = Object.values(this.state.npcs)
        .filter(a => a.gangResident?.gang === gang && a.gangResident.duty !== 'leader' && living(a, at))
        .sort((a, b) => a.id.localeCompare(b.id)).slice(0, 3);
      if (!crew.length) continue;
      e.gangActorIds = [...new Set([...e.gangActorIds, ...crew.map(a => a.id)])];
      // Deployed police are on post around the booth when the crew arrives.
      e.policeDeployedIds.forEach((id, i) => {
        const officer = this.state.npcs[id];
        if (!officer) return;
        const angle = (i / Math.max(1, e.policeDeployedIds.length)) * Math.PI;
        officer.zone = 'town';
        Object.assign(officer, standAt('town', {
          x: booth.door.x + Math.cos(angle) * 5,
          y: booth.door.y + 1.5 + Math.sin(angle) * 2.5,
        }));
      });
      const firing = electionHash(`fire-${gang}-${e.electionDay}`) < 0.55;
      const injuredIds: string[] = [], arrestedIds: string[] = [];
      crew.forEach((member, i) => {
        const post = standAt('town', { x: booth.door.x + (gang === 'malwa' ? -6 : 6) + i, y: booth.door.y + 3 });
        // The attempt triggers when the crew reaches the booth, so deployed
        // police and the queue personally witness it.
        member.zone = 'town'; member.x = post.x; member.y = post.y;
        delete member.vehicle; delete member.ridingVehicleId;
        this.hooks.goal(member, 'town', post, `Disrupting polling for ${PARTY_LABEL[party]}`);
        member.activity = firing ? 'Firing near Election Bhavan queue' : 'Intimidating voters at Election Bhavan';
        if (firing) {
          member.inventory.pistol = Math.max(1, member.inventory.pistol || 0);
          member.inventory.ammo = Math.max(0, (member.inventory.ammo || 0) - 2);
          e.shotsFired += 2;
          this.hooks.crime(member, 'election gun assault');
        } else this.hooks.crime(member, 'election intimidation');
      });
      if (firing) {
        const deployed = e.policeDeployedIds.map(id => this.state.npcs[id]).filter(Boolean);
        crew.forEach((member, i) => {
          const officer = deployed[i % Math.max(1, deployed.length)];
          if (officer) recordBurst(this.state, member, officer, { shots: 2, hits: 0, side: 'gang' });
        });
        deployed.slice(0, 3).forEach((officer, i) => {
          const member = crew[i % crew.length];
          officer.activity = 'Police - firing back from cover';
          officer.speech = { text: 'Police! Hathiyaar phenko!', until: at + 3 };
          officer.inventory.pistol = Math.max(1, officer.inventory.pistol || 0);
          officer.inventory.ammo = Math.max(9, officer.inventory.ammo || 0) - 3;
          recordBurst(this.state, officer, member, { shots: 3, hits: 1, damagePerHit: 3, side: 'police', delayBaseMs: 420 });
          this.hooks.injure(member, 3, 'police return fire');
        });
        // Public risk: voters/public near the queue can be hit by stray fire.
        const publicNear = this.actors().filter(a => !a.gangResident && a.job !== 'Police officer'
          && living(a, at) && (a.zone === ELECTION_BUILDING_ID || (a.zone === 'town' && distance(a, booth.door) < 9)));
        for (const person of publicNear.slice(0, 6)) {
          if (electionHash(`stray-${person.id}-${e.electionDay}`) < 0.35) {
            this.hooks.injure(person, 18, 'stray gunfire during election violence');
            injuredIds.push(person.id);
          }
        }
        // Voters are frightened but officials ensure every ballot is still
        // collected (catch-up), so turnout stays 100% of active NPCs.
      }
      // Deployed police respond: nearest officers move on the crew; the
      // ordinary handcuff system then arrests wanted shooters on contact.
      const police = e.policeDeployedIds.map(id => this.state.npcs[id]).filter(Boolean);
      crew.forEach((member, i) => {
        const officer = police[i % Math.max(1, police.length)];
        if (officer) this.hooks.goal(officer, 'town', member, 'Responding to election violence');
        if (firing && police.length >= 4 && electionHash(`arrest-${member.id}-${e.electionDay}`) < 0.5) {
          member.jailUntil = at + 720; member.wanted = Math.max(member.wanted, 2);
          member.zone = 'police'; member.x = 18; member.y = 5; member.activity = 'Arrested for election violence';
          arrestedIds.push(member.id);
        }
      });
      e.incidents.push({ at, gang, kind: firing ? 'firing' : 'intimidation', actorId: crew[0].id, injuredIds, arrestedIds });
      e.lastDisruptionAt = at;
      this.hooks.news(firing ? 'Firing at Election Bhavan' : 'Voters intimidated at Election Bhavan',
        `${gang === 'sarafa' ? 'Sarafa Crew' : 'Malwa Riders'} tried to disrupt polling for ${PARTY_LABEL[party]}. ${firing ? `Shots were fired near the queue; ${injuredIds.length} people hurt, ${arrestedIds.length} arrested by deployed police.` : 'Police deployed at the booth pushed them back.'}`);
      this.hooks.broadcast(firing ? 'Firing near Election Bhavan! Police are responding.' : 'Gang members are intimidating voters at Election Bhavan.');
      void day;
    }
  }
  declareResult(): void {
    const e = this.e;
    if (e.lastResult?.day === e.electionDay && e.pendingAnnouncement) return;
    // 100% NPC turnout is settled before the count is finalised.
    this.catchUpBallots();
    const winner: Party = e.votes.bjp === e.votes.congress ? e.mayorParty
      : e.votes.bjp > e.votes.congress ? 'bjp' : 'congress';
    const mayorName = e.candidates[winner].name;
    e.lastResult = { day: e.electionDay, winner, votes: { ...e.votes }, turnout: e.votedBy.length,
      mayorId: e.candidates[winner].actorId, mayorName };
    e.pendingAnnouncement = { day: e.electionDay, winner, votes: { ...e.votes },
      turnout: e.votedBy.length, mayorId: e.candidates[winner].actorId, mayorName };
    e.term++;
    applyMayor(this.state, winner);
    // Winner relocates to Mayor House; old Mayor has already vacated there.
    const mayor = this.state.npcs[e.mayorId];
    if (mayor && mayor.zone !== MAYOR_HOUSE_ID) {
      const spawn = building(MAYOR_HOUSE_ID)?.interior.spawn ?? { x: 12, y: 16 };
      this.hooks.goal(mayor, MAYOR_HOUSE_ID, spawn, 'Moving into Mayor House as the new Mayor');
    }
    e.electionDay = nextPollingDay(e.electionDay, true);
    e.phase = 'term'; e.policeDeployedIds = []; e.voterQueueIds = []; e.gangActorIds = [];
    e.manifestoSource = 'authored';
    for (const party of ['bjp', 'congress'] as Party[]) e.candidates[party].policy = { ...AUTHORED_POLICIES[party] };
  }
}
