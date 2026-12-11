import type { Actor, PlayerBill, WorldState } from './types';
import { PLAYER_WEEKLY_RENT } from './economy-constants';
import { electricityBill } from './town-services';
import { creditBijliRevenue } from './pension';
import { recordBusinessRevenue } from './community-aid';

const WEEK = 7 * 1440;
export const ELECTRICITY_BILL_DAYS = 30;
export const ELECTRICITY_BILL_PERIOD =
 ELECTRICITY_BILL_DAYS * 1440;
export const ELECTRICITY_BILL_AMOUNT =
 electricityBill(1, false);
export type BillPaymentSource = 'cash' | 'bank';
export interface BillView extends PlayerBill { upcoming?: boolean; source?: 'rent_due' | 'electricity_due' | 'legacy_debt' }
type Transaction = (actor: Actor, amount: number, reason: string) => void;
const money = (amount: number) => Math.round(amount * 100) / 100;

/** Store a private, save-compatible rent/workplace bill. */
export function recordPlayerBill(actor: Actor, bill: PlayerBill): void {
  const bills = actor.bills ||= [];
  const existing = bills.find(item => item.id === bill.id);
  if (existing) Object.assign(existing, bill);
  else bills.unshift(bill);
  const paid = bills.filter(item => item.status === 'paid');
  if (paid.length > 64) {
    const remove = new Set(paid.slice(64).map(item => item.id));
    actor.bills = bills.filter(item => !remove.has(item.id));
  }
}

export function recordWorkplaceFine(state: WorldState, actor: Actor, id: string, title: string, amount: number, paid: number): void {
  const accounted = actor.workplaceFinesAccounted ?? (actor.bills || [])
    .filter(bill => bill.category === 'workplace_fine').reduce((sum, bill) => sum + bill.amount, 0);
  actor.workplaceFinesAccounted = Math.max(accounted + (actor.bills?.some(bill => bill.id === id) ? 0 : amount), actor.employment?.fines || 0);
  const paidAmount = money(Math.max(0, Math.min(amount, paid)));
  const outstanding = money(Math.max(0, amount - paidAmount));
  if (outstanding && actor.employment) actor.employment.fineDebt = money((actor.employment.fineDebt || 0) + outstanding);
  recordPlayerBill(actor, {
    id, category: 'workplace_fine', title, amount, paidAmount, outstanding,
    createdAt: state.minutes, status: outstanding ? 'unpaid' : 'paid',
    ...(outstanding ? {} : { paidAt: state.minutes }), debtBacked: outstanding > 0,
  });
}

/** Restore fines from saves made before itemized Bills without charging them again. */
export function restoreWorkplaceFineHistory(state: WorldState, actor: Actor): void {
  const fines = Math.max(0, actor.employment?.fines || 0);
  const existing = actor.bills || [];
  const fineBills = existing.filter(bill => bill.category === 'workplace_fine');
  const accounted = actor.workplaceFinesAccounted ?? fineBills.reduce((sum, bill) => sum + bill.amount, 0);
  const missing = Math.max(0, fines - accounted);
  actor.workplaceFinesAccounted = Math.max(fines, accounted);
  if (!missing) return;
  const unallocatedDebt = Math.max(0, (actor.debt || 0) - existing
    .filter(bill => bill.debtBacked && bill.status === 'unpaid').reduce((sum, bill) => sum + bill.outstanding, 0));
  const knownFineDebt = Math.max(0, (actor.employment?.fineDebt || 0) - fineBills
    .filter(bill => bill.status === 'unpaid').reduce((sum, bill) => sum + bill.outstanding, 0));
  const outstanding = Math.min(missing, unallocatedDebt, knownFineDebt);
  // Old saves may mix rent, interest and fines in debt. Keep uncertain history
  // visible without inventing a payable balance or claiming it was settled.
  const status = outstanding ? 'unpaid' : unallocatedDebt ? 'recorded' : 'paid';
  const createdAt = (state.workEmails || []).filter(email => email.playerId === actor.id && email.kind === 'fine')
    .reduce((at, email) => Math.min(at, email.at), state.minutes);
  recordPlayerBill(actor, { id: `workplace-earlier-${actor.id}-${accounted}`, category: 'workplace_fine',
    title: 'Earlier workplace fines', amount: missing, paidAmount: status === 'recorded' ? 0 : missing - outstanding,
    outstanding, createdAt, status, debtBacked: outstanding > 0 });
}

