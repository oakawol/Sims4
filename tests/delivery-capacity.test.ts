import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { onShift } from '../shared/work';
import { freshNeeds } from '../shared/world';
import { mealDeliveryResidents } from '../shared/restaurant';

function fixture() {
  const sim = new Simulation(); sim.state.minutes = 600; sim.state.eventsEnabled = false;
  sim.addPlayer('delivery-observer', 'Observer', 'female');
  for (const a of Object.values(sim.state.npcs)) { a.lastMeal = 1e9; a.needs = freshNeeds(); }
  return { sim, restaurant: (sim as any).restaurant };
}
describe('fixed NPC delivery addresses and finite capacity', () => {
  it('accepts eligible meal orders at work as well as home while workplace customers keep working', () => {
    const { sim, restaurant } = fixture(); sim.state.minutes = 800;
    const cohort = mealDeliveryResidents(sim.state, 1).map(id => sim.state.npcs[id]);
    for (const [index, a] of cohort.entries()) {
      Object.assign(a, { zone: index % 2 ? a.home : 'office', workplace: index % 2 ? '' : 'office', x: 12, y: 14,
        cash: 10000, lastMeal: 0, job: index % 2 ? 'Unemployed' : 'Software developer', shift: [540, 1020],
        npcRoster: index % 2 ? Array(7).fill(null) : Array.from({ length: 7 }, () => [540, 1020]) });
      restaurant.schedule(a, false);
    }
    const orders = sim.state.foodOrders || [];
    expect(orders.some(o => o.address?.kind === 'work')).toBe(true);
    expect(orders.some(o => o.address?.kind === 'home')).toBe(true);
    for (const order of orders.filter(o => o.address?.kind === 'work')) {
      expect(sim.state.npcs[order.customerId].zone).toBe('office');
      expect(sim.state.npcs[order.customerId].activity).not.toMatch(/^Waiting/);
    }
  });
  it('rejects road orders and stops peak orders at one clubbed batch of four outstanding per fit scheduled rider', () => {
    const { sim, restaurant } = fixture(), a = sim.state.npcs.rahul;
    Object.assign(a, { zone: 'town', x: 50, y: 58, cash: 10000 });
    expect(restaurant.order(a, 'poha', 1, 1)).toMatch(/home|workplace|address/i);
    const riders = Object.values(sim.state.npcs).filter(n => n.job === 'Food delivery rider' && onShift(n, sim.state.minutes));
    const customers = Object.values(sim.state.npcs).filter(n => n.job !== 'Food delivery rider');
    for (const customer of customers) {
      Object.assign(customer, { zone: customer.home, x: 12, y: 14, cash: 10000 });
      restaurant.order(customer, 'poha', 1, 1);
    }
    const orders = sim.state.foodOrders || [];
    expect(orders.length).toBeGreaterThan(0); expect(orders.length).toBeLessThanOrEqual(riders.length * 4);
    expect(orders.every(o => o.address?.kind === 'home' && o.address.zone !== 'town')).toBe(true);
    expect(orders.every(o => o.eta! > sim.state.minutes && o.eta! < o.address!.availableUntil)).toBe(true);
    expect(Math.max(...orders.map(o => o.eta!))).toBeGreaterThan(Math.min(...orders.map(o => o.eta!)));
    const unavailable = fixture(), riderPool = Object.values(unavailable.sim.state.npcs).filter(n => n.job === 'Food delivery rider');
    for (const rider of riderPool) rider.jailUntil = 1e9;
    const customer = unavailable.sim.state.npcs.rahul;
    Object.assign(customer, { zone: customer.home, cash: 10000 });
    expect(unavailable.restaurant.order(customer, 'poha', 1, 1)).toMatch(/capacity/i);
    expect(unavailable.sim.state.foodOrders || []).toHaveLength(0);
  });

  it('refunds an invalidated fixed address exactly once across repeated updates and reload', () => {
    const { sim, restaurant } = fixture(), a = sim.state.npcs.rahul;
    Object.assign(a, { zone: a.home, x: 12, y: 14, cash: 10000 });
    const cash = a.cash;
    expect(restaurant.order(a, 'poha', 1, 1)).toMatch(/order placed/i);
    const order = sim.state.foodOrders![0], address = structuredClone(order.address);
    expect(a.cash).toBe(cash - order.total);
    a.zone = 'town'; sim.tick(.25); sim.tick(.25);
    expect(order.status).toBe('cancelled'); expect(order.address).toEqual(address); expect(a.cash).toBe(cash);
    expect(sim.state.ledger.filter(r => r.actor === a.id && r.reason === 'Restaurant delivery refund')).toHaveLength(1);
    const saved = new Simulation(structuredClone(sim.state)); saved.tick(.25);
    expect(saved.state.npcs[a.id].cash).toBe(cash);
    expect(saved.state.ledger.filter(r => r.actor === a.id && r.reason === 'Restaurant delivery refund')).toHaveLength(1);
  });
});
