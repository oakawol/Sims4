import { describe, expect, it } from 'vitest';
import { pinWorkplaceOnDuty } from './helpers/roster';
import { PolicePatrols } from '../shared/police';
import { FOOD_MENU, RestaurantService, restaurantSeatPoint } from '../shared/restaurant';
import type { Point, WorldState } from '../shared/types';
import { createState } from '../shared/world';

function restaurant(saved?: WorldState) {
  const state = saved || createState(); pinWorkplaceOnDuty(state, 'cafe');
  if (!saved) {
    state.minutes = 500;
    for (const actor of Object.values(state.npcs)) {
      Object.assign(actor, { zone: 'cafe', x: 6, y: 8 });
      for (const key of Object.keys(actor.needs) as (keyof typeof actor.needs)[]) actor.needs[key] = 100;
    }
  }
  const goals = new Map<string, { zone: string; point: Point; activity: string }>(), stopped: string[] = [];
  const service = new RestaurantService(state, {
    goal: (actor, zone, point, activity) => { goals.set(actor.id, { zone, point, activity }); actor.activity = activity; },
    stop: id => { stopped.push(id); goals.delete(id); },
    activeShift: actor => actor.workplace === 'cafe',
    transaction: (actor, amount, reason) => { actor.cash += amount; state.ledger.push({ at: state.minutes, actor: actor.id, amount, reason }); },
    eat: (_actor, _item) => 'Meal eaten', say: () => {}, props: zone => state.furniture[zone],
  });
  const tick = (minutes = 1) => { state.minutes += minutes; service.tick(minutes); };
  return { state, goals, stopped, service, tick };
}

function seatedOrder(state: WorldState, status: 'seated' | 'preparing' | 'serving') {
  const seat = state.furniture.cafe.find(prop => prop.id === 'cafe:seat0-south')!;
  const diner = state.npcs.rahul;
  Object.assign(diner, { zone: 'cafe', ...restaurantSeatPoint(seat) });
  const order = {
    id: 'need-break-table', customerId: diner.id, seatId: seat.id, tableId: 'cafe:table0', item: 'poha', price: 25,
    mealSlot: 0, status, createdAt: state.minutes, updatedAt: state.minutes,
    ...(status === 'preparing' ? { chefId: 'priya', stockReserved: true, prepareUntil: state.minutes + 4 } : { waiterId: 'sunita' }),
  };
  state.dineInOrders = [order];
  return state.dineInOrders[0];
}

describe('personal need breaks pause routine service', () => {
  it('keeps a waiter order and paid stock intact without replacing the water route', () => {
    const h = restaurant(), order = seatedOrder(h.state, 'serving'), waiter = h.state.npcs.sunita;
    waiter.urgentNeed = { kind: 'water', startedAt: h.state.minutes }; waiter.needs.water = 12;
    waiter.activity = 'Drinking water';
    const need = { zone: 'cafe', point: { x: 27, y: 12 }, activity: 'Drinking water' };
    h.goals.set(waiter.id, need);
    const cash = h.state.npcs.rahul.cash, stock = h.state.stock.cafe.poha;
    h.tick(); h.tick(10);
    expect(h.goals.get(waiter.id)).toBe(need); expect(h.stopped).not.toContain(waiter.id);
    expect(order.status).toBe('serving'); expect(order.waiterId).toBe(waiter.id);
    expect(h.state.npcs.rahul.cash).toBe(cash); expect(h.state.stock.cafe.poha).toBe(stock);
    expect(h.state.ledger).toHaveLength(0);
    delete waiter.urgentNeed; waiter.needs.water = 100; h.tick();
    expect(h.goals.get(waiter.id)?.activity).toContain('Serving');
    expect(order.id).toBe('need-break-table'); expect(order.waiterId).toBe(waiter.id);
  });

  it('preserves a cooking order through a long saved rest without cooking while the chef is away', () => {
    let h = restaurant(); const order = seatedOrder(h.state, 'preparing'), chef = h.state.npcs.priya;
    chef.urgentNeed = { kind: 'rest', startedAt: h.state.minutes }; chef.needs.energy = 10;
    chef.activity = 'Sleeping'; h.tick(); h.tick(190);
    expect(order.status).toBe('preparing'); expect(order.chefId).toBe(chef.id);
    expect(order.needPausedAt).toBe(501);
    h = restaurant(JSON.parse(JSON.stringify(h.state)));
    const restored = h.state.dineInOrders![0], rested = h.state.npcs.priya;
    delete rested.urgentNeed; rested.needs.energy = 100; Object.assign(rested, { x: 7, y: 4.5 }); h.tick();
    expect(restored.status).toBe('preparing'); expect(restored.needPausedAt).toBeUndefined();
    expect(restored.needPauseMinutes).toBe(191); expect(restored.prepareUntil).toBe(695);
    expect(restored.id).toBe(order.id); expect(restored.stockReserved).toBe(true); expect(h.state.ledger).toHaveLength(0);
    h.tick(3); expect(['ready','serving']).toContain(restored.status); expect(restored.chefId).toBeUndefined();
  });

  it('holds the same paid delivery and expiry while the assigned courier hydrates', () => {
    const h = restaurant(), courier = h.state.npcs.food_courier, customer = h.state.npcs.rahul;
    courier.urgentNeed = { kind: 'water', startedAt: h.state.minutes }; courier.needs.water = 10;
    courier.activity = 'Drinking water'; Object.assign(customer, { zone: 'town', x: 70, y: 53 });
    h.state.foodOrders = [{
      id: 'need-break-delivery', customerId: customer.id, playerId: customer.id, courierId: courier.id,
      item: 'poha', quantity: 1, total: FOOD_MENU.find(dish => dish.id === 'poha')!.price + 10,
      status: 'delivering', createdAt: 490, updatedAt: 495, expiresAt: 510,
    }];
    const order = h.state.foodOrders[0], need = { zone: 'cafe', point: { x: 27, y: 12 }, activity: 'Drinking water' };
    h.goals.set(courier.id, need); const stock = h.state.stock.cafe.poha, cash = customer.cash;
    h.tick(100);
    expect(order.status).toBe('delivering'); expect(order.courierId).toBe(courier.id); expect(order.expiresAt).toBe(610);
    expect(h.goals.get(courier.id)).toBe(need); expect(h.stopped).not.toContain(courier.id);
    expect(customer.cash).toBe(cash); expect(h.state.stock.cafe.poha).toBe(stock); expect(h.state.ledger).toHaveLength(0);
    delete courier.urgentNeed; courier.needs.water = 100; h.tick();
    expect(h.goals.get(courier.id)?.activity).toBe('Delivering a restaurant meal');
    expect(order.id).toBe('need-break-delivery'); expect(order.courierId).toBe(courier.id);
  });

  it('does not overwrite a checking officer’s need action and resumes the patrol after recovery', () => {
    const state = createState(), officer = state.npcs.alok, goals: string[] = [], stopped: string[] = [];
    const patrol = new PolicePatrols(state, {
      onDuty: actor => actor.id === officer.id, goal: (_actor, _zone, _point, activity) => goals.push(activity), stop: id => stopped.push(id),
    });
    officer.urgentNeed = { kind: 'water', startedAt: state.minutes }; officer.needs.water = 10; officer.activity = 'Drinking water';
    expect(patrol.patrol(officer)).toBe(false); expect(goals).toHaveLength(0); expect(stopped).toHaveLength(0); expect(officer.activity).toBe('Drinking water');
    delete officer.urgentNeed; officer.needs.water = 100;
    expect(patrol.patrol(officer)).toBe(true); expect(goals[0]).toContain('Patrolling');
  });
});
