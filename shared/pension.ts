import type { Actor, WorldState } from './types';
import { createCommunityAid, recordAidIncome, recordAidSpend } from './community-aid';

/** Provident Fund: 2% of every salaried wage, before net pay is credited. */
export const PF_RATE = 0.02;
/** Daily old-age pension for retired / 60+ residents. */
export const ELDER_PENSION_DAILY = 500;
/** Monthly bijli bill charged per NPC household (same flat rate as players). */
export const NPC_BIJLI_BILL = 420;
export const BIJLI_COLLECTION_DAYS = 30;

export function ensurePensionFund(state: WorldState): number {
  if (!Number.isFinite(state.pensionFund) || (state.pensionFund ?? 0) < 0) state.pensionFund = 0;
  return state.pensionFund!;
}

/**
 * Deduct 2% PF from a gross wage: credits the worker's personal pfBalance
 * tracker and the city pensionFund pool. Returns the PF amount so callers
 * credit only (gross - pf) as net pay. Gang/illegal income never passes
 * through here (callers gate on salaried work).
 */
export function deductPF(state: WorldState, actor: Actor, gross: number): number {
  if (!(gross > 0)) return 0;
  const pf = Math.round(gross * PF_RATE);
  if (pf <= 0) return 0;
  actor.pfBalance = (actor.pfBalance || 0) + pf;
  state.pensionFund = ensurePensionFund(state) + pf;
  return pf;
}

export function isElder(actor: Actor): boolean {
  return actor.retired === true || (actor.age ?? 0) >= 60;
}

function aidLedger(state: WorldState, day: number, source: string, destination: string, amount: number, reason: string) {
  const aid = state.communityAid ??= createCommunityAid();
  (aid.ledger ??= []).push({ day, source, destination, amount: Math.round(amount), reason });
  return aid;
}

/** Borrow from the community bank when the Aid fund cannot cover a payout. */
function ensureAidFunds(state: WorldState, day: number, needed: number) {
  const aid = state.communityAid ??= createCommunityAid();
  if ((aid.balance ?? 0) >= needed) return aid;
  const loan = needed - (aid.balance ?? 0);
  aid.balance = (aid.balance ?? 0) + loan;
  aid.debt = (aid.debt ?? 0) + loan;
  aidLedger(state, day, 'community-bank', 'community-aid', loan, 'Loan for obligations');
  return aid;
}

/**
 * Pay ₹500/day to every retired/elder resident for `day` (idempotent per
 * actor via lastPensionDay). Draws the pensionFund first; any shortfall is
 * covered by Community Aid with a transparent fallback ledger entry.
 * Returns total paid.
 */
export function payElderPensions(state: WorldState, day: number): number {
  ensurePensionFund(state);
  let total = 0;
  for (const actor of [...Object.values(state.npcs), ...Object.values(state.players)]) {
    if (!isElder(actor) || actor.lastPensionDay === day) continue;
    actor.lastPensionDay = day;
    const fromFund = Math.min(ELDER_PENSION_DAILY, Math.max(0, Math.floor(state.pensionFund!)));
    const shortfall = ELDER_PENSION_DAILY - fromFund;
    state.pensionFund = state.pensionFund! - fromFund;
    if (shortfall > 0) {
      const aid = ensureAidFunds(state, day, shortfall);
      aid.balance -= shortfall; recordAidSpend(aid, day, shortfall);
      aidLedger(state, day, 'community-aid', actor.id, shortfall,
        'Elder Pension Disbursement (Community Aid Fallback)');
    }
    actor.bank += ELDER_PENSION_DAILY;
    state.ledger.push({ at: day * 1440, actor: actor.id, amount: ELDER_PENSION_DAILY,
      reason: shortfall > 0
        ? `Elder pension ₹${ELDER_PENSION_DAILY}/day (pension fund ₹${fromFund} + Community Aid fallback ₹${shortfall})`
        : `Elder pension ₹${ELDER_PENSION_DAILY}/day (pension fund)` });
    total += ELDER_PENSION_DAILY;
  }
  state.ledger = state.ledger.slice(-500);
  return total;
}

/** Route a bijli (electricity) bill collection 100% into Community Aid. */
export function creditBijliRevenue(state: WorldState, payerId: string, amount: number): number {
  if (!(amount > 0)) return 0;
  const day = Math.floor(state.minutes / 1440);
  const aid = state.communityAid ??= createCommunityAid();
  aid.balance = (aid.balance ?? 0) + amount; recordAidIncome(aid, day, amount);
  aidLedger(state, day, payerId, 'community-aid', amount, 'Bijli Vibhag electricity bill revenue');
  return amount;
}

/**
 * Monthly bijli collection from NPC households: one flat bill per home
 * building, paid by an adult resident of that home (bank first, then cash;
 * skipped if they cannot pay). 100% lands in Community Aid. Idempotent per
 * 30-day cycle via state.lastBijliCollectionDay.
 */
export function collectNpcBijli(state: WorldState, day: number): number {
  if (state.lastBijliCollectionDay !== undefined
    && day - state.lastBijliCollectionDay < BIJLI_COLLECTION_DAYS) return 0;
  state.lastBijliCollectionDay = day;
  const homes = new Map<string, Actor>();
  for (const npc of Object.values(state.npcs)) {
    if (!npc.home || npc.gangResident || (npc.age ?? 30) < 18) continue;
    if (!homes.has(npc.home)) homes.set(npc.home, npc);
  }
  let total = 0;
  for (const payer of homes.values()) {
    if (payer.bank >= NPC_BIJLI_BILL) payer.bank -= NPC_BIJLI_BILL;
    else if (payer.cash >= NPC_BIJLI_BILL) payer.cash -= NPC_BIJLI_BILL;
    else continue;
    creditBijliRevenue(state, payer.id, NPC_BIJLI_BILL);
    state.ledger.push({ at: state.minutes, actor: payer.id, amount: -NPC_BIJLI_BILL,
      reason: 'Monthly electricity bill (bijli)' });
    total += NPC_BIJLI_BILL;
  }
  state.ledger = state.ledger.slice(-500);
  return total;
}

/**
 * Daily pension economy: elder pensions every day + monthly NPC bijli
 * collection. Safe to call repeatedly for the same day.
 */
export function tickPensionEconomy(state: WorldState, day: number): { pensions: number; bijli: number } {
  return { pensions: payElderPensions(state, day), bijli: collectNpcBijli(state, day) };
}
