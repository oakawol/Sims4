import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building } from '../shared/world';
import {
  advanceAlongRoute, driveRoute, insideBuildingFootprint, isRoadPoint, roadPointNear,
} from '../shared/pathfinding';
import { markedParkingBay, vehicleInMarkedBay } from '../shared/parking';
import { ensureElection, MAYOR_SUV_IDS } from '../shared/elections';

const hospital = building('hospital')!;
const roof = { x: hospital.x + hospital.w / 2, y: hospital.y + hospital.h / 2 };

describe('vehicle pathing never uses roofs, lawns or interiors', () => {
  it('snaps a target inside a building footprint onto the carriageway', () => {
    const snapped = roadPointNear(roof);
    expect(isRoadPoint(snapped)).toBe(true);
    expect(insideBuildingFootprint(snapped)).toBe(false);
  });

  it('keeps two convoy targets apart instead of stacking both SUVs', () => {
    const mayor = { x: 20, y: 24 };
    const first = roadPointNear({ x: mayor.x - 2.4, y: mayor.y + 2.2 }, [mayor]);
    const second = roadPointNear({ x: mayor.x + 2.4, y: mayor.y + 2.2 }, [first, mayor]);
    expect(isRoadPoint(first)).toBe(true);
    expect(isRoadPoint(second)).toBe(true);
    expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeGreaterThan(3);
  });

  it('drives road-only routes between road points', () => {
    const route = driveRoute({ x: 20, y: 27 }, roof);
    expect(route.length).toBeGreaterThan(1);
    for (const point of route) {
      expect(isRoadPoint(point), `off-road ${point.x},${point.y}`).toBe(true);
      expect(insideBuildingFootprint(point)).toBe(false);
    }
  });

  it('egresses a vehicle stranded on a roof to the road, then stays on it', () => {
    const route = driveRoute(roof, { x: 80, y: 58 });
    expect(route.length).toBeGreaterThan(1);
    // First hop is the recovery egress; everything after is carriageway.
    expect(isRoadPoint(route[0])).toBe(true);
    for (const point of route) expect(insideBuildingFootprint(point)).toBe(false);
  });

  it('advanceAlongRoute moves at most the step budget, never teleports', () => {
    const route = driveRoute({ x: 20, y: 27 }, { x: 80, y: 27 });
    const { point, moved } = advanceAlongRoute({ x: 20, y: 27 }, route, 3.5);
    expect(moved).toBeLessThanOrEqual(3.5 + 1e-9);
    expect(Math.hypot(point.x - 20, point.y - 27)).toBeLessThanOrEqual(3.5 + 1e-9);
    expect(isRoadPoint(point)).toBe(true);
  });

  it('Mayor SUVs escort by driving on roads and park in marked driveway bays', () => {
    const sim = new Simulation();
    sim.state.minutes = 600;
    sim.state.speed = 1;
    sim.state.players.p1 = { ...sim.state.npcs.rahul, id: 'p1', online: true, zone: 'town', x: 10, y: 27 } as any;
    sim.state.hostId = 'p1';
    const mayor = sim.state.npcs[ensureElection(sim.state).mayorId];
    // Mayor out walking beside the hospital: the old code teleported both
    // SUVs to a mayor-relative offset on the hospital roof.
    Object.assign(mayor, { zone: 'town', x: hospital.x + 7, y: hospital.y + hospital.h + 2 });
    sim.tick(0.1);
    const suvs = MAYOR_SUV_IDS.map(id => sim.state.vehicles.find(v => v.id === id)!);
    for (const suv of suvs) {
      expect(suv.zone).toBe('town');
      expect(insideBuildingFootprint(suv), `${suv.id} on a roof`).toBe(false);
    }
    // Let the convoy drive for a while; SUVs must stay off footprints and
    // move at driving speed, not jump across town in one tick.
    let previous = suvs.map(suv => ({ x: suv.x, y: suv.y }));
    for (let i = 0; i < 60; i++) {
      sim.tick(0.5);
      suvs.forEach((suv, index) => {
        expect(insideBuildingFootprint(suv), `${suv.id} on a roof at tick ${i}`).toBe(false);
        const jump = Math.hypot(suv.x - previous[index].x, suv.y - previous[index].y);
        expect(jump, `${suv.id} teleported ${jump} tiles`).toBeLessThan(3.6);
        previous[index] = { x: suv.x, y: suv.y };
      });
    }
    // Mayor goes home: SUVs drive back and end parked in marked bays.
    Object.assign(mayor, { zone: 'mayor_house', x: 12, y: 16 });
    for (let i = 0; i < 400 && !suvs.every(suv => vehicleInMarkedBay(suv) && !suv.driver); i++)
      sim.tick(1);
    for (const suv of suvs) {
      expect(vehicleInMarkedBay(suv), `${suv.id} not in a marked bay`).toBe(true);
      expect(markedParkingBay(suv)?.buildingId).toBe('mayor_house');
      expect(suv.parking?.buildingId).toBe('mayor_house');
      expect(insideBuildingFootprint(suv)).toBe(false);
    }
  });
});
