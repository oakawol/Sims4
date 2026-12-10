import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';
import {
  applyVehicleDamage, collisionDamage, damageSpeedFactor, damageStateFor,
  syncVehicleDamage, vandalizeVehicle, vehicleRepairCost,
} from '../shared/vehicle-damage';
import { fullRepairCost } from '../shared/patel-repair';
import { movementSpeed } from '../shared/movement';
import type { Vehicle } from '../shared/types';

const veh = (health: number): Vehicle => ({
  id: 'v1', kind: 'sedan', name: 'Test Sedan', x: 10, y: 10, zone: 'town',
  color: 0x3366cc, facing: 'down', fuel: 80, health,
});

describe('vehicle damage thresholds', () => {
  it('pristine >65, dented 25-65, wrecked <25', () => {
    expect(damageStateFor(100)).toBe('pristine');
    expect(damageStateFor(66)).toBe('pristine');
    expect(damageStateFor(65)).toBe('dented');
    expect(damageStateFor(25)).toBe('dented');
    expect(damageStateFor(24)).toBe('wrecked');
    expect(damageStateFor(0)).toBe('wrecked');
  });
  it('collision damage speed-proportional, parking nudge free', () => {
    expect(collisionDamage(1)).toBe(0);
    expect(collisionDamage(2.1)).toBe(0);
    expect(collisionDamage(7.5)).toBeGreaterThan(collisionDamage(4));
    expect(collisionDamage(12)).toBeLessThanOrEqual(45);
  });
  it('takkar se pristine -> dented -> wrecked, dentSide + impact time record', () => {
    const v = veh(100);
    const r1 = applyVehicleDamage(v, collisionDamage(12), 'front', 500);
    expect(r1.after).toBe('dented'); expect(v.damageState).toBe('dented');
    expect(v.dentSide).toBe('front'); expect(v.lastImpactAt).toBe(500);
    applyVehicleDamage(v, 60, 'side', 510);
    expect(v.damageState).toBe('wrecked'); expect(v.dentSide).toBe('side');
  });
  it('tod-fod vandalism dents/wrecks parked gaadi', () => {
    const v = veh(90);
    vandalizeVehicle(v, 3, 'side', 700);
    expect(v.health).toBe(63); expect(v.damageState).toBe('dented');
    vandalizeVehicle(v, 5, 'front', 710);
    expect(v.damageState).toBe('wrecked');
  });
  it('dented slow, wrecked bohot slow', () => {
    expect(damageSpeedFactor(veh(100))).toBe(1);
    expect(damageSpeedFactor(veh(50))).toBeLessThan(1);
    expect(damageSpeedFactor(veh(10))).toBeLessThan(damageSpeedFactor(veh(50)));
  });
  it('old save backfill: health se damageState banta hai', () => {
    const v = veh(40); delete (v as any).damageState;
    expect(syncVehicleDamage(v)).toBe('dented');
    const s = new Simulation();
    for (const vehicle of s.state.vehicles) expect(vehicle.damageState ?? 'pristine').toBe(damageStateFor(vehicle.health));
  });
});

describe('Patel Motors repair cost + repairVehicle command', () => {
  it('dented ₹150, wrecked ₹500-800', () => {
    expect(vehicleRepairCost(veh(40))).toBe(150);
    expect(vehicleRepairCost(veh(65))).toBe(150);
    expect(vehicleRepairCost(veh(24))).toBeGreaterThanOrEqual(500);
    expect(vehicleRepairCost(veh(0))).toBe(800);
    expect(vehicleRepairCost(veh(100))).toBe(0);
    expect(fullRepairCost(veh(40))).toBe(150);
  });
  it('repairVehicle command se dented gaadi pristine hoti hai', () => {
    const s = new Simulation();
    s.state.minutes = 600;
    s.addPlayer('p', 'Tester', 'male');
    const player = s.state.players.p;
    const door = building('garage')!.door;
    const vehicle = s.state.vehicles.find(v => v.kind === 'scooter') || s.state.vehicles[0];
    Object.assign(vehicle, { zone: 'town', x: door.x, y: door.y + 2, health: 40, fuel: 80 });
    syncVehicleDamage(vehicle);
    delete vehicle.driver; delete vehicle.companyId;
    Object.assign(player, { zone: 'town', x: vehicle.x, y: vehicle.y, vehicle: vehicle.id, cash: 5000, bank: 0 });
    vehicle.driver = player.id;
    const mechanic = s.state.npcs.manoj;
    Object.assign(mechanic, { zone: 'garage', x: 12, y: 9, activity: 'Repairing a vehicle' });
    delete mechanic.vehicle;
    const cashBefore = player.cash;
    const result = String(s.command('p', { type: 'repairVehicle', vehicleId: vehicle.id } as any));
    expect(result).toMatch(/queue|mechanic|paana/i);
    expect(player.cash).toBe(cashBefore - 150);
    for (let i = 0; i < 80 && vehicle.health < 100; i++) s.tick(1);
    expect(vehicle.health).toBe(100);
    expect(vehicle.damageState ?? 'pristine').toBe('pristine');
    expect(vehicle.dentSide).toBeUndefined();
  });
  it('wrecked gaadi movementSpeed dented se kam', () => {
    const s = new Simulation();
    s.addPlayer('p', 'Tester', 'male');
    const player = s.state.players.p;
    expect(movementSpeed(player, veh(10))).toBeLessThan(movementSpeed(player, veh(50)));
    expect(movementSpeed(player, veh(50))).toBeLessThan(movementSpeed(player, veh(100)));
  });
});
