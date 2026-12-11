import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { mealWaveOffset } from '../shared/restaurant';
import { criticalActor } from '../shared/town450';

// 450-NPC QA area B: food/dine-in capacity + ambulance/injured recovery.
// Root cause of the QA collapse: the perf-tier light brain used a hash
// phase of floor(minutes/2) % 5, which never changes at fastForward's
// 10-minute step, so 80% of the town (every chef) never thought. These
// tests pin the elapsed-minutes light cycle, critical food/medical
// staff, meal-wave stagger, the injured watchdog, and multi-day scale.
describe('town450 food and ambulance scale', () => {
  it('staggers meal due times over twelve deterministic waves', () => {
    const offsets = Array.from({ length: 450 }, (_, i) => mealWaveOffset(`resident-${i}`, 0));
    expect(Math.min(...offsets)).toBe(0);
    expect(Math.max(...offsets)).toBe(110);
    expect(new Set(offsets).size).toBe(12);
    // No single wave carries the whole town to the kitchen door.
    const biggest = Math.max(...[...new Set(offsets)].map(o => offsets.filter(x => x === o).length));
    expect(biggest).toBeLessThan(450 / 6);
    expect(mealWaveOffset('aarav', 3)).toBe(mealWaveOffset('aarav', 3));
  });

  it('treats food/medical staff and starving residents as critical', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'Probe', 'male');
    for (const id of ['aarav', 'mohan', 'restaurant_server_day', 'sunita', 'neha']) {
      expect(criticalActor(sim.state, sim.state.npcs[id]), id).toBe(true);
    }
    const resident = Object.values(sim.state.npcs).find(n => n.job === 'Software developer')!;
    resident.needs.hunger = 10;
    expect(criticalActor(sim.state, resident)).toBe(true);
  });

  it('chefs and waiters actually reach Aangan on a fresh 450 save', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'Probe', 'male');
    sim.state.eventsEnabled = false;
    expect(Object.keys(sim.state.npcs).length).toBeGreaterThanOrEqual(440);
    sim.fastForward(240); // 08:00 -> 12:00, breakfast into lunch
    const staff = Object.values(sim.state.npcs).filter(n => n.workplace === 'cafe');
    const chefsIn = staff.filter(n => n.job === 'Restaurant chef' && n.zone === 'cafe').length;
    const waitersIn = staff.filter(n => ['Restaurant server', 'Barista'].includes(n.job) && n.zone === 'cafe').length;
    expect(chefsIn).toBeGreaterThanOrEqual(1);
    expect(waitersIn).toBeGreaterThanOrEqual(1);
  }, 600000);

  it('injured watchdog admits a critical patient stuck in the queue', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'Probe', 'male');
    sim.state.eventsEnabled = false;
    const victim = sim.state.npcs.rahul;
    (sim as any).injure(victim, 90, 'test injury');
    expect(victim.needs.health).toBeLessThanOrEqual(25);
    const incident = sim.state.incidents.find(i => i.kind === 'injury' && i.actorId === victim.id)!;
    // Queue stuck for over two hours with no crew assigned.
    incident.at = sim.state.minutes - 200;
    delete incident.responderId;
    sim.tick(0.25);
    expect(incident.status).toBe('treated');
    expect(victim.zone).toBe('hospital');
    expect(victim.hospitalUntil).toBeGreaterThan(sim.state.minutes);
    // Same paid treatment as a physical ambulance run, no thin air.
    expect((victim.debt || 0) + (250 - Math.min(250, victim.cash))).toBeGreaterThanOrEqual(0);
    expect(sim.state.ledger.some(r => r.actor === victim.id && r.reason === 'Emergency ambulance and treatment')
      || (victim.debt || 0) > 0).toBe(true);
  });

  it('stabilises injured patients instead of draining them to zero', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'Probe', 'male');
    sim.state.eventsEnabled = false;
    const victim = sim.state.npcs.rahul;
    Object.assign(victim.needs, { health: 12, hunger: 2, water: 2, energy: 2 });
    sim.fastForward(120);
    // Either admitted by ambulance/watchdog or stabilised while waiting:
    // never a zombie at health 0 with empty needs.
    expect(victim.needs.health).toBeGreaterThanOrEqual(8);
    expect(victim.needs.hunger).toBeGreaterThanOrEqual(20);
  }, 300000);

  it('stress: food and injured counts hold at 450 over three days', () => {
    const sim = new Simulation();
    sim.addPlayer('p1', 'Probe', 'male');
    sim.state.eventsEnabled = false;
    const seenFood = new Map<string, string>();
    const seenDine = new Map<string, string>();
    let created = 0, delivered = 0, foodCancelled = 0;
    let dineCreated = 0, dineDone = 0, dineCancelled = 0;
    const scan = () => {
      for (const o of sim.state.foodOrders || []) {
        if (!seenFood.has(o.id)) created++;
        if (seenFood.get(o.id) !== o.status) {
          seenFood.set(o.id, o.status);
          if (o.status === 'delivered') delivered++;
          if (o.status === 'cancelled') foodCancelled++;
        }
      }
      for (const o of sim.state.dineInOrders || []) {
        const st = o.result || o.status;
        if (!seenDine.has(o.id)) dineCreated++;
        if (seenDine.get(o.id) !== st) {
          seenDine.set(o.id, st);
          if (st === 'completed') dineDone++;
          if (st === 'cancelled' || st === 'rejected') dineCancelled++;
        }
      }
    };
    for (let day = 0; day < 3; day++) {
      const before = { created, delivered, dineDone };
      for (let hour = 0; hour < 24; hour++) { sim.fastForward(60); scan(); }
      const npcs = Object.values(sim.state.npcs);
      const injured = npcs.filter(n => n.needs.health <= 25 && !n.hospitalUntil).length;
      const hungerAvg = npcs.reduce((s, n) => s + n.needs.hunger, 0) / npcs.length;
      // Every day keeps ordering, delivering and serving (QA day 5-7
      // had zero new orders), and the injured queue never explodes.
      expect(created - before.created, `day ${day + 1} orders`).toBeGreaterThan(80);
      expect(delivered - before.delivered, `day ${day + 1} delivered`).toBeGreaterThan(40);
      expect(dineDone - before.dineDone, `day ${day + 1} dine served`).toBeGreaterThan(40);
      expect(injured, `day ${day + 1} injured`).toBeLessThan(40);
      expect(hungerAvg, `day ${day + 1} hunger`).toBeGreaterThan(40);
    }
    expect(delivered).toBeGreaterThan(foodCancelled);
    expect(dineDone).toBeGreaterThan(dineCancelled);
    expect(dineCreated).toBeGreaterThan(300);
  }, 1200000);
});
