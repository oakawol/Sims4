import { describe, expect, it } from 'vitest';
import { restaurantSeatPoint } from '../shared/restaurant';
import { Simulation } from '../shared/sim';
import type { Actor, Vehicle } from '../shared/types';
import { assignedCompanyVehicle } from '../shared/vehicle-economy';
import { building } from '../shared/world';
import { pinOnDuty } from './helpers/roster';

function town(at = 660) {
  const sim = new Simulation();
  sim.addPlayer('observer', 'Needs observer', 'female');
  sim.state.eventsEnabled = false; sim.state.minutes = at;
  for (const actor of Object.values(sim.state.npcs)) {
    actor.lastMeal = 999; actor.diningUntil = 1e9;
    for (const key of Object.keys(actor.needs) as (keyof typeof actor.needs)[]) actor.needs[key] = 100;
  }
  return sim;
}

function advanceUntil(sim: Simulation, done: () => boolean, minutes: number) {
  for (let step = 0; step < minutes * 10 && !done(); step++) sim.tick(.1);
  expect(done(), 'The urgent need must finish rather than remain in a competing routine').toBe(true);
}

function mountPatrol(sim: Simulation, officer: Actor) {
  const vehicle: Vehicle = {
    id: 'urgent-needs-patrol-scooter', kind: 'scooter', name: 'Officer scooter',
    x: 70, y: 27, zone: 'town', facing: 'right', color: 0x8866aa,
    fuel: 100, health: 100, ownerId: officer.id, driver: officer.id,
  };
  sim.state.vehicles.push(vehicle);
  Object.assign(officer, { zone: 'town', x: vehicle.x, y: vehicle.y, vehicle: vehicle.id });
  delete officer.diningUntil;
  sim.tick(2.2);
  expect(officer.activity).toContain('Patrolling');
  expect(officer.vehicle).toBe(vehicle.id);
  return vehicle;
}

