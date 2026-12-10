import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { PETROL_FORECOURT_BAYS, refuelAtPump, vehicleAtPetrolPump } from '../shared/vehicle-service';
import { building } from '../shared/world';

function setup() {
  const s = new Simulation();
  s.addPlayer('p', 'Tester', 'male');
  const player = s.state.players.p;
  const vehicle = s.state.vehicles.find(v => v.kind === 'scooter') || s.state.vehicles[0];
  vehicle.zone = 'town'; vehicle.fuel = 20;
  player.zone = 'town'; player.cash = 5000; player.bank = 0;
  return { s, player, vehicle };
}

describe('open-air petrol pump', () => {
  it('has no entrance: entering is refused with directions to a lane', () => {
    const { s, player } = setup();
    const door = building('petrol')!.door;
    player.x = door.x; player.y = door.y;
    const result = s.command('p', { type: 'enter', buildingId: 'petrol' } as any);
    expect(String(result)).toMatch(/open-air/);
    expect(player.zone).toBe('town');
  });

  it('fills petrol on foot beside a vehicle in a forecourt lane', () => {
    const { s, player, vehicle } = setup();
    const bay = PETROL_FORECOURT_BAYS[1];
    vehicle.x = bay.x; vehicle.y = bay.y;
    player.x = bay.x + 1; player.y = bay.y;
    expect(vehicleAtPetrolPump(vehicle)).toBe(true);
    const cashBefore = player.cash;
    const result = s.command('p', { type: 'refuel', vehicleId: vehicle.id } as any);
    expect(String(result)).toMatch(/Refuelled/);
    expect(vehicle.fuel).toBeGreaterThan(99);
    expect(player.cash).toBeLessThan(cashBefore);
  });

  it('does not refuel a vehicle that is merely near the plot, outside the lanes', () => {
    const { s, player, vehicle } = setup();
    vehicle.x = 100; vehicle.y = 22.6;
    player.x = 101; player.y = 22.6;
    expect(vehicleAtPetrolPump(vehicle)).toBe(false);
    expect(refuelAtPump(s.state, player, vehicle)).toBe(0);
    expect(vehicle.fuel).toBe(20);
  });
});
