import { describe, expect, it } from 'vitest';
import { ensureRentals, endRental, RENTAL_LANDLORDS, rentalTick, settleRent } from '../shared/housing';
import { PLAYER_WEEKLY_RENT } from '../shared/employment';
import { Simulation } from '../shared/sim';
import { TOWN } from '../shared/world';
import type { Actor, WorldState } from '../shared/types';

function town() {
  const simulation = new Simulation();
  const p = simulation.addPlayer('tenant', 'Tenant', 'male');
  simulation.state.eventsEnabled = false;
  ensureRentals(simulation.state);
  simulation.state.messages = [];
  delete p.rental!.lastReminderDay;
  return { simulation, state: simulation.state, p };
}
function hooks(state: WorldState) {
  return {
    transaction(actor: Actor, amount: number, reason: string) {
      actor.cash += amount;
      state.ledger.push({ at: state.minutes, actor: actor.id, amount, reason });
    },
    say: () => {},
  };
}
const rentMessages = (state: WorldState, playerId = 'tenant') => state.messages.filter(message => message.to === playerId && message.id.startsWith('rent-'));

describe('landlords and daily tenant messages', () => {
  it('assigns every residential rental a real landlord and supplies a tenancy contact without granting friendship', () => {
    const { state, p } = town();
    for (const home of TOWN.buildings.filter(b => ['home', 'playerhome'].includes(b.kind))) {
      expect(state.npcs[RENTAL_LANDLORDS[home.id]], home.id).toBeDefined();
    }
    expect(p.rental).toMatchObject({ homeId: 'playerhome', landlordId: 'isha' });
    expect(p.contacts).toContain('isha');
    expect(state.npcs.isha.contacts).toContain(p.id);
    expect(p.relationships.isha.trust).toBe(35);
    expect(p.relationships.isha.conversations).toBe(0);
    expect(state.npcs.isha.relationships[p.id].status).toBe('tenant');
    for (const npc of Object.values(state.npcs).filter(n => Number.isFinite(n.rentDue) && RENTAL_LANDLORDS[n.home] !== n.id)) {
      expect(npc.rental?.landlordId, npc.id).toBeDefined();
    }
  });

  it('reminds an unemployed tenant once per game day and persists the daily marker across reloads', () => {
    const { state, p } = town();
    const due = p.rentDue, total = p.cash + p.bank;
    rentalTick(state);
    rentalTick(state);
    expect(rentMessages(state)).toHaveLength(1);
    expect(rentMessages(state)[0]).toMatchObject({ from: 'isha', channel: 'phone' });
    expect(rentMessages(state)[0].text).toContain(`₹${PLAYER_WEEKLY_RENT} per week`);
    expect(rentMessages(state)[0].text).toContain('day 8 at 08:00');
    expect(p.cash + p.bank).toBe(total);
    expect(p.rentDue).toBe(due);
    const restored = JSON.parse(JSON.stringify(state)) as WorldState;
    ensureRentals(restored);
    rentalTick(restored);
    expect(rentMessages(restored)).toHaveLength(1);
    restored.minutes = 1440 + 480;
    rentalTick(restored);
    expect(rentMessages(restored)).toHaveLength(2);
    expect(restored.players.tenant.rental!.lastReminderDay).toBe(1);
  });

  it('does not invent reminders or payments during offline days and shows the suspended bill date on return', () => {
    const { simulation, state, p } = town();
    simulation.addPlayer('friend', 'Friend', 'female');
    rentalTick(state);
    const count = rentMessages(state).length;
    const due = p.rentDue!, money = p.cash + p.bank;
    simulation.setOnline(p.id, false);
    state.minutes += 9 * 1440;
    rentalTick(state);
    settleRent(state, p, hooks(state));
    expect(rentMessages(state)).toHaveLength(count);
    expect(p.cash + p.bank).toBe(money);
    simulation.setOnline(p.id, true);
    rentalTick(state);
    expect(p.rentDue).toBe(due + 9 * 1440);
    expect(rentMessages(state)).toHaveLength(count + 1);
    expect(rentMessages(state).at(-1)!.text).toContain('day 17 at 08:00');
  });

  it('settles exactly one weekly payment with a landlord receipt and records cash and bank debits', () => {
    const { state, p } = town();
    const landlord = state.npcs.isha, balance = landlord.bank;
    p.bank = 1500; p.cash = 500;
    state.minutes = p.rentDue!;
    const due = p.rentDue!;
    settleRent(state, p, hooks(state));
    settleRent(state, p, hooks(state));
    expect(p.bank).toBe(0);
    expect(p.cash).toBe(200);
    expect(landlord.bank).toBe(balance + PLAYER_WEEKLY_RENT);
    expect(p.rentDue).toBe(due + 7 * 1440);
    expect(p.rental!.lastBill).toMatchObject({ amount: PLAYER_WEEKLY_RENT, at: due, status: 'paid' });
    expect(rentMessages(state).filter(message => message.id.includes('-bill-'))).toHaveLength(1);
    expect(state.ledger.filter(entry => entry.actor === p.id).reduce((sum, entry) => sum + entry.amount, 0)).toBe(-PLAYER_WEEKLY_RENT);
    rentalTick(state);
    expect(rentMessages(state).at(-1)!.text).toContain('payment was received');
  });

  it('reports a missed payment honestly, leaves insufficient funds alone, and carries the status into daily reminders', () => {
    const { state, p } = town();
    p.cash = 10; p.bank = 20;
    const landlord = state.npcs.isha, balance = landlord.bank;
    state.minutes = p.rentDue!;
    settleRent(state, p, hooks(state));
    expect(p.cash + p.bank).toBe(30);
    expect(p.debt).toBe(PLAYER_WEEKLY_RENT);
    expect(landlord.bank).toBe(balance);
    expect(p.rental!.lastBill?.status).toBe('missed');
    expect(rentMessages(state).at(-1)!.text).toContain('could not go through');
    rentalTick(state);
    expect(rentMessages(state).at(-1)!.text).toContain('was missed and added to your debt');
  });

  it('ends future bills and daily reminders after buying, while preserving existing debt and relationship history', () => {
    const { state, p } = town();
    rentalTick(state);
    p.debt = 200;
    const landlord = p.rental!.landlordId;
    p.relationships[landlord].trust = 72;
    endRental(state, p);
    const count = rentMessages(state).length;
    const money = p.cash + p.bank;
    state.minutes += 10 * 1440;
    ensureRentals(state);
    rentalTick(state);
    settleRent(state, p, hooks(state));
    expect(p.rental).toBeUndefined();
    expect(p.rentDue).toBeUndefined();
    expect(rentMessages(state)).toHaveLength(count);
    expect(p.debt).toBe(200);
    expect(p.cash + p.bank).toBe(money);
    expect(p.relationships[landlord].trust).toBe(72);
    expect(rentMessages(state).at(-1)!.text).toContain('tenancy has ended');
  });

  it('keeps roommates private and uses the landlord attached to a changed address', () => {
    const { simulation, state, p } = town();
    const roommate = simulation.addPlayer('roommate', 'Roommate', 'female');
    state.messages = [];
    if (roommate.rental) delete roommate.rental.lastReminderDay;
    p.home = 'home_market';
    rentalTick(state);
    expect(p.rental?.landlordId).toBe('amit');
    expect(roommate.rental?.landlordId).toBe('isha');
    expect(rentMessages(state)[0]).toMatchObject({ from: 'amit', to: p.id });
    expect(rentMessages(state, roommate.id)[0]).toMatchObject({ from: 'isha', to: roommate.id });
    expect(rentMessages(state).every(message => message.to === p.id)).toBe(true);
  });

  it('attributes NPC rental payments to the same landlord without flooding the player inbox', () => {
    const { state } = town();
    const renter = state.npcs.rahul, landlord = state.npcs.vikram;
    renter.cash = 300; renter.bank = 500;
    const landlordBalance = landlord.bank;
    state.minutes = renter.rentDue!;
    settleRent(state, renter, hooks(state));
    expect(renter.cash + renter.bank).toBe(200);
    expect(landlord.bank).toBe(landlordBalance + 600);
    expect(renter.rental?.lastBill?.status).toBe('paid');
    expect(rentMessages(state)).toHaveLength(0);
  });
});

