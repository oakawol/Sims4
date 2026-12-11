import type { Actor, RentalState, WorldState } from './types';
import { PLAYER_WEEKLY_RENT } from './employment';
import { recordRentSettlement } from './bills';
import { building } from './world';
import { recordBusinessRevenue } from './community-aid';

const WEEK = 7 * 1440;
const NPC_WEEKLY_RENT = 600;

/** Old purchased homes ended rent before explicit ownership was saved. */
export function ownsHome(actor: Actor, homeId: string): boolean {
  return !!actor.ownedHomes?.includes(homeId)
    || typeof actor.online === 'boolean' && actor.home === homeId
      && !Number.isFinite(actor.rentDue) && !actor.rental
      && !!building(homeId) && ['home','playerhome'].includes(building(homeId)!.kind);
}

/** The tenancy supplies a business contact; it does not grant friendship or trust. */
export const RENTAL_LANDLORDS: Readonly<Record<string, string>> = Object.freeze({
  playerhome: 'isha',
  home_office: 'vikram', home_cafe: 'rekha', home_medical: 'isha',
  home_police: 'amit', home_shop: 'vikram', home_craft: 'amit',
  home_river: 'vikram', home_vendor: 'rekha', home_elite: 'isha',
  home_courier: 'rekha', home_market: 'amit', home_garden: 'vikram',
  kamal_apartments: 'isha', saraswati_apartments: 'vikram',
  family_home_1: 'isha', family_home_2: 'vikram', family_home_3: 'rekha',
  family_home_4: 'amit', family_home_5: 'isha', family_home_6: 'vikram',
  family_home_7: 'rekha', family_home_8: 'amit', family_home_9: 'isha',
  family_home_10: 'vikram', family_home_11: 'rekha', family_home_12: 'amit',
  family_home_13: 'isha', family_home_14: 'vikram',
  home_station: 'rekha', home_lake: 'isha', home_sale: 'vikram', gang_malwa: 'malwa_enforcer', gang_sarafa: 'sarafa_enforcer',
});

export interface RentalHooks {
  transaction: (actor: Actor, amount: number, reason: string) => void;
  say: (id: string, text: string) => void;
}

export function rentalLandlord(state: WorldState, homeId: string): Actor | undefined {
  return state.npcs[RENTAL_LANDLORDS[homeId]];
}

function contact(p: Actor, landlord: Actor) {
  p.contacts ||= [];
  landlord.contacts ||= [];
  if (!p.contacts.includes(landlord.id)) p.contacts.push(landlord.id);
  if (!landlord.contacts.includes(p.id)) landlord.contacts.push(p.id);
  p.relationships ||= {};
  landlord.relationships ||= {};
  p.relationships[landlord.id] ||= { trust: 35, affection: 5, attraction: 0, status: 'landlord', conversations: 0, memories: ['They manage my rental home.'] };
  landlord.relationships[p.id] ||= { trust: 35, affection: 5, attraction: 0, status: 'tenant', conversations: 0, memories: ['They rent a home from me.'] };
}

function ensureRental(state: WorldState, actor: Actor): RentalState | undefined {
  if (actor.rentDue === undefined || !Number.isFinite(actor.rentDue)) {
    delete actor.rental;
    return;
  }
  const landlord = rentalLandlord(state, actor.home);
  if (!landlord || landlord.id === actor.id) return;
  if (!actor.rental || actor.rental.homeId !== actor.home || actor.rental.landlordId !== landlord.id) {
    actor.rental = { homeId: actor.home, landlordId: landlord.id, startedAt: state.minutes };
  }
  if (state.players[actor.id]) contact(actor, landlord);
  return actor.rental;
}

/** Migrate existing tenants without changing their bill date, money or friendships. */
export function ensureRentals(state: WorldState): void {
  for (const actor of [...Object.values(state.npcs), ...Object.values(state.players)]) ensureRental(state, actor);
}

function phone(state: WorldState, actor: Actor, lease: RentalState, key: string, text: string) {
  const id = `rent-${actor.id}-${lease.homeId}-${key}`;
  state.messages ||= [];
  if (state.messages.some(message => message.id === id)) return;
  state.messages.push({ id, from: lease.landlordId, to: actor.id, text, at: state.minutes, channel: 'phone' });
}

