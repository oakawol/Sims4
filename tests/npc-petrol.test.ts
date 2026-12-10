import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';

describe('NPC petrol pump routine', () => {
  it('drives a low-fuel owned car to the pump and refuels', { timeout: 60000 }, () => {
    const s = new Simulation();
    s.addPlayer('p', 'Tester', 'male');
    s.state.eventsEnabled = false;
    s.state.minutes = 1140; // 19:00, off shift
    for (const resident of Object.values(s.state.npcs)) {
      resident.following = 'petrol-fixture';
      resident.lastMeal = 999;
      for (const need of Object.keys(resident.needs) as (keyof typeof resident.needs)[]) resident.needs[need] = 100;
    }
    const a = s.state.npcs.rahul;
    delete a.following;
    a.cash = 5000; a.bank = 0;
    const car = s.state.vehicles.find(v => v.id === 'commute-rahul')!;
    car.fuel = 25;
    const cashBefore = a.cash;
    let drove = false, wentToPump = false;
    for (let i = 0; i < 1200 && car.fuel <= 90; i++) {
      s.tick(.5);
      if (a.vehicle === car.id) drove = true;
      if (a.zone === 'petrol' || /Refuelling|Refuelled/.test(a.activity)) wentToPump = true;
      for (const need of Object.keys(a.needs) as (keyof typeof a.needs)[]) a.needs[need] = 100;
    }
    expect(drove).toBe(true);
    expect(wentToPump).toBe(true);
    expect(car.fuel).toBeGreaterThan(90);
    expect(a.cash).toBeLessThan(cashBefore);
    expect(s.state.ledger.some(e => e.actor === a.id && e.reason === 'Petrol refuel')).toBe(true);
  });
});
