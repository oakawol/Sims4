import { describe, expect, it } from 'vitest';
import { findPath, isOpen, standAt } from '../shared/pathfinding';
import type { Point } from '../shared/types';
import { STREET_PROPS, TOWN } from '../shared/world';
import { entrancePath } from '../shared/streets';
import { FENCE_POINT } from '../shared/underworld';

type Rectangle = Point & { w: number; h: number };
function segmentDistance(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function rectangleDistance(a: Point, b: Point, r: Rectangle) {
  // Clip the road segment against the plot before measuring edge clearance.
  let low = 0, high = 1;
  for (const [start, delta, min, max] of [[a.x, b.x - a.x, r.x, r.x + r.w], [a.y, b.y - a.y, r.y, r.y + r.h]]) {
    if (delta === 0) { if (start < min || start > max) { low = 2; break; } }
    else { const t1 = (min - start) / delta, t2 = (max - start) / delta; low = Math.max(low, Math.min(t1, t2)); high = Math.min(high, Math.max(t1, t2)); }
  }
  if (low <= high) return 0;
  const endpointDistance = (p: Point) => Math.hypot(Math.max(r.x - p.x, 0, p.x - r.x - r.w), Math.max(r.y - p.y, 0, p.y - r.y - r.h));
  return Math.min(endpointDistance(a), endpointDistance(b), ...[{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x, y: r.y + r.h }, { x: r.x + r.w, y: r.y + r.h }].map(p => segmentDistance(p, a, b)));
}
const segments = TOWN.roads.flatMap(road => road.points.slice(1).map((b, i) => ({ a: road.points[i], b, halfWidth: road.width / 2 })));

describe('town plots and usable interiors', () => {
  it('uses straight streets with right-angle junctions', () => {
    for (const road of TOWN.roads) for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1], b = road.points[i];
      expect(a.x === b.x || a.y === b.y, 'axis-aligned street').toBe(true);
      expect(a.x === b.x && a.y === b.y, 'nonzero street length').toBe(false);
    }
  });
  it('keeps every building and its apron clear of every road', () => {
    expect(TOWN.buildings).toHaveLength(70); // Phase 1 three-zone town
    for (const building of TOWN.buildings) {
      expect(building.x, building.id).toBeGreaterThan(0);
      expect(building.y, building.id).toBeGreaterThan(0);
      expect(building.x + building.w, building.id).toBeLessThan(TOWN.width);
      expect(building.y + building.h, building.id).toBeLessThan(TOWN.height);
      for (const road of segments) expect(rectangleDistance(road.a, road.b, building), `${building.id} road clearance`).toBeGreaterThanOrEqual(road.halfWidth + 1.5 - 1e-6);
      for (const other of TOWN.buildings) {
        if (building.id === other.id) continue;
        expect(building.x < other.x + other.w && building.x + building.w > other.x && building.y < other.y + other.h && building.y + building.h > other.y, `${building.id} overlaps ${other.id}`).toBe(false);
      }
      expect(isOpen('town', building.door.x, building.door.y), `${building.id} entrance`).toBe(true);
      const pavement = entrancePath(building);
      expect(pavement?.length, `${building.id} clear entrance pavement`).toBeGreaterThan(1);
      if (pavement) for (let i = 1; i < pavement.length; i++)
        for (const other of TOWN.buildings) expect(rectangleDistance(pavement[i - 1], pavement[i], other), `${building.id} pavement crosses ${other.id}`).toBeGreaterThanOrEqual(.49);
      expect(findPath('town', building.door, { x: 8, y: 27 }).length, `${building.id} route to street network`).toBeGreaterThan(0);
    }
  });

  it('keeps tree canopies and street furniture off the road', () => {
    expect(TOWN.trees.length).toBeGreaterThan(15);
    for (const tree of TOWN.trees) for (const road of segments) expect(segmentDistance(tree, road.a, road.b), 'tree canopy road clearance').toBeGreaterThanOrEqual(road.halfWidth + 2 - 1e-6);
    for (const prop of STREET_PROPS) for (const road of segments) expect(rectangleDistance(road.a, road.b, { ...prop, w: prop.w || 1, h: prop.h || 1 }), `${prop.id} road clearance`).toBeGreaterThanOrEqual(road.halfWidth + 1.5 - 1e-6);
  });

  it('gives every home a distinct arrangement and keeps all functional furniture reachable', () => {
    const signatures = new Set<string>();
    for (const building of TOWN.buildings) {
      const props = building.interior.props;
      expect(isOpen(building.id, building.interior.spawn.x, building.interior.spawn.y, props), `${building.id} spawn`).toBe(true);
      expect(findPath(building.id, building.interior.spawn, { x: 12, y: 16.8 }, props).length, `${building.id} exit`).toBeGreaterThan(0);
      if (['home', 'playerhome'].includes(building.kind)) {
        const signature = JSON.stringify(props.map(p => [p.kind, p.x, p.y, p.w, p.h]).sort());
        expect(signatures.has(signature), `${building.id} duplicates a home`).toBe(false);
        signatures.add(signature);
      }
      for (const prop of props.filter(p => !['door', 'wall', 'plant', 'cell'].includes(p.kind))) {
        const approach = standAt(building.id, { x: prop.x, y: prop.kind==='secretGate'?prop.y:prop.y + (prop.h || 1) + .3 }, props);
        // Dealer fixtures are reached through the hidden alley gate, separately
        // from the public clothing shop. All ordinary props use the front door.
        const origin=building.id==='tailor'&&['fence','secretGate'].includes(prop.kind)?FENCE_POINT:building.interior.spawn;
        expect(findPath(building.id, origin, approach, props).length, `${prop.id} approach`).toBeGreaterThan(0);
      }
    }
    expect(signatures.size).toBe(32); // 16 older homes + 14 family homes + 2 apartment blocks
  });
});