/** Advance-payment cap: only the NEXT one period may be paid early.
 *  An upcoming rent is advance-payable only inside its own 7-day period
 *  and bijli only inside its 30-day period, so paying once pushes the
 *  due date beyond the window and repeated clicks cannot drain cash
 *  for many future periods. */
export function billAdvanceLocked(bill: BillView, minutes: number): boolean {
  if (!bill.upcoming || bill.dueAt === undefined) return false;
  const period = bill.category === 'rent' ? WEEK : bill.category === 'electricity' ? ELECTRICITY_BILL_PERIOD : 0;
  return period > 0 && bill.dueAt - minutes > period;
}
export function billAdvanceMessage(bill: BillView): string {
  const days = bill.category === 'rent' ? 7 : 30;
  const label = bill.category === 'rent' ? 'rent' : 'electricity bill';
  return `Advance limit: sirf agla ek period pehle pay kar sakte ho. Ye ${label} Day ${Math.floor((bill.dueAt || 0) / 1440) + 1} ko due hai — due date ke ${days} din ke andar hi advance pay hoga. No charge made.`;
}

function makeUpcomingRent(dueAt: number): BillView {
  return { id: `rent-due-${Math.round(dueAt)}`, category: 'rent', title: 'Rent and utilities', amount: PLAYER_WEEKLY_RENT,
    paidAmount: 0, outstanding: PLAYER_WEEKLY_RENT, createdAt: dueAt - WEEK, dueAt, status: 'unpaid', debtBacked: false,
    upcoming: true, source: 'rent_due' };
}

/** Only outstanding obligations are actionable; paid items remain as a receipt history. */
export function playerBills(state: WorldState, actor: Actor): BillView[] {
  const bills: BillView[] = [...(actor.bills || [])];
  if (Number.isFinite(actor.rentDue)) bills.unshift(makeUpcomingRent(actor.rentDue!));
  if (Number.isFinite(actor.electricityDue))
    bills.unshift(makeUpcomingElectricity(actor.electricityDue!));
  const categorizedDebt = (actor.bills || []).filter(item => item.debtBacked && item.status === 'unpaid')
    .reduce((sum, item) => sum + item.outstanding, 0);
  const legacyDebt = money(Math.max(0, (actor.debt || 0) - categorizedDebt));
  if (legacyDebt > 0) bills.unshift({ id: `general-debt-${actor.id}`, category: 'workplace_fine', title: 'Other outstanding debt',
    amount: legacyDebt, paidAmount: 0, outstanding: legacyDebt, createdAt: state.minutes, status: 'unpaid', debtBacked: true,
    source: 'legacy_debt' });
  return bills.sort((a, b) => {
    if ((a.status === 'unpaid') !== (b.status === 'unpaid')) return a.status === 'unpaid' ? -1 : 1;
    if (a.status === 'unpaid') return (a.dueAt ?? a.createdAt) - (b.dueAt ?? b.createdAt);
    return (b.paidAt ?? b.createdAt) - (a.paidAt ?? a.createdAt);
  });
}

function charge(state: WorldState, actor: Actor, amount: number, source: BillPaymentSource, reason: string, transaction: Transaction): string | undefined {
  amount = money(amount);
  if (!Number.isSafeInteger(Math.round(amount * 100)) || amount <= 0) return 'This bill has no payable balance.';
  if (source === 'cash') {
    if (money(actor.cash) < amount) return 'Not enough cash to pay this bill.';
    transaction(actor, -amount, reason);
  } else if (source === 'bank') {
    if (money(actor.bank) < amount) return 'Not enough money in your bank account to pay this bill.';
    actor.bank = money(actor.bank - amount);
    state.ledger.push({ at: state.minutes, actor: actor.id, amount: -amount, reason: `${reason} (bank)` });
    state.ledger = state.ledger.slice(-500);
  } else return 'Choose cash or bank as the payment source.';
  return undefined;
}

