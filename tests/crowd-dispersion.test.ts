import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SEPARATION_RADIUS,
  DOOR_SLOT_MAX_RADIUS,
  DOOR_SLOT_MIN_RADIUS,
  SCHEDULE_OFFSET_MAX,
  SCHEDULE_OFFSET_MIN,
  doorSlotOffset,
  scheduleOffsetFor,
  separationSteering,
} from '../shared/crowd';

const ids = (count: number) => Array.from({ length: count }, (_, i) => `npc-${i}`);
const magnitude = (p: { x: number; y: number }) => Math.hypot(p.x, p.y);

describe('scheduleOffsetFor', () => {
  it('always returns an integer in [-20, +25]', () => {
    expect(SCHEDULE_OFFSET_MIN).toBe(-20);
    expect(SCHEDULE_OFFSET_MAX).toBe(25);
    for (const id of [...ids(1000), '', 'player', 'rahul', 'npc with spaces', 'x'.repeat(200)]) {
      const offset = scheduleOffsetFor(id);
      expect(Number.isInteger(offset)).toBe(true);
      expect(offset).toBeGreaterThanOrEqual(-20);
      expect(offset).toBeLessThanOrEqual(25);
    }
    // Numeric ids are accepted and stay in range too.
    for (let i = 0; i < 200; i++) {
      expect(scheduleOffsetFor(i)).toBeGreaterThanOrEqual(-20);
      expect(scheduleOffsetFor(i)).toBeLessThanOrEqual(25);
    }
  });

  it('is deterministic: same id, same offset, every call', () => {
    for (const id of ids(100)) {
      expect(scheduleOffsetFor(id)).toBe(scheduleOffsetFor(id));
    }
    expect(scheduleOffsetFor('rahul')).toBe(scheduleOffsetFor('rahul'));
  });

  it('disperses many ids across the whole window instead of clustering', () => {
    const offsets = ids(460).map(scheduleOffsetFor);
    // Nearly every one of the 46 possible offsets is actually used.
    expect(new Set(offsets).size).toBeGreaterThanOrEqual(42);
    // Both early and late movers exist in force (window is -20..+25).
    expect(offsets.filter(o => o < 0).length).toBeGreaterThan(offsets.length * 0.25);
    expect(offsets.filter(o => o > 0).length).toBeGreaterThan(offsets.length * 0.25);
    // Roughly uniform: mean near the window centre (+2.5), and no single
    // minute collects a crowd (expected share is 460/46 = 10 per offset).
    const mean = offsets.reduce((sum, o) => sum + o, 0) / offsets.length;
    expect(mean).toBeGreaterThan(-1);
    expect(mean).toBeLessThan(6);
    const buckets = new Map<number, number>();
    for (const offset of offsets) buckets.set(offset, (buckets.get(offset) ?? 0) + 1);
    expect(Math.max(...buckets.values())).toBeLessThanOrEqual(25);
  });

  it('scatters near-identical ids instead of giving neighbours the same minute', () => {
    // Sequential ids are the worst case for a weak hash.
    const offsets = ids(101).map(scheduleOffsetFor);
    expect(new Set(offsets).size).toBeGreaterThanOrEqual(35);
  });
});

describe('doorSlotOffset', () => {
  it('always lands on the 2–4 tile ring around the door', () => {
    expect(DOOR_SLOT_MIN_RADIUS).toBe(2);
    expect(DOOR_SLOT_MAX_RADIUS).toBe(4);
    for (const id of ids(500)) {
      for (const slot of [undefined, 0, 1, 2, 7, -1, 100]) {
        const radius = magnitude(doorSlotOffset(id, slot));
        expect(radius).toBeGreaterThanOrEqual(2 - 1e-9);
        expect(radius).toBeLessThanOrEqual(4 + 1e-9);
      }
    }
  });

  it('is deterministic per actor and slot', () => {
    for (const id of ids(100)) {
      expect(doorSlotOffset(id)).toEqual(doorSlotOffset(id));
      expect(doorSlotOffset(id, 3)).toEqual(doorSlotOffset(id, 3));
    }
    // Omitting slotIndex means slot 0.
    expect(doorSlotOffset('rahul')).toEqual(doorSlotOffset('rahul', 0));
  });

  it('gives many actors distinct spots — no identical stacking at a door', () => {
    const spots = ids(500).map(id => doorSlotOffset(id));
    expect(new Set(spots.map(p => `${p.x},${p.y}`)).size).toBe(500);
    // Even snapped to a half-tile grid, a town-sized crowd (101 residents)
    // mostly occupies different cells rather than one shared tile.
    const cells = new Set(
      ids(101).map(id => doorSlotOffset(id)).map(p => `${Math.round(p.x * 2)},${Math.round(p.y * 2)}`),
    );
    expect(cells.size).toBeGreaterThanOrEqual(60);
  });

  it('spreads actors all around the ring, not onto one side', () => {
    const octants = new Set(
      ids(200).map(id => doorSlotOffset(id))
        .map(p => Math.floor((Math.atan2(p.y, p.x) + Math.PI) / (Math.PI / 4)) % 8),
    );
    expect(octants.size).toBe(8);
  });

  it('moves successive slots for the same actor to different spots', () => {
    const spots = Array.from({ length: 12 }, (_, slot) => doorSlotOffset('rahul', slot));
    expect(new Set(spots.map(p => `${p.x},${p.y}`)).size).toBe(12);
    // Golden-angle rotation: consecutive slots are well separated, so a
    // re-queue does not just shuffle the actor a few centimetres.
    for (let i = 1; i < spots.length; i++) {
      expect(Math.hypot(spots[i].x - spots[i - 1].x, spots[i].y - spots[i - 1].y))
        .toBeGreaterThan(1);
    }
  });
});

