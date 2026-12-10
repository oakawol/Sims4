import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { vehicleAtGarage, vehicleAtPump, vehicleHud } from '../client/vehicle-hud';
import { PETROL_FORECOURT_BAYS } from '../shared/vehicle-service';
import { building } from '../shared/world';

function driving() {
  const s = new Simulation();
  s.addPlayer('p', 'Tester', 'male');
  const player = s.state.players.p;
  const vehicle = s.state.vehicles.find(v => v.kind === 'scooter') || s.state.vehicles[0];
  player.vehicle = vehicle.id;
  vehicle.driver = player.id;
  vehicle.zone = 'town';
  player.zone = 'town';
  player.cash = 5000; player.bank = 0;
  return { s, player, vehicle };
}

describe('vehicle driving HUD', () => {
  it('shows petrol and condition only while driving', () => {
    const { s, player, vehicle } = driving();
    vehicle.fuel = 42; vehicle.health = 67;
    const hud = vehicleHud(s.state, player)!;
    expect(hud.fuel).toBe(42);
    expect(hud.condition).toBe(67);
    expect(hud.lowFuel).toBe(false);
    expect(hud.lowCondition).toBe(false);
    player.vehicle = undefined;
    expect(vehicleHud(s.state, player)).toBeUndefined();
  });

  it('flags low petrol and low condition', () => {
    const { s, player, vehicle } = driving();
    vehicle.fuel = 18; vehicle.health = 25;
    const hud = vehicleHud(s.state, player)!;
    expect(hud.lowFuel).toBe(true);
    expect(hud.lowCondition).toBe(true);
    expect(hud.atPump).toBe(false);
    expect(hud.prompt).toBeUndefined();
  });

  it('prompts to refuel in a forecourt lane and the refuel command fills the tank', () => {
    const { s, player, vehicle } = driving();
    const bay = PETROL_FORECOURT_BAYS[0];
    vehicle.x = bay.x; vehicle.y = bay.y;
    player.x = bay.x; player.y = bay.y;
    vehicle.fuel = 20; vehicle.health = 80;
    expect(vehicleAtPump(vehicle)).toBe(true);
    const hud = vehicleHud(s.state, player)!;
    expect(hud.canRefuel).toBe(true);
    expect(hud.promptAction).toBe('refuel');
    expect(hud.prompt).toMatch(/^E · Refuel /);
    expect(hud.fullTankCost).toBeGreaterThan(0);
    const cashBefore = player.cash;
    const result = s.command('p', { type: 'refuel', vehicleId: vehicle.id } as any);
    expect(vehicle.fuel).toBeGreaterThan(99);
    expect(player.cash).toBeLessThan(cashBefore);
    expect(String(result)).toMatch(/Refuelled/);
    // Tank full: prompt changes, no more refuel offered.
    const full = vehicleHud(s.state, player)!;
    expect(full.canRefuel).toBe(false);
    expect(full.prompt).toMatch(/Tank full/);
  });

  it('prompts to repair beside Patel Motors', () => {
    const { s, player, vehicle } = driving();
    const door = building('garage')!.door;
    vehicle.x = door.x; vehicle.y = door.y + 2;
    player.x = vehicle.x; player.y = vehicle.y;
    vehicle.fuel = 90; vehicle.health = 30;
    expect(vehicleAtGarage(vehicle)).toBe(true);
    const hud = vehicleHud(s.state, player)!;
    expect(hud.canRepair).toBe(true);
    expect(hud.promptAction).toBe('repair');
    expect(hud.prompt).toMatch(/^E · Full Repair /);
    const result = String(s.command('p', { type: 'repair', vehicleId: vehicle.id } as any));
    expect(result).toMatch(/mechanic|queue/i);
    // Full repair instant nahi hota: mechanic 20 minute lega.
    expect(vehicle.health).toBe(30);
    const during = vehicleHud(s.state, player)!;
    expect(during.repairJob).toBeTruthy();
    expect(during.prompt).toMatch(/queue|aa raha hai|Thak-thuk/);
  });
});
