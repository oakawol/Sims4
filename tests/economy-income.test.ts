import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import { Simulation } from '../shared/sim';
import { createState, freshNeeds } from '../shared/world';

const DAY = 1440;

function town(id: string, at = 600) {
  const state = createState(); state.minutes = at; state.eventsEnabled = false;
  const sim = new Simulation(state); sim.addPlayer('observer', 'Observer', 'male');
  const actor = sim.state.npcs[id];
  // Fix unrelated decisions while exercising normal authoritative time/payroll.
  Object.assign(actor, { cash: 0, bank: 0, needs: freshNeeds(), rentDue: at + 10 * DAY,
    lastPaidDay: -1, workdays: 7, npcRoster: undefined, engagedUntil: at + 10 * DAY });
  sim.state.npcs = { [id]: actor };
  return { sim, actor };
}

function advance(sim: Simulation, minutes: number) {
  while (minutes > 0) { const step = Math.min(30, minutes); sim.tick(step); minutes -= step; }
}

function wages(sim: Simulation, actor: Actor) {
  return sim.state.ledger.filter(row => row.actor === actor.id && row.reason === 'Daily wages');
}

describe('resident daily income', () => {
  it('gives unemployed residents exactly ₹400 per game day in bank through reloads, without a job or player windfall', () => {
    let { sim, actor } = town('chetan'); actor.job = 'Unemployed'; actor.workplace = '';
    const playerCash = sim.state.players.observer.cash;
    advance(sim, 30);
    // Current design: ₹400/day Community Aid, credited to bank (midnight
    // credit / catch-up sweep), never cash in hand.
    expect(actor.bank).toBe(400); expect(actor.cash).toBe(0); expect(actor.lastSupportDay).toBe(0);
    expect(actor.workplace).toBe(''); expect(actor.job).toBe('Unemployed'); expect(wages(sim, actor)).toHaveLength(0);
    const snapshot = structuredClone(sim.state); sim = new Simulation(snapshot);
    actor = sim.state.npcs.chetan; sim.state.npcs = { [actor.id]: actor };
    advance(sim, 30); expect(actor.bank).toBe(400); expect(actor.cash).toBe(0);
    sim.state.minutes = DAY; advance(sim, 1);
    expect(actor.bank).toBe(800); expect(actor.cash).toBe(0); expect(actor.lastSupportDay).toBe(1);
    expect(sim.state.players.observer.cash).toBe(playerCash);
    expect(sim.state.ledger.filter(row => row.actor === actor.id && row.reason.startsWith('Daily unemployment support'))).toHaveLength(2);
    sim.state.speed = 0; advance(sim, 30); expect(actor.bank).toBe(800);
    sim.state.speed = 1; sim.setOnline('observer', false); advance(sim, 30); expect(actor.bank).toBe(800);
  });

  it('pays a full assigned salary after real duty and never stacks pay in the same shift or after reload', () => {
    let { sim, actor } = town('rahul');
    Object.assign(actor, { zone: 'office', x: 3, y: 6, activity: 'Coding at laptop', shift: [540, 1020] });
    advance(sim, 90); expect(actor.cash).toBe(0); expect(actor.npcWork?.minutes).toBe(90);
    const snapshot = structuredClone(sim.state); sim = new Simulation(snapshot);
    actor = sim.state.npcs.rahul; sim.state.npcs = { [actor.id]: actor };
    advance(sim, 30);
    expect(actor.cash).toBe(actor.salary); expect(actor.earnedIncome).toBe(actor.salary); expect(wages(sim, actor)).toHaveLength(1);
    advance(sim, 180); expect(actor.cash).toBe(actor.salary); expect(wages(sim, actor)).toHaveLength(1);
    sim.state.minutes = DAY + 600; advance(sim, 120);
    expect(actor.cash).toBe(actor.salary! * 2); expect(wages(sim, actor)).toHaveLength(2);
  });

  it('does not count home leisure, off days or yesterday’s incomplete attendance as today’s work', () => {
    const { sim, actor } = town('rahul');
    Object.assign(actor, { zone: actor.home, activity: 'Relaxing at home', shift: [540, 1020] });
    advance(sim, 120); expect(wages(sim, actor)).toHaveLength(0);
    Object.assign(actor, { zone: 'office', activity: 'Coding at laptop' });
    advance(sim, 90); expect(actor.npcWork?.minutes).toBe(90);
    sim.state.minutes = DAY + 600; advance(sim, 30);
    expect(actor.npcWork?.minutes).toBe(30); expect(wages(sim, actor)).toHaveLength(0);
    actor.workdays = 0; advance(sim, 120); expect(wages(sim, actor)).toHaveLength(0);
  });

  it('counts a food rider’s actual delivery duty away from the restaurant toward daily salary', () => {
    const { sim, actor } = town('food_courier', 600);
    Object.assign(actor, { zone: 'town', x: 40, y: 27, activity: 'Driving to deliver a restaurant meal' });
    sim.state.foodOrders = [{ id: 'working-delivery', customerId: 'observer', playerId: 'observer', courierId: actor.id,
      item: 'poha', quantity: 1, total: 25, status: 'delivering', createdAt: 600, updatedAt: 600, expiresAt: 1200 }];
    // Preserve the test route while payroll advances; service handoffs have their
    // own integration coverage, and should not erase this rider's working time.
    const ride = sim.state.vehicles.find(vehicle => vehicle.assignedTo === actor.id);
    if (ride) ride.fuel = 0;
    advance(sim, 120);
    expect(actor.zone).not.toBe('cafe'); expect(wages(sim, actor)).toHaveLength(1);
    // Salary design: the daily wage is exactly the assigned salary, and
    // the rider who did the delivery also keeps its ₹7 completion tip.
    expect(wages(sim, actor)[0].amount).toBe(actor.salary);
    expect(sim.state.ledger.filter(row => row.actor === actor.id && row.reason === 'Restaurant delivery completed')).toEqual([
      expect.objectContaining({ amount: 7, incomeKind: 'tip' }),
    ]);
    expect(actor.cash).toBe(actor.salary! + 7);
  });

  it('keeps overnight attendance in one shift across midnight and pays it once', () => {
    let { sim, actor } = town('imtiyaz', 1380);
    Object.assign(actor, { zone: 'town', x: 57, y: 27, activity: 'Patrolling the neighbourhood', shift: [1320, 1800], npcRoster: Array.from({length:7},()=>[1320,1800] as [number,number]) });
    advance(sim, 90); expect(actor.npcWork?.day).toBe(0); expect(actor.cash).toBe(0);
    const snapshot = structuredClone(sim.state); sim = new Simulation(snapshot);
    actor = sim.state.npcs.imtiyaz; sim.state.npcs = { [actor.id]: actor };
    advance(sim, 30); expect(actor.lastPaidDay).toBe(0); expect(actor.cash).toBe(actor.salary);
    advance(sim, 180); expect(wages(sim, actor)).toHaveLength(1);
    sim.state.minutes = DAY + 1320; advance(sim, 120);
    expect(actor.lastPaidDay).toBe(1); expect(wages(sim, actor)).toHaveLength(2);
  });

  it('buys one household grocery pack instead of spending spare cash on twelve meals at once', () => {
    const { sim, actor } = town('rahul', 800), grocer = createState().npcs.amit;
    Object.assign(actor, { zone: 'grocer', x: 7, y: 12, cash: 500, inventory: {}, lastMeal: 999 });
    delete (actor as Actor & { engagedUntil?: number }).engagedUntil;
    Object.assign(grocer, { zone: 'grocer', workdays: 7, npcRoster: undefined, engagedUntil: 900 });
    sim.state.npcs.amit = grocer;
    advance(sim, 2);
    expect(actor.cash).toBe(390); expect(actor.inventory.groceries).toBe(4);
    expect(sim.state.ledger.find(row => row.actor === actor.id && row.reason === 'Household grocery shopping')?.amount).toBe(-110);
  });
});
