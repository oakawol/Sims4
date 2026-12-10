import { describe, expect, it } from 'vitest';
import { pinWorkplaceOnDuty } from './helpers/roster';
import { Simulation } from '../shared/sim';
import { ensureCompanyVehicle } from '../shared/vehicle-economy';

describe('restaurant delivery handoff beside the customer', () => {
  it('hands over from a mounted rider beside the player instead of expiring and refunding', () => {
    const sim = new Simulation();
    pinWorkplaceOnDuty(sim.state, 'cafe');
    sim.addPlayer('p', 'Delivery customer', 'male');
    sim.state.minutes = 500;
    sim.state.eventsEnabled = false;
    Object.assign(sim.state.players.p, { zone: 'town', x: 72, y: 53.4 });
    for (const npc of Object.values(sim.state.npcs)) {
      npc.lastMeal = 999;
      npc.following = 'hold-unrelated-routines';
      for (const key of Object.keys(npc.needs) as (keyof typeof npc.needs)[]) npc.needs[key] = 100;
    }
    const rider = sim.state.npcs.food_courier;
    delete rider.following;
    Object.assign(sim.state.npcs.sunita, { zone: 'cafe', x: 5, y: 5 });
    expect(sim.command('p', { type: 'foodOrder', item: 'water', quantity: 1 })).toContain('Order placed');

    // The rider reached the player and stopped beside them, still mounted,
    // just as the long order expiry passed.
    const order = sim.state.foodOrders![0];
    const vehicle = ensureCompanyVehicle(sim.state, rider)!;
    Object.assign(rider, { zone: 'town', x: 75, y: 53.4, vehicle: vehicle.id });
    Object.assign(vehicle, { zone: 'town', x: 75, y: 53.4, driver: rider.id });
    order.status = 'delivering';
    order.courierId = rider.id;
    order.expiresAt = sim.state.minutes - 1;
    const cash = sim.state.players.p.cash;

    sim.tick(.1);

    expect(order.status).toBe('delivered');
    expect(sim.state.players.p.inventory.water).toBeGreaterThan(0);
    expect(sim.state.players.p.cash).toBe(cash);
    expect(rider.vehicle).toBeUndefined();
    expect(vehicle.driver).toBeUndefined();
  });
});