function dueDate(at: number): string {
  const minute = Math.floor(at % 1440);
  return `day ${Math.floor(at / 1440) + 1} at ${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/** One reminder per active tenant per game day, including the first day of a lease. */
export function rentalTick(state: WorldState): void {
  const day = Math.floor(state.minutes / 1440);
  for (const actor of Object.values(state.players)) {
    if (!actor.online) continue;
    const lease = ensureRental(state, actor);
    if (!lease || lease.lastReminderDay === day) continue;
    const first = lease.lastReminderDay === undefined;
    lease.lastReminderDay = day;
    const landlord = state.npcs[lease.landlordId];
    const home = building(lease.homeId)?.name || 'your home';
    const introduction = first ? `Hi ${actor.name}, I’m ${landlord.name}, your landlord at ${home}. ` : `Hi ${actor.name}, a rent reminder for ${home}. `;
    const lastBill = lease.lastBill ? lease.lastBill.status === 'paid'
      ? ` Your last ₹${lease.lastBill.amount} rent payment was received.`
      : ` Your last ₹${lease.lastBill.amount} rent bill was missed and added to your debt.` : '';
    const debt = actor.debt ? ` Your current total debt is ₹${Math.round(actor.debt)}.` : '';
    phone(state, actor, lease, `reminder-${day}`, `${introduction}Rent and utilities are ₹${PLAYER_WEEKLY_RENT} per week, next due ${dueDate(actor.rentDue!)}. Please keep enough in your bank or cash for the automatic payment.${lastBill}${debt} You can message me here about the flat.`);
  }
}

/** Existing weekly billing, now attributed to a real landlord with a phone receipt. */
export function settleRent(state: WorldState, actor: Actor, hooks: RentalHooks): void {
  const player = !!state.players[actor.id];
  if (player && !actor.online || actor.rentDue === undefined || !Number.isFinite(actor.rentDue) || state.minutes < actor.rentDue) return;
  const lease = ensureRental(state, actor);
  const due = actor.rentDue;
  const amount = player ? PLAYER_WEEKLY_RENT : NPC_WEEKLY_RENT;
  // Married joint household: rent/bills split half-half between spouses.
  const household = actor.householdId ? state.households?.[actor.householdId] : undefined;
  const spouse = household?.married && household.billsSplit && actor.marriedTo
    ? (state.players[actor.marriedTo] || state.npcs[actor.marriedTo]) : undefined;
  if (spouse && spouse.id !== actor.id && spouse.home === actor.home) {
    const half = Math.round(amount / 2), otherHalf = amount - half;
    const payShare = (who: Actor, share: number) => {
      if (who.cash + who.bank < share) { who.debt = (who.debt || 0) + share; return false; }
      const fromBank = Math.min(who.bank, share); who.bank -= fromBank;
      const fromCash = share - fromBank;
      if (fromCash) hooks.transaction(who, -fromCash, 'Shared household rent (half share)');
      if (fromBank) state.ledger.push({ at: state.minutes, actor: who.id, amount: -fromBank, reason: 'Shared household rent (half share, bank)' });
      return true;
    };
    const paidA = payShare(actor, half), paidB = payShare(spouse, otherHalf);
    if (lease) { const received = (paidA ? half : 0) + (paidB ? otherHalf : 0); state.npcs[lease.landlordId].bank += received; recordBusinessRevenue(state, 'rental_' + lease.landlordId, received); lease.lastBill = { at: due, amount, status: paidA && paidB ? 'paid' : 'missed' }; }
    if (player) { hooks.say(actor.id, `Shared rent: tumne ₹${half} aur ${spouse.name} ne ₹${otherHalf} diya.`); recordRentSettlement(state, actor, due, amount, paidA && paidB); }
    actor.rentDue += WEEK; state.ledger = state.ledger.slice(-500); return;
  }
  const paid = actor.cash + actor.bank >= amount;
  if (paid) {
    const fromBank = Math.min(actor.bank, amount);
    actor.bank -= fromBank;
    // Keep the full debit visible in banking history, including a bank-only payment.
    const fromCash = amount - fromBank;
    if (fromCash) hooks.transaction(actor, -fromCash, player ? 'Weekly rent and utilities' : 'Household utilities and rent');
    if (fromBank) state.ledger.push({ at: state.minutes, actor: actor.id, amount: -fromBank, reason: player ? 'Weekly rent and utilities (bank)' : 'Household utilities and rent (bank)' });
    if (lease) {
      state.npcs[lease.landlordId].bank += amount;
      // Rental income is business revenue: it enters the Community Aid
      // business-tax base (tax is deducted from the landlord at settlement).
      recordBusinessRevenue(state, 'rental_' + lease.landlordId, amount);
      lease.lastBill = { at: due, amount, status: 'paid' };
    }
    if (player) hooks.say(actor.id, `₹${amount} rent and utilities paid.`);
  } else {
    actor.debt = (actor.debt || 0) + amount;
    if (lease) lease.lastBill = { at: due, amount, status: 'missed' };
    if (player) {
      hooks.say(actor.id, `Rent missed: ₹${amount} added to debt. Interest accrues daily.`);
      if (actor.debt > 5000) {
        actor.home = 'playerhome';
        hooks.say(actor.id, 'Eviction notice: community shelter remains available at Aangan.');
      }
    }
  }
  if (player) recordRentSettlement(state, actor, due, amount, paid);
  actor.rentDue += WEEK;
  state.ledger = state.ledger.slice(-500);
  if (lease && player) {
    const paid = lease.lastBill!.status === 'paid';
    phone(state, actor, lease, `bill-${due}`, paid
      ? `I received your ₹${amount} rent and utilities for ${building(lease.homeId)?.name || 'your home'}, thank you. Your next payment is due ${dueDate(actor.rentDue)}.`
      : `Your ₹${amount} rent and utilities payment for ${building(lease.homeId)?.name || 'your home'} could not go through. It has been added to your debt; please check Paisa to repay it. Your next weekly bill is due ${dueDate(actor.rentDue)}.`);
  }
}

/** Buying a home ends future rent, while existing debts and chat history remain. */
export function endRental(state: WorldState, actor: Actor): void {
  const lease = actor.rental;
  if (lease) phone(state, actor, lease, `closed-${state.minutes}`, `Congratulations on buying your home, ${actor.name}. Your tenancy has ended, so there are no further rent reminders or weekly rent charges. Any existing debt remains payable through Paisa.`);
  delete actor.rental;
  delete actor.rentDue;
}