function reduceCategorizedDebt(actor: Actor, amount: number, paidAt: number): number {
  let remaining = amount;
  const debtBills = (actor.bills || []).filter(bill => bill.debtBacked && bill.status === 'unpaid')
    .sort((a, b) => a.createdAt - b.createdAt);
  for (const bill of debtBills) {
    const paid = money(Math.min(remaining, bill.outstanding));
    if (!paid) continue;
    bill.outstanding = money(bill.outstanding - paid);
    bill.paidAmount = money(bill.paidAmount + paid);
    remaining = money(remaining - paid);
    if (bill.category === 'workplace_fine' && actor.employment) actor.employment.fineDebt = money(Math.max(0, (actor.employment.fineDebt || 0) - paid));
    if (bill.outstanding <= 0) { bill.outstanding = 0; bill.status = 'paid'; bill.paidAt = paidAt; }
    if (!remaining) break;
  }
  return money(amount - remaining);
}

/** Keep the existing Paisa repay-debt action consistent with named Bills entries. */
export function payExistingDebt(actor: Actor, amount: number, paidAt: number, transaction: Transaction): string {
  const payable = money(Math.min(amount, Math.max(0, actor.cash), Math.max(0, actor.debt || 0)));
  if (!Number.isSafeInteger(Math.round(payable * 100)) || payable <= 0) return 'No payable debt or insufficient cash.';
  actor.debt = money(Math.max(0, (actor.debt || 0) - payable));
  reduceCategorizedDebt(actor, payable, paidAt);
  transaction(actor, -payable, 'Debt repayment');
  return `Repaid ₹${payable}.`;
}

