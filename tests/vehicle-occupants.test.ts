import { describe, expect, it } from 'vitest';
import {
  inVehicle, isEnclosedVehicleKind, isOpenVehicleKind, occupantVisible, vehicleForActor,
} from '../client/vehicle-occupants';

const vehicles = [
  { id: 'cab1', kind: 'sedan', driver: 'driver1', occupants: ['passenger1'] },
  { id: 'suv1', kind: 'suv', driver: 'guard-driver', occupants: ['mayor', 'guard1'] },
  { id: 'bus1', kind: 'school_bus', driver: 'bus-driver', occupants: ['kid1'] },
  { id: 'auto1', kind: 'auto', driver: 'auto-driver', occupants: [] },
  { id: 'bike1', kind: 'motorcycle', driver: 'rider1', occupants: ['pillion1'] },
  { id: 'scooter1', kind: 'scooter', driver: 'rider2', occupants: [] },
];

describe('vehicle occupant visibility', () => {
  it('open kinds are only bike/scooter/motorcycle; auto and cab are enclosed', () => {
    for (const kind of ['bike', 'scooter', 'motorcycle']) expect(isOpenVehicleKind(kind)).toBe(true);
    for (const kind of ['car', 'hatchback', 'sedan', 'suv', 'police', 'ambulance', 'fireengine', 'school_bus', 'van', 'pickup', 'auto', 'sports', undefined, null, ''])
      expect(isEnclosedVehicleKind(kind)).toBe(true);
  });

  it('enclosed driver and passenger are hidden (sprite/label/thought/speech)', () => {
    expect(occupantVisible({ id: 'driver1', vehicle: 'cab1' }, undefined, vehicles)).toBe(false);
    expect(occupantVisible({ id: 'passenger1', ridingVehicleId: 'cab1' }, undefined, vehicles)).toBe(false);
    expect(occupantVisible({ id: 'x', ridingVehicleId: 'auto1' }, undefined, vehicles)).toBe(false);
  });

  it('occupants[]-only passengers are hidden too (Mayor SUV, school bus)', () => {
    expect(occupantVisible({ id: 'mayor' }, undefined, vehicles)).toBe(false);
    expect(occupantVisible({ id: 'guard1' }, undefined, vehicles)).toBe(false);
    expect(occupantVisible({ id: 'kid1' }, undefined, vehicles)).toBe(false);
    expect(inVehicle({ id: 'kid1' }, vehicles)).toBe(true);
  });

  it('two-wheeler driver and passenger stay visible seated', () => {
    expect(occupantVisible({ id: 'rider1', vehicle: 'bike1' }, undefined, vehicles)).toBe(true);
    expect(occupantVisible({ id: 'pillion1', ridingVehicleId: 'bike1' }, undefined, vehicles)).toBe(true);
    expect(occupantVisible({ id: 'pillion1' }, undefined, vehicles)).toBe(true);
    expect(occupantVisible({ id: 'rider2', vehicle: 'scooter1' }, undefined, vehicles)).toBe(true);
    expect(occupantVisible({ id: 'x', ridingVehicleId: 'y' }, 'bike')).toBe(true);
  });

  it('on foot is visible; unresolvable vehicle claim never roof-stands', () => {
    expect(occupantVisible({ id: 'walker' }, undefined, vehicles)).toBe(true);
    expect(occupantVisible({ id: 'walker' })).toBe(true);
    expect(occupantVisible({ id: 'ghost', ridingVehicleId: 'missing' }, undefined, vehicles)).toBe(false);
    expect(occupantVisible({ id: 'ghost', vehicle: 'missing' })).toBe(false);
    expect(vehicleForActor({ id: 'walker' }, vehicles)).toBeUndefined();
  });
});
