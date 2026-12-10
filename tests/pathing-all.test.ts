import { describe, expect, it } from 'vitest';
import { escortFormationPoint, escortStepFactor } from '../shared/elections';
import { pedestrianAvoidance, searchSectorPoint } from '../shared/vehicle-traffic';
import { pickVisibleActivityLabels } from '../client/activity-labels';

describe('Z+ escort formation', () => {
  it('slots stay behind the Mayor relative to facing, left/right distinct', () => {
    const mayor = { x: 50, y: 50, facing: 'right' };
    const a = escortFormationPoint(mayor, 0), b = escortFormationPoint(mayor, 1);
    expect(a.x).toBeLessThan(50); expect(b.x).toBeLessThan(50);
    expect(Math.abs(a.y - b.y)).toBeGreaterThan(3);
    const up = escortFormationPoint({ x: 50, y: 50, facing: 'up' }, 0);
    expect(up.y).toBeGreaterThan(50); // behind = south when facing north
  });
  it('deadband holds still in slot, proportional approach outside', () => {
    expect(escortStepFactor(0.5)).toBe(0);
    expect(escortStepFactor(2)).toBeLessThan(escortStepFactor(10));
    expect(escortStepFactor(10)).toBe(1);
  });
  it('simulated approach settles without oscillation', () => {
    let pos = { x: 40, y: 50 }; const slot = escortFormationPoint({ x: 50, y: 50, facing: 'right' }, 0);
    let flips = 0, prev = 0;
    for (let t = 0; t < 200; t++) {
      const d = Math.hypot(slot.x - pos.x, slot.y - pos.y);
      const step = Math.min(d, 0.5 * escortStepFactor(d));
      if (step > 0) { const dir = Math.sign(slot.x - pos.x); if (prev && dir !== prev) flips++; prev = dir;
        pos = { x: pos.x + (slot.x - pos.x) / d * step, y: pos.y + (slot.y - pos.y) / d * step }; }
    }
    expect(flips).toBe(0);
    expect(Math.hypot(slot.x - pos.x, slot.y - pos.y)).toBeLessThan(1.2);
  });
});

describe('pedestrian avoidance', () => {
  it('scooter brakes hard for player dead ahead', () => {
    const r = pedestrianAvoidance({ x: 0, y: 0 }, 1, 0, [{ id: 'player', x: 1.4, y: 0.1 }]);
    expect(r.speedFactor).toBe(0); expect(r.blockerId).toBe('player');
  });
  it('slows and steers away at distance, ignores people behind/beside', () => {
    const near = pedestrianAvoidance({ x: 0, y: 0 }, 1, 0, [{ id: 'p', x: 3, y: 0.4 }]);
    expect(near.speedFactor).toBeLessThan(1); expect(near.dirY).toBeLessThan(0);
    const behind = pedestrianAvoidance({ x: 0, y: 0 }, 1, 0, [{ id: 'p', x: -2, y: 0 }]);
    expect(behind.speedFactor).toBe(1); expect(behind.blockerId).toBeUndefined();
  });
});

describe('police search sectors', () => {
  it('stable per officer regardless of team size, expands with dwell', () => {
    const known = { x: 60, y: 60 };
    expect(searchSectorPoint(known, 'officer_3', 2)).toEqual(searchSectorPoint(known, 'officer_3', 5));
    const later = searchSectorPoint(known, 'officer_3', 30);
    expect(Math.hypot(later.x - 60, later.y - 60)).toBeGreaterThan(4);
    const other = searchSectorPoint(known, 'officer_7', 2);
    expect(other).not.toEqual(searchSectorPoint(known, 'officer_3', 2));
  });
});

describe('activity label declutter', () => {
  it('overlapping crowd boxes are skipped, selected always shows', () => {
    const cands = Array.from({ length: 8 }, (_, i) => ({
      id: `n${i}`, changedAt: 100 - i, distance: i, x: 100 + i * 6, y: 100, width: 160,
      selected: i === 7,
    }));
    const picked = pickVisibleActivityLabels(cands);
    expect(picked.size).toBeLessThanOrEqual(3);
    expect(picked.has('n7')).toBe(true);
  });
});