/** Manually pay the full current bill from cash or bank, with server-side validation. */
export function payPlayerBill(state: WorldState, actor: Actor, billId: string, source: BillPaymentSource, transaction: Transaction): string {
  const upcomingElectricity =
    Number.isFinite(actor.electricityDue)
      ? makeUpcomingElectricity(actor.electricityDue!)
      : undefined;
  if (upcomingElectricity &&
      billId === upcomingElectricity.id) {
    if (state.players[actor.id] !== actor)
      return 'Only the current player can pay a personal bill.';
    if (state.minutes >= actor.electricityDue!)
      return 'This electricity bill is already due. '
        + 'Refresh Bills after it is issued.';
    if (billAdvanceLocked(upcomingElectricity, state.minutes))
      return billAdvanceMessage(upcomingElectricity);
    const problem = charge(state, actor,
      ELECTRICITY_BILL_AMOUNT, source,
      'Monthly electricity bill', transaction);
    if (problem) return problem;
    creditBijliRevenue(state, actor.id, ELECTRICITY_BILL_AMOUNT);
    recordPlayerBill(actor, {
      id: `electricity-${Math.round(actor.electricityDue!)}`,
      category: 'electricity',
      title: 'Electricity bill (bijli)',
      amount: ELECTRICITY_BILL_AMOUNT,
      paidAmount: ELECTRICITY_BILL_AMOUNT,
      outstanding: 0, createdAt: state.minutes,
      dueAt: actor.electricityDue, status: 'paid',
      paidAt: state.minutes, debtBacked: false });
    actor.electricityDue =
      actor.electricityDue! + ELECTRICITY_BILL_PERIOD;
    return `Paid ${ELECTRICITY_BILL_AMOUNT} for the `
      + 'monthly electricity bill. '
      + 'Your next bill is due in 30 days.';
  }
  const upcomingRent = Number.isFinite(actor.rentDue) ? makeUpcomingRent(actor.rentDue!) : undefined;
  if (upcomingRent && billId === upcomingRent.id) {
    if (state.players[actor.id] !== actor) return 'Only the current player can pay a personal bill.';
    if (state.minutes >= actor.rentDue!) return 'This rent bill is already due for automatic settlement. Refresh Bills after it processes.';
    if (billAdvanceLocked(upcomingRent, state.minutes)) return billAdvanceMessage(upcomingRent);
    const reason = source === 'bank' ? 'Weekly rent and utilities' : 'Weekly rent and utilities';
    const problem = charge(state, actor, PLAYER_WEEKLY_RENT, source, reason, transaction);
    if (problem) return problem;
    recordPlayerBill(actor, { id: `rent-${Math.round(actor.rentDue!)}`, category: 'rent', title: 'Rent and utilities',
      amount: PLAYER_WEEKLY_RENT, paidAmount: PLAYER_WEEKLY_RENT, outstanding: 0, createdAt: state.minutes,
      dueAt: actor.rentDue, status: 'paid', paidAt: state.minutes, debtBacked: false });
    actor.rentDue = actor.rentDue! + WEEK;
    const landlord=actor.rental?.landlordId?state.npcs[actor.rental.landlordId]:undefined;
    if(landlord){landlord.bank+=PLAYER_WEEKLY_RENT;recordBusinessRevenue(state,'rental_'+landlord.id,PLAYER_WEEKLY_RENT);}
    return `Paid ₹${PLAYER_WEEKLY_RENT.toLocaleString('en-IN')} rent and utilities. Your next bill is due in 7 days.`;
  }
  if (billId === `general-debt-${actor.id}`) {
    const categorizedDebt = (actor.bills || []).filter(bill => bill.debtBacked && bill.status === 'unpaid')
      .reduce((sum, bill) => sum + bill.outstanding, 0);
    const amount = money(Math.max(0, (actor.debt || 0) - categorizedDebt));
    if (amount <= 0) return 'Choose one of your own outstanding bills.';
    const problem = charge(state, actor, amount, source, 'Debt repayment', transaction);
    if (problem) return problem;
    actor.debt = money(Math.max(0, (actor.debt || 0) - amount));
    return `Repaid ₹${amount} outstanding debt.`;
  }
  const bill = actor.bills?.find(item => item.id === billId && item.status === 'unpaid' && item.outstanding > 0);
  if (!bill) return 'Choose one of your own outstanding bills.';
  const reason = bill.category === 'rent' ? 'Rent arrears payment' : bill.category === 'traffic_fine' ? 'Traffic fine payment' : bill.category==='medical'?'Medical bill payment':bill.category==='electricity'?'Electricity bill payment':bill.category==='education'?'Education fees payment':'Workplace fine payment';
  const amount = money(bill.outstanding);
  const problem = charge(state, actor, amount, source, reason, transaction);
  if (problem) return problem;
  bill.paidAmount = money(bill.paidAmount + amount); bill.outstanding = 0; bill.status = 'paid'; bill.paidAt = state.minutes;
  if (bill.debtBacked) actor.debt = money(Math.max(0, (actor.debt || 0) - amount));
  if (bill.category === 'workplace_fine' && actor.employment) actor.employment.fineDebt = money(Math.max(0, (actor.employment.fineDebt || 0) - amount));
  if (bill.category === 'rent') { const landlord=actor.rental?.landlordId?state.npcs[actor.rental.landlordId]:undefined; if(landlord){landlord.bank+=amount;recordBusinessRevenue(state,'rental_'+landlord.id,amount);} }
  if (bill.category === 'education') { const biz=/college/i.test(bill.title)?'college':'school'; const stock=state.stock?.[biz]; if(stock)stock.cash=(stock.cash||0)+amount; recordBusinessRevenue(state,biz,amount); }
  if (bill.category === 'medical') { const stock=state.stock?.hospital; if(stock)stock.cash=(stock.cash||0)+amount; recordBusinessRevenue(state,'hospital',amount); }
  if (bill.category === 'electricity') creditBijliRevenue(state, actor.id, amount);
  let restored = false;
  if (bill.category === 'electricity' && actor.powerCut
      && !(actor.bills || []).some(item => item.category === 'electricity'
        && item.status === 'unpaid' && item.outstanding > 0
        && (item.dueAt ?? Infinity) <= state.minutes)) {
    actor.powerCut = false; delete actor.powerCutAt; restored = true;
  }
  return `Paid ₹${amount.toLocaleString('en-IN')} ${bill.title.toLowerCase()}.`
    + (restored ? ' Bijli wapas aa gayi — power restored at home.' : '');
}

