import { createCommunityAid, SALARY_TAX_MIN, SALARY_TAX_MAX, BUSINESS_TAX_MIN, BUSINESS_TAX_MAX } from './community-aid';
import { gangExportTarget, productionTarget } from './gang-economy';
import { ensureGangState } from './gangs';
import type { Actor, WorldState } from './types';

/**
 * Town-decision reviews (every 2 game-days, Kilo Auto in production):
 * Community Aid tax rates, both gangs' export/production market, and the
 * next Sarafa Community Hall venue event (wedding / birthday / party).
 * The AI only proposes numbers inside the ranges below; this module
 * clamps/steps them and applies them, so money is never invented.
 * Authored fallback keeps the same cadence when Kilo is off/429.
 */
export type VenueKind = 'wedding' | 'birthday' | 'party';
export const VENUE_KINDS: VenueKind[] = ['wedding', 'birthday', 'party'];
export const VENUE_BUILDING = 'sarafa';
export const VENUE_START_MINUTE = 18 * 60;
export const VENUE_END_MINUTE = 21 * 60;

export interface VenueEvent {
  id: string; kind: VenueKind; day: number; buildingId: string;
  hostId?: string; hostName: string; title: string; decoration: string;
  /** Everyone in town is invited; guestIds are the NPCs who RSVP'd to attend. */
  invitedCount: number; guestIds: string[]; playerInvited: boolean;
  phase: 'announced' | 'active' | 'finished'; announcedAt: number;
}
export interface TownDecisionRecord {
  day: number; source: 'kilo-auto' | 'fallback'; reason: string;
  salaryTaxRate: number; businessTaxRate: number;
  gangExport: Record<string, number>; venueKind?: VenueKind;
}
export interface TownDecisionsState {
  lastReviewDay?: number; history: TownDecisionRecord[]; venueEvent?: VenueEvent;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const finite = (v: unknown): number | undefined => Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : undefined;
const hash = (s: string) => { let h = 0; for (const c of s) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h; };

export function ensureTownDecisions(state: WorldState): TownDecisionsState {
  state.townLife ??= {};
  const d = (state.townLife.decisions ??= { history: [] }) as TownDecisionsState;
  if (!Array.isArray(d.history)) d.history = [];
  return d;
}

/** Review is due on even days from 06:00, once per cycle. */
export function townDecisionDue(state: WorldState): boolean {
  const day = Math.floor(state.minutes / 1440), minute = Math.floor(state.minutes % 1440);
  return day % 2 === 0 && minute >= 360 && ensureTownDecisions(state).lastReviewDay !== day;
}

function obligations(state: WorldState): number {
  const npcs = Object.values(state.npcs);
  const unemployed = npcs.filter(a => !a.job || a.job === 'Unemployed').length;
  const civic = npcs.filter(a => /mayor|safai|road repair|bijli|bill clerk|pujari|security guard/i.test(a.job || '')).length;
  return unemployed * 400 + civic * 1500 + 2000;
}

/** Compact context for Kilo Auto — real numbers only, ranges included. */
export function townDecisionContext(state: WorldState) {
  const aid = state.communityAid ?? createCommunityAid();
  const gangs = ensureGangState(state).factions as Record<string, any>;
  const decisions = ensureTownDecisions(state);
  return {
    day: Math.floor(state.minutes / 1440),
    communityAid: {
      balance: Math.round(aid.balance ?? 0), debt: Math.round(aid.debt ?? 0),
      salaryTaxRate: aid.salaryTaxRate ?? 0.05, businessTaxRate: aid.businessTaxRate ?? 0.30,
      dailyObligations: obligations(state),
      ranges: { salaryTaxRate: [SALARY_TAX_MIN, SALARY_TAX_MAX], businessTaxRate: [BUSINESS_TAX_MIN, BUSINESS_TAX_MAX] },
    },
    gangs: Object.fromEntries(['malwa', 'sarafa'].map(id => [id, {
      stock: gangs[id]?.stock ?? 0, budget: Math.round(gangs[id]?.budget ?? 0),
      lastSales: gangs[id]?.lastSales ?? null, lastExport: gangs[id]?.lastExport ?? null,
      exportRange: [10, 15],
    }])),
    venue: {
      building: 'Sarafa Community Hall', kinds: VENUE_KINDS,
      lastKind: decisions.venueEvent?.kind ?? null,
      lastEventDay: decisions.venueEvent?.day ?? null,
    },
  };
}

function fallbackProposal(state: WorldState) {
  const aid = state.communityAid ?? createCommunityAid();
  const need = obligations(state);
  let salary = aid.salaryTaxRate ?? 0.05, business = aid.businessTaxRate ?? 0.30, reason = 'Balance healthy, tax rates rakhe.';
  const debtGrowing = (aid.debt ?? 0) > (aid.lastReviewDebt ?? 0);
  if (debtGrowing || (aid.balance ?? 0) < need) {
    business += 0.02; reason = 'Karz badh raha hai, business tax thoda badhaya (salary tax same, common logo par bojh nahi).';
  } else if ((aid.debt ?? 0) === 0 && (aid.balance ?? 0) > need * 3) {
    business -= 0.02; reason = 'Fund me surplus hai aur karz nahi, business tax thoda kam kiya.';
  }
  const gangs = ensureGangState(state).factions as Record<string, any>;
  const day = Math.floor(state.minutes / 1440);
  const gangExport = Object.fromEntries(['malwa', 'sarafa'].map(id =>
    [id, gangExportTarget(id, day, gangs[id]?.stock ?? 0)]));
  const lastKind = ensureTownDecisions(state).venueEvent?.kind;
  const venueKind = VENUE_KINDS[(Math.floor(day / 2) + (lastKind ? VENUE_KINDS.indexOf(lastKind) + 1 : 0)) % VENUE_KINDS.length];
  return { salaryTaxRate: salary, businessTaxRate: business, gangExport, venueKind, reason };
}

const VENUE_DECOR: Record<VenueKind, string> = {
  wedding: 'marigold mandap, gulab arch aur fairy lights',
  birthday: 'balloons, banner aur cake table',
  party: 'neon lights, DJ corner aur snack counters',
};

function scheduleVenueEvent(state: WorldState, kind: VenueKind, reviewDay: number): VenueEvent | undefined {
  const decisions = ensureTownDecisions(state);
  const existing = decisions.venueEvent;
  // One event every ~4 days: reviews run every 2 days, events land 2 days
  // after the review that chose them, so skip if one is already coming.
  if (existing && existing.phase !== 'finished' && existing.day >= reviewDay) return undefined;
  if (existing && reviewDay - existing.day < 2) return undefined;
  const npcs = Object.values(state.npcs).filter(a => !a.gangResident && a.age === undefined || (a.age ?? 30) >= 18);
  const pool = npcs.length ? npcs : Object.values(state.npcs);
  if (!pool.length) return undefined;
  const host = pool[hash(`venue:${reviewDay}:${kind}`) % pool.length];
  const day = reviewDay + 2;
  const guests = [...pool].sort((a, b) => hash(`${a.id}:${day}`) - hash(`${b.id}:${day}`)).slice(0, 24).map(a => a.id);
  const title = kind === 'wedding' ? `${host.name} ke parivaar ki shaadi`
    : kind === 'birthday' ? `${host.name} ka janamdin` : 'Mohalla party night';
  const event: VenueEvent = {
    id: `venue-${day}-${kind}`, kind, day, buildingId: VENUE_BUILDING,
    hostId: host.id, hostName: host.name, title, decoration: VENUE_DECOR[kind],
    invitedCount: Object.keys(state.npcs).length + Object.keys(state.players).length,
    guestIds: guests, playerInvited: true, phase: 'announced', announcedAt: state.minutes,
  };
  decisions.venueEvent = event;
  state.news.unshift({
    id: `news-${event.id}`, at: state.minutes,
    title: `Sarafa Community Hall: ${title}`,
    body: `Day ${day + 1} shaam 6–9 baje ${title} hai. Hall ${event.decoration} se sajega. Poore mohalle ko nyota hai — sab aana!`,
  });
  state.news = state.news.slice(0, 80);
  return event;
}

/**
 * Apply one review cycle. `proposal` is the Kilo Auto JSON (untrusted);
 * anything missing/out of range falls back per-field. Idempotent per day.
 */
export function applyTownDecision(state: WorldState, proposal?: any, source: 'kilo-auto' | 'fallback' = proposal ? 'kilo-auto' : 'fallback'): TownDecisionRecord | undefined {
  const day = Math.floor(state.minutes / 1440);
  const decisions = ensureTownDecisions(state);
  if (decisions.lastReviewDay === day) return undefined;
  const fb = fallbackProposal(state);
  const aid = state.communityAid ??= createCommunityAid();
  aid.ledger ??= []; aid.reviews ??= [];
  const oldSalary = aid.salaryTaxRate ?? 0.05, oldBusiness = aid.businessTaxRate ?? 0.30;
  // Step-limit AI moves so one review can never swing taxes wildly.
  const salary = oldSalary; // Salary tax par haath nahi — sirf business tax adjust hota hai.
  const business = clamp(finite(proposal?.businessTaxRate) ?? fb.businessTaxRate, oldBusiness - 0.02, oldBusiness + 0.02);
  aid.salaryTaxRate = clamp(Math.round(salary * 1000) / 1000, SALARY_TAX_MIN, SALARY_TAX_MAX);
  aid.businessTaxRate = clamp(Math.round(business * 1000) / 1000, BUSINESS_TAX_MIN, BUSINESS_TAX_MAX);
  const reason = String(proposal?.reason || fb.reason).slice(0, 240);

  const gangs = ensureGangState(state).factions as Record<string, any>;
  const gangExport: Record<string, number> = {};
  for (const id of ['malwa', 'sarafa']) {
    const faction = gangs[id]; if (!faction) continue;
    const target = clamp(Math.round(finite(proposal?.gangExport?.[id]) ?? fb.gangExport[id]), 10, 15);
    gangExport[id] = target;
    faction.aiExportTarget = target;
    faction.productionTarget = productionTarget(id, day, faction.stock ?? 0, target);
    faction.marketLog = `${source === 'kilo-auto' ? 'Kilo Auto' : 'Fallback'} market review day ${day}: export ${target}, make ${faction.productionTarget}`;
  }

  const kind = VENUE_KINDS.includes(proposal?.venueKind) ? proposal.venueKind as VenueKind : fb.venueKind;
  const venue = scheduleVenueEvent(state, kind, day);

  const record: TownDecisionRecord = {
    day, source, reason, salaryTaxRate: aid.salaryTaxRate, businessTaxRate: aid.businessTaxRate,
    gangExport, venueKind: venue?.kind,
  };
  decisions.lastReviewDay = day; aid.lastReviewDebt = aid.debt ?? 0;
  decisions.history = [...decisions.history, record].slice(-12);
  aid.reviews.push({
    day, balance: aid.balance, debt: aid.debt ?? 0,
    oldSalaryTax: oldSalary, newSalaryTax: aid.salaryTaxRate,
    oldBusinessTax: oldBusiness, newBusinessTax: aid.businessTaxRate,
    reason, source,
  });
  aid.reviews = aid.reviews.slice(-12);
  aid.ledger.push({ day, source: 'mayor', destination: 'community-aid', amount: 0, reason: `Tax review (${source}): salary ${Math.round(aid.salaryTaxRate * 100)}%, business ${Math.round(aid.businessTaxRate * 100)}% — ${reason}` });
  return record;
}

/**
 * Per-tick lifecycle: authored fallback if the server AI job never ran
 * (offline / no keys) by 18:00 on a due day, plus venue phase changes.
 * Returns notices for online players (invites / event start).
 */
export function tickTownDecisions(state: WorldState): string[] {
  const notices: string[] = [];
  const day = Math.floor(state.minutes / 1440), minute = Math.floor(state.minutes % 1440);
  if (townDecisionDue(state) && minute >= VENUE_START_MINUTE) {
    const record = applyTownDecision(state);
    if (record) notices.push(`Mayor tax review: salary tax ${Math.round(record.salaryTaxRate * 100)}%, business tax ${Math.round(record.businessTaxRate * 100)}%.`);
  }
  const event = ensureTownDecisions(state).venueEvent;
  if (event && event.phase === 'announced' && day === event.day && minute >= VENUE_START_MINUTE - 30) {
    event.phase = 'active';
    state.news.unshift({
      id: `news-${event.id}-live`, at: state.minutes,
      title: `${event.title} shuru!`,
      body: `Sarafa Community Hall saj gaya hai (${event.decoration}). Shaam 9 baje tak sabka swagat hai.`,
    });
    state.news = state.news.slice(0, 80);
    notices.push(`🎉 ${event.title} Sarafa Community Hall me shuru ho gaya — tumhe bhi nyota hai!`);
  }
  if (event && event.phase === 'active' && (day > event.day || minute >= VENUE_END_MINUTE)) {
    event.phase = 'finished';
    for (const id of event.guestIds) {
      const guest = state.npcs[id];
      if (guest && guest.zone === VENUE_BUILDING) guest.needs.social = Math.min(100, guest.needs.social + 15);
    }
  }
  return notices;
}

export function activeVenueEvent(state: WorldState): VenueEvent | undefined {
  const event = ensureTownDecisions(state).venueEvent;
  return event && event.phase === 'active' ? event : undefined;
}

/** RSVP'd guests walk to the hall during the event (off-shift only). */
export function venueEventThink(
  state: WorldState, actor: Actor,
  goal: (actor: Actor, zone: string, point: { x: number; y: number }, activity: string) => void,
  busy: boolean,
): boolean {
  const event = activeVenueEvent(state);
  if (!event || busy || !event.guestIds.includes(actor.id)) return false;
  if (actor.jailUntil > state.minutes || actor.hospitalUntil > state.minutes || actor.vehicle) return false;
  const index = event.guestIds.indexOf(actor.id);
  const point = { x: 5 + (index % 6) * 2.4, y: 9 + Math.floor(index / 6) * 1.6 };
  const label = event.kind === 'wedding' ? `Shaadi me shamil — ${event.title}`
    : event.kind === 'birthday' ? `Janamdin party — ${event.title}` : `Party night — ${event.title}`;
  goal(actor, VENUE_BUILDING, point, label);
  if (actor.zone === VENUE_BUILDING) actor.needs.social = Math.min(100, actor.needs.social + 0.5);
  return true;
}
