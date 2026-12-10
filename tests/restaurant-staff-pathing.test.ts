import { describe, expect, it } from 'vitest';
import { pinOnDuty, pinWorkplaceOnDuty } from './helpers/roster';
import { restaurantSeatPoint } from '../shared/restaurant';
import { Simulation } from '../shared/sim';

describe('restaurant staff movement', () => {
  it.each([
    { stage: 'seated' as const, seatId: 'cafe:seat0-south', origin: { x: 16, y: 24 } },
    { stage: 'serving' as const, seatId: 'cafe:seat4-west', origin: { x: 6, y: 7.8 } },
  ].flatMap(test => [false, true].map(reload => ({ ...test, reload }))))('keeps one approach while $stage at $seatId (reload=$reload)', ({ stage, seatId, origin, reload }) => {
    let sim = new Simulation(); pinWorkplaceOnDuty(sim.state, 'cafe');
    sim.addPlayer('diner', 'Table guest', 'female');
    sim.state.eventsEnabled = false;
    sim.state.minutes = 500;
    for (const actor of Object.values(sim.state.npcs)) {
      actor.lastMeal = 999;
      actor.diningUntil = 1e9;
      for (const key of Object.keys(actor.needs) as (keyof typeof actor.needs)[]) actor.needs[key] = 100;
    }
    const player = sim.state.players.diner;
    const seat = sim.state.furniture.cafe.find(prop => prop.id === seatId)!;
    Object.assign(player, { zone: 'cafe', ...restaurantSeatPoint(seat) });
    expect(sim.command(player.id, { type: 'restaurantSeat', seatId: seat.id })).toContain('Seated');
    expect(sim.command(player.id, { type: 'restaurantOrder', item: 'poha' })).toContain('ordered');
    let order = sim.state.dineInOrders!.find(entry => entry.customerId === player.id)!;
    let waiter = sim.state.npcs.restaurant_server_day2;
    delete waiter.diningUntil;pinOnDuty(waiter,[360,960]); // roster crew shift is evenings; this fixture is at 500
    Object.assign(waiter, { zone: 'cafe', ...origin });
    Object.assign(order, { status: stage, waiterId: waiter.id });

    const targets = new Set<string>();
    for (let step = 0; step < 300 && order.status === stage; step++) {
      sim.tick(.1);
      if (order.status === stage && waiter.target) targets.add(JSON.stringify(waiter.target));
      if (reload && step === 15) {
        const approach = structuredClone(order.servicePoint);
        expect(approach).toBeDefined();
        sim = new Simulation(JSON.parse(JSON.stringify(sim.state)));
        order = sim.state.dineInOrders!.find(entry => entry.customerId === player.id)!;
        waiter = sim.state.npcs.restaurant_server_day2;
        expect(order.servicePoint).toEqual(approach);
      }
    }

    expect(targets.size, 'The waiter must finish approaching the selected side of the chair').toBe(1);
    expect(order.status).not.toBe(stage);
    if (stage === 'seated') {
      expect(order.takenBy).toBe(waiter.id);
      expect(order.orderedAt).toBeDefined();
    } else expect(order.servedAt).toBeDefined();
  });
});