/** Register automatic rent settlements as receipts and missed rent as itemized debt. */
export function recordRentSettlement(state: WorldState, actor: Actor, dueAt: number, amount: number, paid: boolean): void {
  recordPlayerBill(actor, { id: `rent-${Math.round(dueAt)}`, category: 'rent', title: 'Rent and utilities', amount,
    paidAmount: paid ? amount : 0, outstanding: paid ? 0 : amount, createdAt: state.minutes, dueAt,
    status: paid ? 'paid' : 'unpaid', ...(paid ? { paidAt: state.minutes } : {}), debtBacked: !paid });
}

function makeUpcomingElectricity(dueAt: number): BillView {
  return { id: `electricity-due-${Math.round(dueAt)}`,
    category: 'electricity',
    title: 'Electricity bill (bijli)',
    amount: ELECTRICITY_BILL_AMOUNT, paidAmount: 0,
    outstanding: ELECTRICITY_BILL_AMOUNT,
    createdAt: dueAt - ELECTRICITY_BILL_PERIOD,
    dueAt, status: 'unpaid', debtBacked: false,
    upcoming: true, source: 'electricity_due' };
}
/** Issue the monthly electricity (bijli) bill. */
export function settleElectricityBill(
  state: WorldState, actor: Actor): number {
  if (state.players[actor.id] !== actor) return 0;
  if (!actor.online) return 0;
  if (!Number.isFinite(actor.electricityDue)) {
    actor.electricityDue =
      state.minutes + ELECTRICITY_BILL_PERIOD;
    return 0;
  }
  let issued = 0;
  while (actor.electricityDue! <= state.minutes
      && issued < 24) {
    const dueAt = actor.electricityDue!;
    recordPlayerBill(actor, {
      id: `electricity-${Math.round(dueAt)}`,
      category: 'electricity',
      title: 'Electricity bill (bijli)',
      amount: ELECTRICITY_BILL_AMOUNT,
      paidAmount: 0,
      outstanding: ELECTRICITY_BILL_AMOUNT,
      createdAt: dueAt, dueAt: dueAt + 7 * 1440,
      status: 'unpaid', debtBacked: false });
    actor.electricityDue = dueAt + ELECTRICITY_BILL_PERIOD;
    issued++;
  }
  if (actor.electricityDue! <= state.minutes)
    actor.electricityDue =
      state.minutes + ELECTRICITY_BILL_PERIOD;
  return issued;
}

export const ELECTRICITY_LATE_FEE_MIN = 50;
export const ELECTRICITY_POWER_CUT_GRACE_DAYS = 3;
export interface ElectricityEnforcement { lateFees: number; powerCut: boolean; restored: boolean }

/**
 * Bijli enforcement for issued (not upcoming) electricity bills: one late
 * fee (10%, min ₹50) once past the pay-by date, then a power cut after a
 * 3-day grace. Paying every overdue bill restores power in payPlayerBill;
 * this also self-heals a stale cut when nothing overdue remains.
 */
export function enforceElectricity(state: WorldState, actor: Actor): ElectricityEnforcement {
  const result: ElectricityEnforcement = { lateFees: 0, powerCut: false, restored: false };
  if (state.players[actor.id] !== actor || !actor.online) return result;
  const overdue = (actor.bills || []).filter(bill => bill.category === 'electricity'
    && bill.status === 'unpaid' && bill.outstanding > 0
    && (bill.dueAt ?? Infinity) <= state.minutes);
  for (const bill of overdue) {
    if (bill.lateFeeAt === undefined) {
      const fee = Math.max(ELECTRICITY_LATE_FEE_MIN, Math.round(bill.outstanding * 0.1));
      bill.lateFee = fee; bill.lateFeeAt = state.minutes;
      bill.amount = money(bill.amount + fee);
      bill.outstanding = money(bill.outstanding + fee);
      result.lateFees += fee;
    }
  }
  const cutDue = overdue.some(bill =>
    state.minutes >= (bill.dueAt ?? 0) + ELECTRICITY_POWER_CUT_GRACE_DAYS * 1440);
  if (cutDue && !actor.powerCut) {
    actor.powerCut = true; actor.powerCutAt = state.minutes; result.powerCut = true;
  } else if (!overdue.length && actor.powerCut) {
    actor.powerCut = false; delete actor.powerCutAt; result.restored = true;
  }
  return result;
}
