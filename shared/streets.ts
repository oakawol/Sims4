import { TOWN } from './world';
import type { Building, Point } from './types';

/** Connect entrances to a clear street approach, never through a neighbouring plot. */
export function entranceConnection(building: Building): Point | undefined {
  const from = building.door;
  const candidates = TOWN.roads.flatMap(road => road.points.slice(1).map((b, i) => {
    const a = road.points[i], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((from.x - a.x) * dx + (from.y - a.y) * dy) / (dx * dx + dy * dy)));
    return { x: a.x + dx * t, y: a.y + dy * t };
  })).sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
  return candidates.find(to => {
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) * 4);
    for (let i = 0; i <= steps; i++) {
      const x = from.x + (to.x - from.x) * i / steps, y = from.y + (to.y - from.y) * i / steps;
      if (TOWN.buildings.some(other => x > other.x - .5 && x < other.x + other.w + .5 && y > other.y - .5 && y < other.y + other.h + .5)) return false;
    }
    return true;
  });
}
