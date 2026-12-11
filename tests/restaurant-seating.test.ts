import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { createState } from '../shared/world';
import { restaurantSeatPoint } from '../shared/restaurant';
import { pinOnDuty } from './helpers/roster';
import { isSeatedActor } from '../client/seat-render';

function town() {
  const sim = new Simulation(createState());
  sim.addPlayer('p', 'Aviral', 'male');
  sim.state.eventsEnabled = false;
  sim.state.minutes = 750; // lunch
  sim.state.speed = 5;
  return sim;
}

describe('restaurant diners sit and eat instead of wandering', () => {
  it('renders kitchen-waiting and eating diners as seated', () => {
    const sim = town(), diner = sim.state.npcs.rahul;
    diner.activity = 'Sitting at table · Waiting for the kitchen';
    expect(isSeatedActor(diner, false)).toBe(true);
    diner.activity = 'Eating lunch at table with neighbours';
    expect(isSeatedActor(diner, false)).toBe(true);
    diner.activity = 'Running · Taking a table food order';
    expect(isSeatedActor(diner, true)).toBe(false);
  });

  it('pins a seated diner to their chair and reseats them if nudged into the aisle', () => {
    const sim = town(), diner = sim.state.npcs.rahul;
    const seat = sim.state.furniture.cafe.find(p => p.kind === 'chair')!;
    const table = sim.state.furniture.cafe
      .filter(p => p.kind === 'table')
      .sort((a, b) => Math.hypot(restaurantSeatPoint(a).x - restaurantSeatPoint(seat).x, restaurantSeatPoint(a).y - restaurantSeatPoint(seat).y)
        - Math.hypot(restaurantSeatPoint(b).x - restaurantSeatPoint(seat).x, restaurantSeatPoint(b).y - restaurantSeatPoint(seat).y))[0];
    Object.assign(diner, { zone: 'cafe', ...restaurantSeatPoint(seat) });
    diner.needs.hunger = 60;
    sim.state.dineInOrders = [{
      id: 'seat-test', customerId: diner.id, seatId: seat.id, tableId: table.id, item: 'poha',
      waterQuantity: 1, price: 37, mealSlot: 1, status: 'seated',
      createdAt: sim.state.minutes, updatedAt: sim.state.minutes,
    }];
    sim.tick(0.2);
    expect(diner.seatedAt).toMatchObject({ zone: 'cafe', propId: seat.id });
    expect(diner.x).toBeCloseTo(restaurantSeatPoint(seat).x, 5);
    expect(diner.y).toBeCloseTo(restaurantSeatPoint(seat).y, 5);
    // Separation/waiter squeeze pushes them 2 tiles into the aisle:
    // they are reseated, the meal is not cancelled into a walk home.
    diner.x += 2;
    sim.tick(0.2);
    expect(sim.state.dineInOrders[0].status).not.toBe('cancelled');
    expect(diner.x).toBeCloseTo(restaurantSeatPoint(seat).x, 5);
    expect(diner.seatedAt?.propId).toBe(seat.id);
  });

  it('a visitor inside the restaurant takes a table or leaves, never wanders', () => {
    const sim = town(), visitor = sim.state.npcs.rahul;
    Object.assign(visitor, { zone: 'cafe', x: 16, y: 20 });
    visitor.needs.hunger = 45;
    delete visitor.mealSlot; visitor.lastMeal = -1;
    for (let i = 0; i < 12; i++) sim.tick(0.2);
    const order = sim.state.dineInOrders!.find(o => o.customerId === visitor.id
      && !['completed', 'cancelled', 'rejected'].includes(o.status));
    expect(order || /Leaving the restaurant|Returning after/.test(visitor.activity)).toBeTruthy();
  });

  it('idle waiters wait at a service station instead of wandering the dining room', () => {
    const sim = town();
    const waiter = Object.values(sim.state.npcs).find(a => a.job === 'Restaurant server')!;
    Object.assign(waiter, { zone: 'cafe', x: 16, y: 20 });
    pinOnDuty(waiter, [360, 1440]);
    for (const key of Object.keys(waiter.needs) as (keyof typeof waiter.needs)[]) waiter.needs[key] = 100;
    sim.tick(0.2);
    expect(waiter.activity).not.toBe('Serving customers');
    expect(waiter.activity).toMatch(/Waiting to serve tables|Taking a table|Serving .* at the table|Collecting/);
  });
});
