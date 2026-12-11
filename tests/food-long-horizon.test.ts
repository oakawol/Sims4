import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { onShift } from '../shared/work';
import { assignedCompanyVehicle } from '../shared/vehicle-economy';

// Long-horizon food regressions (100-day probe): the town starved
// because (1) the rotating crew roster left one chef + one waiter on
// duty at breakfast, so table orders expired unserved, (2) a cancelled
// meal consumed the resident's meal slot with no fallback, and
// (3) riders never refuelled the company scooter, so the fleet ran
// dry, and ambulances likewise. These tests pin the fixes plus multi-day hunger/health and
// restaurant throughput at fastForward's coarse step resolution.
describe('restaurant long-horizon food stability', () => {
  it('keeps a real chef and waiter team on duty at every meal window', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'Aviral', 'male');
    const staff = Object.values(sim.state.npcs)
      .filter(n => n.workplace === 'cafe' && n.job !== 'Food delivery rider');
    expect(staff.length).toBeGreaterThanOrEqual(10);
    for (let day = 0; day < 7; day++) {
      for (const hour of [10, 13, 19]) {
        const at = day * 1440 + hour * 60;
        const on = staff.filter(n => onShift(n, at));
        const chefs = on.filter(n => n.job === 'Restaurant chef');
        const waiters = on.filter(n => n.job === 'Restaurant server' || n.job === 'Barista');
        expect(on.length, `day ${day} ${hour}:00 staff`).toBeGreaterThanOrEqual(3);
        expect(chefs.length, `day ${day} ${hour}:00 chefs`).toBeGreaterThanOrEqual(1);
        expect(waiters.length, `day ${day} ${hour}:00 waiters`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('gives a hungry resident a fallback meal when their delivery is cancelled', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'Aviral', 'male');
    sim.state.eventsEnabled = false;
    sim.state.minutes = 600;
    const customer = sim.state.npcs.rahul;
    Object.assign(customer, { zone: customer.home, x: 12, y: 14, cash: 1000, inventory: {} });
    customer.needs.hunger = 30;
    customer.needs.health = 100;
    const restaurant = (sim as any).restaurant;
    expect(restaurant.order(customer, 'poha', 1, 0)).toContain('Order placed');
    // Invalidate the fixed address: the paid order cancels and refunds.
    customer.zone = 'town';
    sim.tick(0.25);
    const order = sim.state.foodOrders![0];
    expect(order.status).toBe('cancelled');
    // The cancelled slot is consumed, but the resident gets a paid
    // packed meal instead of a free home meal or skipping hungry.
    expect(customer.lastMeal).toBe(0);
    expect(customer.activity).toMatch(/packed meal/i);
    expect(customer.cash).toBe(975); // refund 1000, packed meal ₹25 paid
  });

  it('refuels a low company delivery scooter at the petrol pump', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'Aviral', 'male');
    sim.state.eventsEnabled = false;
    const rider = sim.state.npcs.food_courier;
    const scooter = assignedCompanyVehicle(sim.state, rider)!;
    expect(scooter).toBeTruthy();
    scooter.fuel = 15;
    const cash = rider.cash + rider.bank;
    sim.fastForward(1440);
    // The rider takes the company scooter to the pump during the day
    // instead of the fleet silently running dry over the weeks.
    expect(scooter.fuel).toBeGreaterThan(32);
    expect(sim.state.ledger.some(row => row.actor === rider.id && row.reason === 'Petrol refuel')).toBe(true);
    expect(cash).toBeGreaterThan(0);
  });

  it('keeps the town fed and the restaurant serving over seven days', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'Aviral', 'male');
    sim.state.eventsEnabled = false;
    const seenFood = new Map<string, string>();
    const seenDine = new Map<string, string>();
    let delivered = 0, foodCancelled = 0, dineCompleted = 0, dineCancelled = 0;
    const scan = () => {
      for (const o of sim.state.foodOrders || []) {
        if (seenFood.get(o.id) !== o.status) {
          seenFood.set(o.id, o.status);
          if (o.status === 'delivered') delivered++;
          if (o.status === 'cancelled') foodCancelled++;
        }
      }
      for (const o of sim.state.dineInOrders || []) {
        const st = o.result || o.status;
        if (seenDine.get(o.id) !== st) {
          seenDine.set(o.id, st);
          if (st === 'completed') dineCompleted++;
          if (st === 'cancelled') dineCancelled++;
        }
      }
    };
    for (let day = 0; day < 7; day++) {
      for (let hour = 0; hour < 24; hour++) { sim.fastForward(60); scan(); }
      const npcs = Object.values(sim.state.npcs);
      const hungerAvg = npcs.reduce((sum, n) => sum + n.needs.hunger, 0) / npcs.length;
      const healthAvg = npcs.reduce((sum, n) => sum + n.needs.health, 0) / npcs.length;
      const starving = npcs.filter(n => n.needs.hunger < 15).length;
      expect(hungerAvg, `day ${day + 1} hunger`).toBeGreaterThan(50);
      expect(healthAvg, `day ${day + 1} health`).toBeGreaterThan(80);
      expect(starving, `day ${day + 1} starving`).toBeLessThanOrEqual(Math.ceil(npcs.length * 0.08));
    }
    // Restaurant + delivery keep serving every day instead of dying:
    // at fastForward's coarse 10-minute step table service completes
    // roughly as many meals as it cancels (the pre-fix town completed
    // ~11/day and falling), and deliveries land daily.
    expect(dineCompleted).toBeGreaterThan(dineCancelled * 0.9);
    expect(dineCompleted / 7).toBeGreaterThan(60);
    expect(delivered / 7).toBeGreaterThan(4);
    expect(foodCancelled).toBeLessThan(delivered * 4);
  }, 900000);
});

it('refuels a dry ambulance instead of leaving injured riders awaiting one forever', { timeout: 300000 }, () => {
  const sim = new Simulation();
  sim.addPlayer('p1', 'Aviral', 'male');
  sim.state.eventsEnabled = false;
  const ambulances = sim.state.vehicles.filter(v => v.kind === 'ambulance');
  expect(ambulances.length).toBeGreaterThan(0);
  for (const v of ambulances) v.fuel = 0;
  sim.fastForward(1440, 10);
  expect(Math.max(...ambulances.map(v => v.fuel))).toBeGreaterThan(0);
});
