import { describe, expect, it } from 'vitest';
import { building } from '../shared/world';
import { entranceConnection } from '../shared/streets';
import { findPath, isOpen } from '../shared/pathfinding';
import { POLICE_PARKING_BAYS } from '../shared/parking';
import { PETROL_FORECOURT_BAYS } from '../shared/vehicle-service';
import { ensureLifeExpansion } from '../shared/resident-life';
import { Simulation } from '../shared/sim';

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

describe('petrol pump and bank plots', () => {
  it('gives the pump its own plot west of the east-wing bank, with a clear gap', () => {
    const bank = building('bank')!, petrol = building('petrol')!;
    const overlaps = petrol.x < bank.x + bank.w && petrol.x + petrol.w > bank.x
      && petrol.y < bank.y + bank.h && petrol.y + petrol.h > bank.y;
    expect(overlaps).toBe(false);
    // A real gap between the buildings, not a shared wall. The bank moved
    // to the expanded east wing, so the pump now sits west of it.
    expect(petrol.x - (bank.x + bank.w)).toBeGreaterThanOrEqual(6);
    // The pump office faces the street with its forecourt in front.
    expect(petrol.door.y).toBeGreaterThan(petrol.y + petrol.h);
    expect(petrol.door.x).toBeGreaterThanOrEqual(petrol.x);
    expect(petrol.door.x).toBeLessThanOrEqual(petrol.x + petrol.w);
    for (const bay of PETROL_FORECOURT_BAYS) {
      expect(bay.y, 'forecourt lane south of the office').toBeGreaterThan(petrol.y + petrol.h);
      expect(isOpen('town', bay.x, bay.y)).toBe(true);
    }
  });

  it('keeps both entrances reachable without crossing the other plot', () => {
    for (const id of ['bank', 'petrol']) {
      const b = building(id)!;
      expect(isOpen('town', b.door.x, b.door.y), `${id} door`).toBe(true);
      expect(entranceConnection(b), `${id} entrance pavement`).toBeTruthy();
    }
  });

  it('puts the bank door in the middle of the front facade, reachable on foot', () => {
    const bank = building('bank')!;
    // Front (south) facade centre, not hidden down the west side alley.
    expect(bank.door.x).toBe(bank.x + bank.w / 2);
    expect(bank.door.y).toBeGreaterThan(bank.y + bank.h);
    // East-wing plot: the front door is clear of the petrol pump plot.
    const petrol = building('petrol')!;
    expect(bank.door.x).toBeLessThan(petrol.x);
    expect(isOpen('town', bank.door.x, bank.door.y)).toBe(true);
    // Walkable from the street south of the pump, across to the east wing.
    expect(findPath('town', { x: 170, y: 128 }, bank.door).length).toBeGreaterThan(0);
    // Standing at the front door, E enters the bank (the prompt target).
    const s = new Simulation();
    const p = s.addPlayer('p', 'Tester', 'male');
    s.state.minutes = 600; // daytime, unlocked
    Object.assign(p, { zone: 'town', x: bank.door.x, y: bank.door.y + .7 });
    expect(s.command('p', { type: 'enter', buildingId: 'bank' })).toContain('Entered Nagar Bank');
    expect(p.zone).toBe('bank');
  });
});

describe('police parking', () => {
  it('spreads the fresh patrol fleet across marked bays', () => {
    const s = new Simulation();
    const fleet = s.state.vehicles.filter(v => v.kind === 'police');
    expect(fleet).toHaveLength(6);
    for (const car of fleet) {
      expect(POLICE_PARKING_BAYS.some(bay => dist(car, bay) < .6), car.id).toBe(true);
      expect(car.facing).toBe('up');
    }
    for (let i = 0; i < fleet.length; i++)
      for (let j = i + 1; j < fleet.length; j++)
        expect(dist(fleet[i], fleet[j]), `${fleet[i].id} vs ${fleet[j].id}`)
          .toBeGreaterThanOrEqual(3.1);
  });

  it('migrates the old stacked row into bays but leaves driven cars alone', () => {
    const s = new Simulation();
    const fleet = s.state.vehicles.filter(v => v.kind === 'police')
      .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
    // Recreate the old spawn: 2 tiles apart in a row, facing left.
    fleet.forEach((car, i) => { car.x = 143 + i * 2; car.y = 24; car.facing = 'left'; delete car.driver; });
    fleet[5].driver = 'someone'; // out on a call: must not be teleported
    ensureLifeExpansion(s.state);
    for (let i = 0; i < 5; i++) {
      expect(POLICE_PARKING_BAYS.some(bay => dist(fleet[i], bay) < .6), fleet[i].id).toBe(true);
      expect(fleet[i].facing).toBe('up');
    }
    expect(fleet[5]).toMatchObject({ x: 153, y: 24, facing: 'left' });
    const parked = fleet.slice(0, 5);
    for (let i = 0; i < parked.length; i++)
      for (let j = i + 1; j < parked.length; j++)
        expect(dist(parked[i], parked[j])).toBeGreaterThanOrEqual(3.1);
  });
});
