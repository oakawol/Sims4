import type { Actor, PlayerBill, WorldState } from './types';
import { PLAYER_WEEKLY_RENT } from './economy-constants';

const WEEK = 7 * 1440;
export type BillPaymentSource = 'cash' | 'bank';
export interface BillView extends PlayerBill { upcoming?: boolean; source?: 'rent_due' | 'legacy_debt' }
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

function makeUpcomingRent(dueAt: number): BillView {
  return { id: `rent-due-${Math.round(dueAt)}`, category: 'rent', title: 'Rent and utilities', amount: PLAYER_WEEKLY_RENT,
    paidAmount: 0, outstanding: PLAYER_WEEKLY_RENT, createdAt: dueAt - WEEK, dueAt, status: 'unpaid', debtBacked: false,
    upcoming: true, source: 'rent_due' };
}

/** Only outstanding obligations are actionable; paid items remain as a receipt history. */
export function playerBills(state: WorldState, actor: Actor): BillView[] {
  const bills: BillView[] = [...(actor.bills || [])];
  if (Number.isFinite(actor.rentDue)) bills.unshift(makeUpcomingRent(actor.rentDue!));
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
  const upcomingRent = Number.isFinite(actor.rentDue) ? makeUpcomingRent(actor.rentDue!) : undefined;
  if (upcomingRent && billId === upcomingRent.id) {
    if (state.players[actor.id] !== actor) return 'Only the current player can pay a personal bill.';
    if (state.minutes >= actor.rentDue!) return 'This rent bill is already due for automatic settlement. Refresh Bills after it processes.';
    const reason = source === 'bank' ? 'Weekly rent and utilities' : 'Weekly rent and utilities';
    const problem = charge(state, actor, PLAYER_WEEKLY_RENT, source, reason, transaction);
    if (problem) return problem;
    recordPlayerBill(actor, { id: `rent-${Math.round(actor.rentDue!)}`, category: 'rent', title: 'Rent and utilities',
      amount: PLAYER_WEEKLY_RENT, paidAmount: PLAYER_WEEKLY_RENT, outstanding: 0, createdAt: state.minutes,
      dueAt: actor.rentDue, status: 'paid', paidAt: state.minutes, debtBacked: false });
    actor.rentDue = actor.rentDue! + WEEK;
    const landlord=actor.rental?.landlordId?state.npcs[actor.rental.landlordId]:undefined;
    if(landlord)landlord.bank+=PLAYER_WEEKLY_RENT;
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
  const reason = bill.category === 'rent' ? 'Rent arrears payment' : bill.category === 'traffic_fine' ? 'Traffic fine payment' : bill.category==='medical'?'Medical bill payment':'Workplace fine payment';
  const amount = money(bill.outstanding);
  const problem = charge(state, actor, amount, source, reason, transaction);
  if (problem) return problem;
  bill.paidAmount = money(bill.paidAmount + amount); bill.outstanding = 0; bill.status = 'paid'; bill.paidAt = state.minutes;
  if (bill.debtBacked) actor.debt = money(Math.max(0, (actor.debt || 0) - amount));
  if (bill.category === 'workplace_fine' && actor.employment) actor.employment.fineDebt = money(Math.max(0, (actor.employment.fineDebt || 0) - amount));
  if (bill.category === 'rent') { const landlord=actor.rental?.landlordId?state.npcs[actor.rental.landlordId]:undefined; if(landlord)landlord.bank+=amount; }
  return `Paid ₹${amount.toLocaleString('en-IN')} ${bill.title.toLowerCase()}.`;
}

/** Register automatic rent settlements as receipts and missed rent as itemized debt. */
export function recordRentSettlement(state: WorldState, actor: Actor, dueAt: number, amount: number, paid: boolean): void {
  recordPlayerBill(actor, { id: `rent-${Math.round(dueAt)}`, category: 'rent', title: 'Rent and utilities', amount,
    paidAmount: paid ? amount : 0, outstanding: paid ? 0 : amount, createdAt: state.minutes, dueAt,
    status: paid ? 'paid' : 'unpaid', ...(paid ? { paidAt: state.minutes } : {}), debtBacked: !paid });
}