describe('NPC urgent needs override ordinary routines', () => {
  it('lets every town NPC drink before ordinary routines while player drinking remains explicit', () => {
    const sim = town(), residents = Object.values(sim.state.npcs), player = sim.state.players.observer;
    player.needs.water = 20; player.inventory = { water: 1 };
    residents.forEach((actor, index) => {
      delete actor.diningUntil;
      actor.needs.water = 20; actor.inventory = { water: 1 };
      if (index % 3 === 0) actor.following = player.id;
    });
    expect(residents.length).toBeGreaterThan(50);
    advanceUntil(sim, () => residents.every(actor => actor.inventory.water === 0), 5);
    for (const actor of residents) {
      expect(actor.inventory.water, actor.id).toBe(0);
      expect(actor.needs.water, actor.id).toBeGreaterThan(60);
    }
    expect(player.inventory.water).toBe(1);
    expect(player.needs.water).toBeLessThan(20);
    expect(player.needs.water).toBeGreaterThan(19);
    expect(sim.state.incidents).toHaveLength(0);
  });

  it('stops a mounted officer patrol to drink, then resumes the patrol with the same vehicle', () => {
    const sim = town(), officer = sim.state.npcs.alok, vehicle = mountPatrol(sim, officer);
    officer.needs.water = 20; officer.inventory = { water: 1 };
    sim.tick(2.2);
    expect(officer.activity).not.toContain('Patrolling');
    advanceUntil(sim, () => officer.inventory.water === 0, 20);
    expect(officer.needs.water).toBeGreaterThan(60);
    expect(sim.state.vehicles.find(entry => entry.id === vehicle.id)?.ownerId).toBe(officer.id);
    expect(sim.state.vehicles.filter(entry => entry.id === vehicle.id)).toHaveLength(1);
    advanceUntil(sim, () => officer.activity.includes('Patrolling'), 30);
    expect(officer.needs.water).toBeGreaterThan(30);
    if (officer.vehicle) expect(officer.vehicle).toBe(vehicle.id);
  });

  it('finishes a sink break before a patrol beat can reclaim its route, including after reload', () => {
    let sim = town(710);
    const officerId = 'alok'; let officer = sim.state.npcs[officerId];
    delete officer.diningUntil;
    Object.assign(officer, { zone: 'town', x: 70, y: 27, inventory: {} });
    sim.tick(2.2); expect(officer.activity).toContain('Patrolling');
    officer.needs.water = 20;
    advanceUntil(sim, () => officer.activity.includes('Drinking water'), 5);
    const sinkZone = officer.targetZone;
    expect(sinkZone).toBeDefined();
    sim = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    officer = sim.state.npcs[officerId];
    for (let step = 0; step < 800 && officer.needs.water < 60; step++) {
      sim.tick(.1);
      if (officer.needs.water < 60) {
        expect(officer.activity).not.toContain('Patrolling');
        if (officer.targetZone) expect(officer.targetZone).toBe(sinkZone);
      }
    }
    expect(officer.needs.water).toBeGreaterThan(60);
    advanceUntil(sim, () => officer.activity.includes('Patrolling'), 40);
  });

  it('keeps a mounted sink journey ahead of patrol until hydrated after a reload', () => {
    let sim = town(660), officer = sim.state.npcs.alok;
    const vehicleId = mountPatrol(sim, officer).id;
    officer.needs.water = 20; officer.inventory = {};
    expect(officer.vehicle).toBe(vehicleId);
    advanceUntil(sim, () => officer.activity.includes('Drinking water'), 5);
    expect(officer.urgentNeed?.kind).toBe('water');
    const sinkZone = officer.targetZone;
    sim = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    officer = sim.state.npcs.alok;
    for (let step = 0; step < 1000 && officer.needs.water < 60; step++) {
      sim.tick(.1);
      if (officer.needs.water < 60) {
        expect(officer.activity).not.toContain('Patrolling');
        if (officer.targetZone) expect(officer.targetZone).toBe(sinkZone);
      }
    }
    expect(officer.needs.water).toBeGreaterThanOrEqual(60);
    const vehicle = sim.state.vehicles.find(entry => entry.id === vehicleId)!;
    expect(vehicle.ownerId).toBe(officer.id);
    expect(sim.state.vehicles.filter(entry => entry.id === vehicleId)).toHaveLength(1);
    advanceUntil(sim, () => officer.activity.includes('Patrolling'), 40);
  });

  it.each([
    { id: 'alok', routine: 'Patrolling' },
    { id: 'rahul', routine: 'Coding at home laptop' },
  ])('finishes an exhaustion break before $id resumes work, preserving rest through reload', ({ id, routine }) => {
    let sim = town(540), actor = sim.state.npcs[id];
    delete actor.diningUntil;
    Object.assign(actor, { zone: 'town', x: 70, y: 27 });
    sim.tick(2.2); expect(actor.activity).toContain(routine);
    actor.needs.energy = 14;
    advanceUntil(sim, () => actor.activity === 'Sleeping', 80);
    expect(actor.zone).toBe(actor.home);
    expect(actor.needs.energy).toBeLessThan(15);
    advanceUntil(sim, () => actor.needs.energy >= 25, 80);
    expect(actor.activity).toBe('Sleeping');
    sim = new Simulation(JSON.parse(JSON.stringify(sim.state)));
    actor = sim.state.npcs[id];
    expect(actor.urgentNeed?.kind).toBe('rest');
    for (let step = 0; step < 2500 && actor.needs.energy < 60; step++) {
      sim.tick(.1);
      expect(actor.zone).toBe(actor.home);
      if (actor.needs.energy < 60) expect(actor.activity).toBe('Sleeping');
    }
    expect(actor.needs.energy).toBeGreaterThanOrEqual(60);
    advanceUntil(sim, () => actor.activity.includes(routine), 40);
    expect(actor.urgentNeed).toBeUndefined();
  });

  it.each([
    { id: 'alok', routine: 'Patrolling' },
    { id: 'rahul', routine: 'Coding at home laptop' },
  ])('lets critically hungry $id finish a real meal before working again', ({ id, routine }) => {
    const sim = town(540), actor = sim.state.npcs[id];
    delete actor.diningUntil;
    Object.assign(actor, { zone: 'town', x: 70, y: 27, inventory: { groceries: 1 } });
    sim.tick(2.2); expect(actor.activity).toContain(routine);
    actor.needs.hunger = 10;
    advanceUntil(sim, () => actor.activity.includes('Cooking a meal'), 5);
    for (let step = 0; step < 1000 && actor.needs.hunger < 45; step++) {
      sim.tick(.1);
      if (actor.needs.hunger < 45) expect(actor.activity).not.toContain(routine);
    }
    expect(actor.needs.hunger).toBeGreaterThanOrEqual(45);
    expect(actor.inventory.groceries).toBe(0);
    expect(actor.zone).toBe(actor.home);
    advanceUntil(sim, () => actor.activity.includes(routine), 40);
  });

  it.each([
    { id: 'alok', routine: 'Patrolling' },
    { id: 'rahul', routine: 'Coding at home laptop' },
  ])('lets $id reach the shower before hygiene recovers and work resumes', ({ id, routine }) => {
    const sim = town(540), actor = sim.state.npcs[id];
    delete actor.diningUntil;
    Object.assign(actor, { zone: 'town', x: 70, y: 27 });
    sim.tick(2.2); expect(actor.activity).toContain(routine);
    actor.needs.hygiene = 14;
    advanceUntil(sim, () => actor.activity.includes('Showering'), 5);
    for (let step = 0; step < 1000 && actor.needs.hygiene < 65; step++) {
      sim.tick(.1);
      if (actor.zone !== actor.home) expect(actor.needs.hygiene).toBeLessThan(20);
      if (actor.needs.hygiene < 65) expect(actor.activity).not.toContain(routine);
    }
    expect(actor.needs.hygiene).toBeGreaterThanOrEqual(65);
    expect(actor.zone).toBe(actor.home);
    advanceUntil(sim, () => actor.activity.includes(routine), 40);
  });

  it('lets an off-shift worker finish drinking before following a friend again', () => {
    const sim = town(1080), worker = sim.state.npcs.rahul, player = sim.state.players.observer;
    Object.assign(player, { zone: 'town', x: 40, y: 27 });
    Object.assign(worker, { zone: 'town', x: 70, y: 27, inventory: {}, following: player.id });
    delete worker.diningUntil; worker.needs.water = 20;
    advanceUntil(sim, () => worker.activity.includes('Drinking water'), 5);
    for (let step = 0; step < 800 && worker.needs.water < 60; step++) {
      sim.tick(.1);
      if (worker.needs.water < 60) expect(worker.activity).not.toContain('Following');
    }
    expect(worker.needs.water).toBeGreaterThan(60);
    advanceUntil(sim, () => worker.activity.includes('Following'), 15);
    expect(worker.following).toBe(player.id);
  });

  it('lets an assigned waiter drink before taking and serving the existing table order', () => {
    const sim = town(500), player = sim.state.players.observer;
    const seat = sim.state.furniture.cafe.find(prop => prop.id === 'cafe:seat0-south')!;
    Object.assign(player, { zone: 'cafe', ...restaurantSeatPoint(seat) });
    expect(sim.command(player.id, { type: 'restaurantSeat', seatId: seat.id })).toContain('Seated');
    expect(sim.command(player.id, { type: 'restaurantOrder', item: 'poha' })).toContain('ordered');
    const waiter = sim.state.npcs.restaurant_server_day2, order = sim.state.dineInOrders![0];
    delete waiter.diningUntil;pinOnDuty(waiter,[360,960]);pinOnDuty(sim.state.npcs.priya,[360,960]);
    Object.assign(waiter, { zone: 'cafe', x: 16, y: 24, inventory: { water: 1 } });
    order.waiterId = waiter.id;
    Object.assign(sim.state.npcs.priya, { zone: 'cafe', x: 7, y: 4.5 });
    waiter.needs.water = 20;
    advanceUntil(sim, () => waiter.inventory.water === 0, 6);
    expect(waiter.needs.water).toBeGreaterThan(60);
    expect(order.status).toBe('seated');
    advanceUntil(sim, () => order.status === 'served', 75);
    expect(sim.state.dineInOrders!.filter(entry => entry.customerId === player.id)).toHaveLength(1);
    expect(sim.state.ledger.filter(entry => entry.actor === player.id && entry.reason === 'Meal at Aangan Family Restaurant')).toHaveLength(1);
  });

  it('lets a hungry seated diner finish the reserved meal instead of leaving to cook another one', () => {
    const sim = town(540), diner = sim.state.npcs.rahul;
    const seat = sim.state.furniture.cafe.find(prop => prop.id === 'cafe:seat0-south')!;
    const groceries = 2;
    Object.assign(diner, { zone: 'cafe', ...restaurantSeatPoint(seat), inventory: { groceries }, lastMeal: -1 });
    delete diner.diningUntil; diner.needs.hunger = 10;
    sim.state.dineInOrders!.push({
      id: 'reserved-urgent-meal', customerId: diner.id, seatId: seat.id, tableId: 'cafe:table0',
      item: 'thali', price: 90, mealSlot: 0, status: 'seated',
      createdAt: sim.state.minutes, updatedAt: sim.state.minutes,
    });
    const order = sim.state.dineInOrders![0];
    pinOnDuty(sim.state.npcs.restaurant_server_day2,[360,960]);pinOnDuty(sim.state.npcs.priya,[360,960]);Object.assign(sim.state.npcs.restaurant_server_day2, { zone: 'cafe', x: 16, y: 24 });
    Object.assign(sim.state.npcs.priya, { zone: 'cafe', x: 7, y: 4.5 });
    for (let step = 0; step < 1000 && order.eatenAt === undefined; step++) {
      sim.tick(.1);
      expect(diner.zone).toBe('cafe');
      expect(diner.activity).not.toContain('Cooking a meal');
    }
    expect(order.eatenAt).toBeDefined(); expect(diner.needs.hunger).toBeGreaterThan(45);
    expect(diner.inventory.groceries).toBe(groceries);
    expect(sim.state.dineInOrders!.filter(entry => entry.customerId === diner.id)).toHaveLength(1);
    expect(sim.state.ledger.filter(entry => entry.actor === diner.id && entry.reason === 'Meal at Aangan Family Restaurant')).toHaveLength(1);
  });

  it('hydrates a working delivery rider without replacing the order, payment or assigned scooter', () => {
    const sim = town(500), player = sim.state.players.observer;
    const rider = sim.state.npcs.food_courier, scooter = assignedCompanyVehicle(sim.state, rider)!;
    delete rider.diningUntil;pinOnDuty(rider,[360,960]);pinOnDuty(sim.state.npcs.sunita,[360,960]);
    Object.assign(rider, { zone: 'cafe', x: 6, y: 7.8, inventory: { water: 1 } });
    Object.assign(sim.state.npcs.sunita, { zone: 'cafe', x: 5, y: 5 });
    expect(sim.command(player.id, { type: 'foodOrder', item: 'dosa', quantity: 1 })).toContain('Order placed');
    advanceUntil(sim, () => sim.state.foodOrders![0].status === 'delivering', 15);
    const order = sim.state.foodOrders![0], orderId = order.id;
    expect(order.courierId).toBe(rider.id);
    rider.needs.water = 20;
    advanceUntil(sim, () => rider.inventory.water === 0, 6);
    expect(rider.needs.water).toBeGreaterThan(60);
    expect(order.status).toBe('delivering');
    advanceUntil(sim, () => order.status === 'delivered', 180);
    expect(sim.state.foodOrders).toHaveLength(1); expect(order.id).toBe(orderId);
    expect(order.courierId).toBe(rider.id);
    expect(assignedCompanyVehicle(sim.state, rider)?.id).toBe(scooter.id);
    expect(sim.state.ledger.filter(entry => entry.actor === player.id && entry.reason.startsWith('Restaurant delivery order:'))).toHaveLength(1);
    expect(player.inventory.dosa).toBe(1);
    expect(Math.hypot(scooter.x - building(player.home)!.door.x, scooter.y - building(player.home)!.door.y)).toBeLessThan(28);
  });
});
