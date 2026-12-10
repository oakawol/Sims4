import { describe, expect, it } from 'vitest';
import { building } from '../shared/world';
import { findPath, insideBuildingFootprint, isOpen, nearestOpenTownPoint, standAt } from '../shared/pathfinding';

const hospital = building('hospital')!;
const mayorHouse = building('mayor_house')!;
// Deep inside the hospital footprint: the screenshot spot on its roof.
const roof = { x: hospital.x + hospital.w / 2, y: hospital.y + hospital.h / 2 };

describe('outdoor routes never cross building roofs', () => {
  it('routes from beside the hospital to Mayor House only over open street tiles', () => {
    const start = { x: hospital.x - 2, y: hospital.y + hospital.h + 3 };
    const path = findPath('town', start, mayorHouse.door);
    expect(path.length).toBeGreaterThan(0);
    for (const point of path) {
      expect(insideBuildingFootprint(point), `roof tile ${point.x},${point.y}`).toBe(false);
      expect(isOpen('town', point.x, point.y)).toBe(true);
    }
  });

  it('recovers an actor stranded on the hospital roof instead of waiting forever', () => {
    expect(insideBuildingFootprint(roof)).toBe(true);
    expect(isOpen('town', roof.x, roof.y)).toBe(false);
    const path = findPath('town', roof, mayorHouse.door);
    expect(path.length).toBeGreaterThan(1);
    // First hop is the walk-out egress to open street; every later
    // point is a normal street route with no roof tiles.
    expect(isOpen('town', path[0].x, path[0].y)).toBe(true);
    for (const point of path) expect(insideBuildingFootprint(point)).toBe(false);
    expect(Math.hypot(path.at(-1)!.x - mayorHouse.door.x, path.at(-1)!.y - mayorHouse.door.y)).toBeLessThan(1);
  });

  it('snaps town goals and egress points out of footprints', () => {
    const snapped = standAt('town', roof);
    expect(insideBuildingFootprint(snapped)).toBe(false);
    expect(isOpen('town', snapped.x, snapped.y)).toBe(true);
    const egress = nearestOpenTownPoint(roof);
    expect(insideBuildingFootprint(egress)).toBe(false);
    expect(isOpen('town', egress.x, egress.y)).toBe(true);
  });
});
