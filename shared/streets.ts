import { TOWN } from './world';
import type { Building, Point } from './types';

const clearOfPlots = (x: number, y: number) =>
  !TOWN.buildings.some(other => x > other.x - .5 && x < other.x + other.w + .5 && y > other.y - .5 && y < other.y + other.h + .5);
const segmentClear = (from: Point, to: Point) => {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) * 4));
  for (let i = 0; i <= steps; i++)
    if (!clearOfPlots(from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps)) return false;
  return true;
};
const onRoad = (x: number, y: number) => TOWN.roads.some(road => road.points.slice(1).some((b, i) => {
  const a = road.points[i], dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy) <= .6;
}));

/** Paved approach from a door to the street, never through a neighbouring
 *  plot. Most doors face a street directly; where another plot sits in
 *  front (the bank, with the petrol pump below it) the pavement turns the
 *  corner along the clear corridor instead of crossing that plot. */
const pathCache = new Map<string, Point[] | undefined>();
export function entrancePath(building: Building): Point[] | undefined {
  if (pathCache.has(building.id)) return pathCache.get(building.id);
  const from = building.door;
  const candidates = TOWN.roads.flatMap(road => road.points.slice(1).map((b, i) => {
    const a = road.points[i], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((from.x - a.x) * dx + (from.y - a.y) * dy) / (dx * dx + dy * dy)));
    return { x: a.x + dx * t, y: a.y + dy * t };
  })).sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
  const straight = candidates.find(to => segmentClear(from, to));
  let path: Point[] | undefined = straight ? [{ ...from }, straight] : undefined;
  if (!path) {
    // Grid search around the plots to the nearest street cell.
    const key = (x: number, y: number) => y * 256 + x;
    const start = { x: Math.round(from.x), y: Math.round(from.y) };
    const previous = new Map<number, Point>();
    const queue: Point[] = [start];
    const seen = new Set([key(start.x, start.y)]);
    let goal: Point | undefined;
    while (queue.length && !goal) {
      const cur = queue.shift()!;
      if ((cur.x !== start.x || cur.y !== start.y) && onRoad(cur.x, cur.y)) { goal = cur; break; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const next = { x: cur.x + dx, y: cur.y + dy };
        if (next.x < 1 || next.y < 1 || next.x >= TOWN.width || next.y >= TOWN.height) continue;
        if (seen.has(key(next.x, next.y)) || !clearOfPlots(next.x, next.y)) continue;
        seen.add(key(next.x, next.y));
        previous.set(key(next.x, next.y), cur);
        queue.push(next);
      }
    }
    if (goal) {
      const nodes: Point[] = [];
      let node: Point | undefined = goal;
      while (node && (node.x !== start.x || node.y !== start.y)) { nodes.push(node); node = previous.get(key(node.x, node.y)); }
      nodes.reverse();
      // Keep only the corners so the pavement is a few straight runs.
      const corners = nodes.filter((point, i) => {
        const prev = i ? nodes[i - 1] : start, next = nodes[i + 1];
        return !next || Math.sign(point.x - prev.x) !== Math.sign(next.x - point.x)
          || Math.sign(point.y - prev.y) !== Math.sign(next.y - point.y);
      });
      path = [{ ...from }, ...corners];
    }
  }
  pathCache.set(building.id, path);
  return path;
}

/** The street point an entrance pavement reaches. */
export function entranceConnection(building: Building): Point | undefined {
  const path = entrancePath(building);
  return path?.[path.length - 1];
}