describe('separationSteering', () => {
  it('returns zero with no neighbours, or only distant ones', () => {
    expect(separationSteering({ x: 0, y: 0 }, [])).toEqual({ x: 0, y: 0 });
    expect(separationSteering({ x: 0, y: 0 }, [{ x: 10, y: 0 }, { x: 0, y: -10 }]))
      .toEqual({ x: 0, y: 0 });
    // Exactly at the edge of personal space the push has faded to nothing.
    expect(separationSteering({ x: 0, y: 0 }, [{ x: DEFAULT_SEPARATION_RADIUS, y: 0 }]))
      .toEqual({ x: 0, y: 0 });
  });

  it('pushes directly away from a close neighbour', () => {
    const push = separationSteering({ x: 0, y: 0 }, [{ x: 0.5, y: 0 }]);
    expect(push.x).toBeLessThan(0);
    expect(push.y).toBeCloseTo(0);
    const diagonal = separationSteering({ x: 0, y: 0 }, [{ x: 0.5, y: 0.5 }]);
    expect(diagonal.x).toBeLessThan(0);
    expect(diagonal.y).toBeLessThan(0);
    expect(diagonal.x).toBeCloseTo(diagonal.y);
  });

  it('pushes harder the closer the neighbour is', () => {
    const near = magnitude(separationSteering({ x: 0, y: 0 }, [{ x: 0.3, y: 0 }]));
    const mid = magnitude(separationSteering({ x: 0, y: 0 }, [{ x: 0.8, y: 0 }]));
    const far = magnitude(separationSteering({ x: 0, y: 0 }, [{ x: 1.3, y: 0 }]));
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
  });

  it('cancels out between symmetric neighbours', () => {
    const push = separationSteering({ x: 0, y: 0 }, [{ x: 0.5, y: 0 }, { x: -0.5, y: 0 }]);
    expect(push.x).toBeCloseTo(0);
    expect(push.y).toBeCloseTo(0);
  });

  it('caps the vector so a dense crowd cannot fling an actor', () => {
    const crowd = Array.from({ length: 50 }, () => ({ x: 0.2, y: 0 }));
    expect(magnitude(separationSteering({ x: 0, y: 0 }, crowd))).toBeLessThanOrEqual(1 + 1e-9);
    expect(magnitude(separationSteering({ x: 0, y: 0 }, crowd, { strength: 0.25 })))
      .toBeCloseTo(0.25);
  });

  it('separates perfectly stacked actors in different directions', () => {
    const a = separationSteering({ x: 5, y: 5, id: 'actor-a' }, [{ x: 5, y: 5, id: 'actor-b' }]);
    const b = separationSteering({ x: 5, y: 5, id: 'actor-b' }, [{ x: 5, y: 5, id: 'actor-a' }]);
    expect(magnitude(a)).toBeGreaterThan(0.5);
    expect(magnitude(b)).toBeGreaterThan(0.5);
    // Not the same escape direction, or they would move together, still stacked.
    expect(a).not.toEqual(b);
    // Deterministic: repeated calls agree (server/client prediction).
    expect(separationSteering({ x: 5, y: 5, id: 'actor-a' }, [{ x: 5, y: 5, id: 'actor-b' }]))
      .toEqual(a);
  });

  it('ignores itself in the neighbour list and non-finite positions', () => {
    expect(separationSteering(
      { x: 0, y: 0, id: 'me' },
      [{ x: 0, y: 0, id: 'me' }, { x: Number.NaN, y: 0 }, { x: 0, y: Number.POSITIVE_INFINITY }],
    )).toEqual({ x: 0, y: 0 });
  });

  it('honours a custom radius', () => {
    // Outside the default radius but inside a larger one.
    expect(separationSteering({ x: 0, y: 0 }, [{ x: 2, y: 0 }])).toEqual({ x: 0, y: 0 });
    expect(separationSteering({ x: 0, y: 0 }, [{ x: 2, y: 0 }], { radius: 3 }).x)
      .toBeLessThan(0);
  });

  it('is pure: inputs are not mutated', () => {
    const pos = { x: 1, y: 2, id: 'me' };
    const neighbors = [{ x: 1.4, y: 2, id: 'other' }];
    separationSteering(pos, neighbors);
    expect(pos).toEqual({ x: 1, y: 2, id: 'me' });
    expect(neighbors).toEqual([{ x: 1.4, y: 2, id: 'other' }]);
  });
});
