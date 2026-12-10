import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';
import { assignedCompanyVehicle } from '../shared/vehicle-economy';
import { chooseParkingSpot, chooseRoadsideStop } from '../shared/parking';
import { roadPointNear } from '../shared/pathfinding';

function setup() {
  const sim = new Simulation();
  sim.addPlayer('p', 'P', 'male');
  sim.state.minutes = 600;
  sim.state.eventsEnabled = false;
  for (const n of Object.values(sim.state.npcs)) {
    n.lastMeal = 999; n.following = 'hold-unrelated';
    for (const k of Object.keys(n.needs) as (keyof typeof n.needs)[]) n.needs[k] = 100;
  }
  const rider = sim.state.npcs.food_courier;
  delete rider.following;
  const vehicle = assignedCompanyVehicle(sim.state, rider)!;
  const door = building('cafe')!.door;
  const start = roadPointNear({ x: door.x, y: door.y + 10 });
  Object.assign(rider, { zone: 'town', x: start.x, y: start.y, vehicle: vehicle.id });
  Object.assign(vehicle, { zone: 'town', x: start.x, y: start.y, driver: rider.id, fuel: 80, health: 100 });
  delete vehicle.parking; delete vehicle.parkingTarget;
  rider.deliveryReturn = { vehicleId: vehicle.id, companyId: 'cafe', startedAt: 600 };
  return { sim, rider, vehicle, door };
}

describe('delivery rider route recovery', () => {
  it('reaches Aangan instead of waiting forever when every bay near it is taken', () => {
    const { sim, rider, vehicle } = setup();
    // Occupy every bay within 70 tiles and every squeezed roadside stop.
    let i = 0;
    for (;;) {
      const spot = chooseParkingSpot(sim.state, 'cafe', vehicle.id, 70)
        ?? chooseRoadsideStop(sim.state, 'cafe', vehicle.id, 1.6);
      if (!spot) break;
      sim.state.vehicles.push({ id: 'block' + (i++), kind: 'car', x: spot.x, y: spot.y, zone: 'town', facing: 'down', fuel: 50, health: 100, color: '#000', name: 'block' } as any);
      if (i > 400) break;
    }
    expect(chooseParkingSpot(sim.state, 'cafe', vehicle.id)).toBeUndefined();
    let waiting = 0, flips = 0, lastFacing = rider.facing, lastPos = { x: rider.x, y: rider.y }, reversals = 0, lastDir = '';
    for (let t = 0; t < 1800 && !(rider.zone === 'cafe' && !rider.deliveryReturn); t++) {
      sim.tick(.1);
      if (rider.activity === 'Waiting for a clear route') waiting++;
      if (rider.facing !== lastFacing) { flips++; lastFacing = rider.facing; }
      const dx = rider.x - lastPos.x, dy = rider.y - lastPos.y;
      if (Math.hypot(dx, dy) > .05) {
        const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : (dy > 0 ? 'd' : 'u');
        if ((lastDir === 'r' && dir === 'l') || (lastDir === 'l' && dir === 'r')
          || (lastDir === 'd' && dir === 'u') || (lastDir === 'u' && dir === 'd')) reversals++;
        lastDir = dir; lastPos = { x: rider.x, y: rider.y };
      }
    }
    expect(rider.zone).toBe('cafe');
    expect(rider.deliveryReturn).toBeUndefined();
    expect(waiting).toBeLessThan(50); // never indefinite (5 game-minutes max)
    expect(reversals).toBeLessThanOrEqual(2); // no same-place wobble
    expect(flips).toBeLessThan(40);
  }, 180000);

  it('normal return still drives and parks at the restaurant', () => {
    const { sim, rider, vehicle } = setup();
    for (let t = 0; t < 1800 && !(rider.zone === 'cafe' && !rider.deliveryReturn); t++) sim.tick(.1);
    expect(rider.zone).toBe('cafe');
    expect(rider.deliveryReturn).toBeUndefined();
    expect(vehicle.driver).toBeUndefined();
  }, 180000);
});
