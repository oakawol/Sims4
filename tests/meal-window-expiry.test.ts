import { describe, expect, it } from 'vitest';
import { createState } from '../shared/world';
import { FOOD_MENU, RestaurantService } from '../shared/restaurant';
import type { Actor, Point } from '../shared/types';

// Meal windows: breakfast 09:00-13:00, lunch 12:00-15:00, dinner 17:00-21:00.
// A stale lunch goal/order must expire after its window instead of sending
// a resident running to a table at 23:51.
function harness(minutes: number) {
  const state = createState();
  const { rahul, sunita, priya } = state.npcs;
  state.npcs = { rahul, sunita, priya };
  state.minutes = minutes;
  for (const actor of Object.values(state.npcs)) Object.assign(actor, {
    zone: 'cafe', x: 23, y: 8, lastMeal: -1, cash: 1000, inventory: {},
    needs: { ...actor.needs, hunger: 40, health: 100, water: 100, toilet: 100, hygiene: 100, energy: 100 },
  });
  state.ledger = [];
  const goals = new Map<string, { zone: string; point: Point; activity: string }>();
  const service = new RestaurantService(state, {
    goal: (a, zone, point, activity) => { goals.set(a.id, { zone, point, activity }); a.activity = activity; },
    stop: id => { goals.delete(id); },
    activeShift: a => a.workplace === 'cafe',
    transaction: (a, amount, reason) => { a.cash += amount; state.ledger.push({ at: state.minutes, actor: a.id, amount, reason }); },
    eat: (a, item) => { if ((a.inventory[item] || 0) > 0) { a.inventory[item]--; a.needs.hunger = Math.min(100, a.needs.hunger + FOOD_MENU.find(m => m.id === item)!.hunger); } return 'Meal eaten'; },
    say: () => {}, props: zone => state.furniture[zone],
  });
  const tick = (m = 1) => { state.minutes += m; service.tick(m); };
  return { state, service, goals, tick, diner: state.npcs.rahul as Actor };
}

describe('meal window expiry', () => {
  it('cancels a stale lunch table walk at 23:51 and sends the resident home', () => {
    const h = harness(750); // 12:30, lunch window
    h.service.serve(h.diner);
    const order = h.state.dineInOrders![0];
    expect(order.mealSlot).toBe(1);
    expect(order.status).toBe('walking');
    // Resident never arrives; clock jumps to 23:51 with the goal still live.
    Object.assign(h.diner, { zone: 'town', x: 40, y: 40, activity: 'Running · Going to a table for lunch meal' });
    h.state.minutes = 1431;
    h.tick();
    expect(order.result).toBe('cancelled');
    expect(h.diner.mealSlot).toBeUndefined();
    expect(h.diner.activity).not.toMatch(/lunch/i);
    expect(h.goals.get(h.diner.id)?.zone).toBe(h.diner.home);
    // And it stays cancelled: no lunch goal is re-issued on later ticks.
    h.tick(10);
    expect(h.goals.get(h.diner.id)?.activity ?? '').not.toMatch(/lunch/i);
    expect(h.state.dineInOrders!.filter(o => ['walking', 'seated'].includes(o.status))).toHaveLength(0);
  });

  it('does not start a stale lunch meal from schedule or serve at 23:51', () => {
    const h = harness(1431);
    h.diner.mealSlot = 1; // leftover lunch slot, waiting for a table
    h.diner.activity = 'Waiting outside for a restaurant table';
    h.goals.set(h.diner.id, { zone: 'town', point: { x: 1, y: 1 }, activity: h.diner.activity });
    expect(h.service.schedule(h.diner, false)).toBe(false);
    expect(h.diner.mealSlot).toBeUndefined();
    expect(h.goals.has(h.diner.id)).toBe(false);
    expect(h.state.dineInOrders).toHaveLength(0);
    // Hunger arrival at the cafe at night with a stale slot seats nobody.
    h.diner.mealSlot = 1;
    h.service.serve(h.diner);
    expect(h.state.dineInOrders).toHaveLength(0);
    expect(h.diner.mealSlot).toBeUndefined();
  });

  it('keeps a dinner walk inside its window and during the short grace', () => {
    const h = harness(1230); // 20:30, dinner window
    h.service.serve(h.diner);
    const order = h.state.dineInOrders![0];
    expect(order.mealSlot).toBe(2);
    Object.assign(h.diner, { zone: 'town', x: 40, y: 40 });
    h.state.minutes = 1280; // 21:20, inside the 30-minute arrival grace
    h.tick();
    expect(order.status).toBe('walking');
    expect(h.goals.get(h.diner.id)?.activity).toMatch(/dinner/i);
    h.state.minutes = 1431; // 23:51, long past dinner
    h.tick();
    expect(order.result).toBe('cancelled');
    expect(h.diner.activity).not.toMatch(/dinner/i);
  });
});
