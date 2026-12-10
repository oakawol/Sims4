import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { driveRoute } from '../shared/pathfinding';
import {
  laneOffsetPoint, passedWaypoint, separationSteering, trafficPriority, updateDeadlock,
} from '../shared/vehicle-traffic';
import type { Vehicle } from '../shared/types';

const vehicle = (id: string, x: number, y: number, facing = 'right'): Vehicle => ({
  id, kind: 'sedan', name: 'Sedan', color: 0, facing, zone: 'town', fuel: 80, health: 100, x, y, driver: `driver-${id}`,
});

describe('vehicle deadlock / intersection wobble', () => {
  it('exactly one driver yields head-on, emergency vehicles win', () => {
    const a = vehicle('car-a', 80, 58, 'right');
    const b = vehicle('car-b', 81.6, 58, 'left');
    const sepA = separationSteering(a, 1, 0, [b]);
    const sepB = separationSteering(b, -1, 0, [a]);
    expect(sepA.headOn && sepB.headOn).toBe(true);
    expect([sepA.speedFactor, sepB.speedFactor].filter(f => f === 0)).toHaveLength(1);
    const police = { ...vehicle('car-police', 81.6, 58, 'left'), kind: 'police', name: 'Police car' };
    expect(trafficPriority(police)).toBeGreaterThan(trafficPriority(a));
    expect(separationSteering(a, 1, 0, [police]).speedFactor).toBe(0);
    expect(separationSteering(police, -1, 0, [a]).speedFactor).toBeGreaterThan(0);
  });

  it('opposing drivers get different lane lines through an intersection', () => {
    const east = laneOffsetPoint({ x: 76, y: 58 }, { x: 84, y: 58 });
    const west = laneOffsetPoint({ x: 84, y: 58 }, { x: 76, y: 58 });
    expect(Math.abs(east.y - west.y)).toBeGreaterThan(0.5);
  });

  it('a missed waypoint capture no longer orbits', () => {
    expect(passedWaypoint({ x: 80.4, y: 58 }, 0, { x: 80, y: 58 })).toBe(true);
    expect(passedWaypoint({ x: 79, y: 58 }, 0, { x: 80, y: 58 })).toBe(false);
  });

  it('oscillation is detected as deadlock even though the car keeps moving', () => {
    let sample: ReturnType<typeof updateDeadlock>['sample'] | undefined;
    let deadlocked = false;
    // Wobble around one tile for 2 game-minutes, heading flipping.
    for (let i = 0; i <= 40 && !deadlocked; i++) {
      const pos = { x: 80 + Math.sin(i) * 0.45, y: 58 + Math.cos(i * 1.3) * 0.3 };
      const heading = i % 2 ? 0.6 : -0.6;
      const result = updateDeadlock(sample, pos, 0.35, heading, i ? (i % 2 ? -0.6 : 0.6) : undefined, i * 0.05);
      sample = result.sample;
      deadlocked = result.deadlocked;
    }
    expect(deadlocked).toBe(true);
    // Steady progress is not a deadlock.
    sample = undefined;
    for (let i = 0; i <= 40; i++) {
      const result = updateDeadlock(sample, { x: 70 + i * 0.4, y: 58 }, 0.4, 0, 0, i * 0.05);
      sample = result.sample;
      expect(result.deadlocked).toBe(false);
    }
  });

  it('simulated head-on deadlock at an intersection resolves: both pass', () => {
    const sim = new Simulation();
    sim.state.minutes = 600;
    const npcs = Object.values(sim.state.npcs).slice(0, 2);
    const cars = sim.state.vehicles.filter(v => v.zone === 'town').slice(0, 2);
    expect(cars).toHaveLength(2);
    const [east, west] = npcs;
    const [carEast, carWest] = cars;
    Object.assign(east, { zone: 'town', x: 77, y: 58, facing: 'right', vehicle: carEast.id });
    Object.assign(west, { zone: 'town', x: 83, y: 58, facing: 'left', vehicle: carWest.id });
    Object.assign(carEast, { zone: 'town', x: 77, y: 58, facing: 'right', driver: east.id, fuel: 90, health: 100 });
    Object.assign(carWest, { zone: 'town', x: 83, y: 58, facing: 'left', driver: west.id, fuel: 90, health: 100 });
    const goalEast: any = { zone: 'town', point: { x: 92, y: 58 }, activity: 'Driving', key: 'test-east', heading: 0, path: driveRoute(east, { x: 92, y: 58 }) };
    const goalWest: any = { zone: 'town', point: { x: 68, y: 58 }, activity: 'Driving', key: 'test-west', heading: Math.PI, path: driveRoute(west, { x: 68, y: 58 }) };
    const internals = sim as any;
    let minGapAfterStart = Infinity;
    let overlapTicks = 0;
    for (let i = 0; i < 400; i++) {
      sim.state.minutes += 0.1;
      internals.followGoal(east, goalEast, 0.1);
      internals.followGoal(west, goalWest, 0.1);
      const gap = Math.hypot(east.x - west.x, east.y - west.y);
      if (i > 5) minGapAfterStart = Math.min(minGapAfterStart, gap);
      if (gap < 0.7) overlapTicks++;
      if (east.x > 88 && west.x < 72) break;
    }
    // They actually passed each other instead of wobbling on one tile…
    expect(east.x).toBeGreaterThan(86);
    expect(west.x).toBeLessThan(74);
    // …without sitting overlapped.
    expect(overlapTicks).toBeLessThan(8);
    expect(minGapAfterStart).toBeGreaterThan(0.35);
  });
});
