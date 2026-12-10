import { describe, expect, it } from 'vitest';
import { createState } from '../shared/world';
import { Simulation } from '../shared/sim';
import { seatSlots } from '../shared/seating';
import {
  GARDEN_REST_ACTIVITY, GARDEN_STROLL_ACTIVITY, cleanupGardenRestSeats,
  gardenRestSeats, gardenStrollPoints, releaseGardenRestSeat,
  reserveGardenRestSpot, settleGardenRest,
} from '../shared/garden-rest';
import type { Actor, WorldState } from '../shared/types';

function residents(state: WorldState, count: number): Actor[] {
  return Object.values(state.npcs).slice(0, count);
}

describe('Rajwada garden bench rest (no stacking)', () => {
  it('reserves unique bench/sofa cushions on real garden props', () => {
    const state = createState();
    state.minutes = 600;
    const seats = gardenRestSeats(state);
    expect(seats.length).toBeGreaterThanOrEqual(8);
    expect(seats[0].name).toMatch(/bench/i);

    const spots = residents(state, 12).map(actor => {
      actor.activity = GARDEN_REST_ACTIVITY;
      actor.targetZone = 'rajwada';
      return reserveGardenRestSpot(state, actor)!;
    });
    expect(spots.every(spot => spot.kind === 'seat')).toBe(true);
    const keys = spots.map(spot => `${spot.propId}:${spot.slot}`);
    expect(new Set(keys).size).toBe(keys.length);
    // Every point is the exact cushion of its prop, with seat facing.
    const props = state.furniture.rajwada;
    for (const spot of spots) {
      const prop = props.find(p => p.id === spot.propId)!;
      const slot = seatSlots(prop, props).find(s => s.slot === spot.slot)!;
      expect(spot.point).toEqual(slot.point);
      expect(spot.facing).toBe(slot.facing);
      expect(spot.point.x).toBeGreaterThanOrEqual(prop.x);
      expect(spot.point.x).toBeLessThanOrEqual(prop.x + (prop.w || 1));
    }
    // Spread over several benches/sofas, not one stacked prop.
    expect(new Set(spots.map(spot => spot.propId)).size).toBeGreaterThanOrEqual(4);
  });

  it('keeps the same cushion across brain ticks and settles facing out', () => {
    const state = createState();
    state.minutes = 600;
    const actor = residents(state, 1)[0];
    actor.activity = GARDEN_REST_ACTIVITY; actor.targetZone = 'rajwada';
    const first = reserveGardenRestSpot(state, actor)!;
    const again = reserveGardenRestSpot(state, actor)!;
    expect(again.propId).toBe(first.propId);
    expect(again.slot).toBe(first.slot);
    expect(again.point).toEqual(first.point);

    actor.zone = 'rajwada';
    actor.x = first.point.x + 0.8; actor.y = first.point.y + 0.8;
    expect(settleGardenRest(state, actor, first)).toBe(true);
    expect(actor.x).toBe(first.point.x);
    expect(actor.y).toBe(first.point.y);
    expect(actor.facing).toBe(first.facing);
  });

  it('overflow strolls to unique points, then returns undefined when full', () => {
    const state = createState();
    state.minutes = 600;
    const capacity = gardenRestSeats(state)
      .reduce((n, prop) => n + seatSlots(prop, state.furniture.rajwada).length, 0);
    const strollCapacity = gardenStrollPoints(state).length;
    expect(capacity).toBeGreaterThanOrEqual(16);
    expect(strollCapacity).toBeGreaterThanOrEqual(8);

    const actors = residents(state, capacity + strollCapacity + 3);
    const spots = actors.map(actor => {
      actor.activity = GARDEN_REST_ACTIVITY;
      actor.targetZone = 'rajwada';
      const spot = reserveGardenRestSpot(state, actor);
      if (spot) { actor.target = { ...spot.point }; actor.activity = spot.activity; }
      return spot;
    });
    const seated = spots.filter(spot => spot?.kind === 'seat');
    const strolling = spots.filter(spot => spot?.kind === 'stroll');
    expect(seated).toHaveLength(capacity);
    expect(strolling.length).toBeGreaterThan(0);
    expect(strolling.every(spot => spot!.activity === GARDEN_STROLL_ACTIVITY)).toBe(true);
    // No two resting residents share a point.
    const points = spots.filter(Boolean).map(spot => `${spot!.point.x.toFixed(2)},${spot!.point.y.toFixed(2)}`);
    expect(new Set(points).size).toBe(points.length);
    // Garden full: caller relaxes at home instead of stacking.
    expect(spots.at(-1)).toBeUndefined();
  });

  it('releases reservations when the holder moves to another routine', () => {
    const state = createState();
    state.minutes = 600;
    const [actor, other] = residents(state, 2);
    actor.activity = GARDEN_REST_ACTIVITY; actor.targetZone = 'rajwada';
    const spot = reserveGardenRestSpot(state, actor)!;
    expect(actor.seatedAt?.propId).toBe(spot.propId);

    // Preempted by work: cleanup frees the cushion for someone else.
    actor.activity = 'Walking · Serving customers'; actor.targetZone = 'cafe';
    cleanupGardenRestSeats(state);
    expect(actor.seatedAt).toBeUndefined();
    other.activity = GARDEN_REST_ACTIVITY; other.targetZone = 'rajwada';
    expect(reserveGardenRestSpot(state, other)).toBeTruthy();

    releaseGardenRestSeat(other);
    expect(other.seatedAt).toBeUndefined();
  });

  it('sim leisure rest never sends residents to the old stacked town tiles', () => {
    const sim = new Simulation(createState());
    sim.addPlayer('garden-observer', 'Aviral', 'male', 0x5583bc);
    // Weekday late morning; run long enough for leisure stops to fire.
    sim.state.minutes = 600;
    for (let i = 0; i < 30; i++) sim.tick(1);
    const resting = Object.values(sim.state.npcs)
      .filter(actor => /Rajwada gardens/.test(actor.activity));
    for (const actor of resting) {
      expect(actor.targetZone).toBe('rajwada');
      if (/Resting on a bench/.test(actor.activity)) {
        expect(actor.seatedAt?.zone).toBe('rajwada');
      }
    }
    const keys = resting.filter(actor => actor.seatedAt)
      .map(actor => `${actor.seatedAt!.propId}:${actor.seatedAt!.slot}`);
    expect(new Set(keys).size).toBe(keys.length);
    // Nobody rests stacked on the stale pre-map-240 coordinates.
    const stacked = Object.values(sim.state.npcs).filter(actor =>
      actor.zone === 'town' && Math.abs(actor.y - 23.7) < 0.2
      && actor.x >= 57 && actor.x <= 61 && /Resting/.test(actor.activity));
    expect(stacked).toHaveLength(0);
  });
});