describe('tenancies through the live simulation', () => {
  it('starts a real landlord chat on joining and sends one new daily reminder through ticking and reloading', () => {
    let simulation = new Simulation();
    const p = simulation.addPlayer('tenant', 'Tenant', 'male');
    simulation.state.eventsEnabled = false;
    expect(p.contacts).toContain('isha');
    expect(rentMessages(simulation.state)).toHaveLength(1);
    simulation.state.minutes = 1440 + 480;
    simulation.tick(.25);
    expect(rentMessages(simulation.state)).toHaveLength(2);
    simulation = new Simulation(JSON.parse(JSON.stringify(simulation.state)));
    simulation.tick(1);
    expect(rentMessages(simulation.state)).toHaveLength(2);
    expect(simulation.getContext(p.id, 'isha')).toHaveProperty('tenancy', expect.objectContaining({ relationship: 'landlord and tenant', weeklyRent: PLAYER_WEEKLY_RENT }));
    expect(simulation.getContext(p.id, 'rahul')).toHaveProperty('tenancy', undefined);
  });

  it('charges the actual bill only once and preserves its receipt across a save', () => {
    let simulation = new Simulation();
    const p = simulation.addPlayer('tenant', 'Tenant', 'male');
    simulation.state.eventsEnabled = false;
    p.cash = 500; p.bank = 1500;
    const due = p.rentDue!;
    simulation.state.minutes = due;
    for (const npc of Object.values(simulation.state.npcs)) npc.rentDue = due + 7 * 1440;
    simulation.tick(15);
    expect(p.cash + p.bank).toBe(200);
    expect(p.rentDue).toBe(due + 7 * 1440);
    expect(rentMessages(simulation.state).filter(message => message.id.includes('-bill-'))).toHaveLength(1);
    simulation = new Simulation(JSON.parse(JSON.stringify(simulation.state)));
    simulation.tick(15);
    expect(simulation.state.players.tenant.cash + simulation.state.players.tenant.bank).toBe(200);
    expect(rentMessages(simulation.state).filter(message => message.id.includes('-bill-'))).toHaveLength(1);
  });

  it('stops reminders and automatic payments when the property purchase command succeeds', () => {
    const simulation = new Simulation();
    const p = simulation.addPlayer('tenant', 'Tenant', 'male');
    simulation.state.eventsEnabled = false;
    p.cash = 30000; p.bank = 0;
    expect(simulation.command(p.id, { type: 'property', buildingId: 'playerhome' })).toContain('own');
    expect(p.rentDue).toBeUndefined();
    expect(p.rental).toBeUndefined();
    const count = rentMessages(simulation.state).length;
    const funds = p.cash + p.bank;
    simulation.state.minutes += 8 * 1440;
    simulation.tick(15);
    expect(p.cash + p.bank).toBe(funds);
    expect(rentMessages(simulation.state)).toHaveLength(count);
  });

  it('suspends reminders and rent while offline, then uses the postponed due date on return', () => {
    const simulation = new Simulation();
    const p = simulation.addPlayer('tenant', 'Tenant', 'male');
    simulation.addPlayer('friend', 'Friend', 'female');
    simulation.state.eventsEnabled = false;
    const count = rentMessages(simulation.state).length;
    const due = p.rentDue!, at = simulation.state.minutes;
    const funds = p.cash + p.bank;
    simulation.setOnline(p.id, false);
    simulation.state.minutes += 9 * 1440;
    simulation.tick(15);
    expect(rentMessages(simulation.state)).toHaveLength(count);
    expect(p.cash + p.bank).toBe(funds);
    const elapsed = simulation.state.minutes - at;
    simulation.setOnline(p.id, true);
    simulation.tick(.25);
    expect(p.rentDue).toBe(due + elapsed);
    expect(rentMessages(simulation.state)).toHaveLength(count + 1);
    expect(rentMessages(simulation.state).at(-1)!.text).toContain('day 17 at 08:15');
  });
});
