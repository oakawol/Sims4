import type { Point, Vehicle, WorldState } from './types';
import { building, STREET_PROPS, TOWN } from './world';
import { entranceConnection } from './streets';
import { isOpen, isRoadPoint } from './pathfinding';

export interface ParkingSpot extends Point {
  road: Point;
  facing: string;
  buildingId?: string;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function segmentDistance(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t);
}
const entrances = TOWN.buildings.map(b => ({ door: b.door, road: entranceConnection(b) })).filter(b => b.road);

/** Clearance includes the vehicle body, rather than checking only its centre. */
function bodyClear(point: Point): boolean {
  if (!isOpen('town', point.x, point.y) || point.x < 1.8 || point.y < 1.8 || point.x > TOWN.width - 1.8 || point.y > TOWN.height - 1.8) return false;
  if (TOWN.buildings.some(b => point.x > b.x - 1.6 && point.x < b.x + b.w + 1.6 && point.y > b.y - 1.6 && point.y < b.y + b.h + 1.6)) return false;
  if (TOWN.trees.some(tree => distance(tree, point) < 2)) return false;
  return !STREET_PROPS.some(p => point.x > p.x - 1.5 && point.x < p.x + (p.w || 1) + 1.5 && point.y > p.y - 1.5 && point.y < p.y + (p.h || 1) + 1.5);
}

/** Slow manoeuvring stays on a short, visible access strip to the road. */
export function parkingConnector(from: Point, to: Point): Point[] {
  if (!Number.isFinite(from.x + from.y + to.x + to.y) || distance(from, to) > 12) return [];
  const samples = Math.max(1, Math.ceil(distance(from, to) * 5));
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    if (!bodyClear({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t })) return [];
  }
  return [{ ...from }, { ...to }];
}

function onGrass(point: Point): boolean {
  return TOWN.roads.every(road => road.points.slice(1).every((end, i) => segmentDistance(point, road.points[i], end) >= road.width / 2 + 2.5));
}

let candidates: ParkingSpot[] | undefined;
/** Static geography is shared by all residents, so its expensive checks run once. */
function parkingCandidates(): ParkingSpot[] {
  if (candidates) return candidates;
  const result: ParkingSpot[] = [];
  for (const road of TOWN.roads) for (let i = 1; i < road.points.length; i++) {
    const start = road.points[i - 1], end = road.points[i], length = distance(start, end);
    const dx = (end.x - start.x) / length, dy = (end.y - start.y) / length;
    for (let along = 1.5; along < length - 1.5; along += 1.5) for (const side of [-1, 1]) {
      const point = { x: start.x + dx * along, y: start.y + dy * along };
      const offset = road.width / 2 + 2.6;
      const spot: ParkingSpot = { x: point.x - dy * side * offset, y: point.y + dx * side * offset,
        road: point, facing: Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up') };
      if (!bodyClear(spot) || !onGrass(spot)) continue;
      // Keep the footpath from the kerb to every front door open.
      if (entrances.some(entry => segmentDistance(spot, entry.door, entry.road!) < 2.65)) continue;
      if (!isRoadPoint(point) || !parkingConnector(point, spot).length) continue;
      result.push(spot);
    }
  }
  candidates = result;
  return result;
}

function unoccupied(state: WorldState, point: Point, vehicleId: string): boolean {
  return !state.vehicles.some(vehicle => {
    if (vehicle.id === vehicleId || vehicle.zone !== 'town') return false;
    const reserved = vehicle as Vehicle & { parkingTarget?: ParkingSpot };
    return (!vehicle.driver && distance(vehicle, point) < 3.1) || !!reserved.parkingTarget && distance(reserved.parkingTarget, point) < 3.1;
  });
}

/** Return a nearby free grass bay, reservable before the resident starts driving. */
export function chooseParkingSpot(state: WorldState, destination: string | Point, vehicleId: string): ParkingSpot | undefined {
  const address = typeof destination === 'string' ? building(destination) : undefined;
  if (typeof destination === 'string' && !address) return;
  const target = address?.door || destination as Point;
  const options = parkingCandidates().filter(spot => distance(spot, target) <= 28 && unoccupied(state, spot, vehicleId));
  options.sort((a, b) => distance(a, target) - distance(b, target) || a.x - b.x || a.y - b.y);
  const selected = options[0];
  return selected ? { ...selected, road: { ...selected.road }, ...(address ? { buildingId: address.id } : {}) } : undefined;
}

/**
 * Nearest free road point for an emergency vehicle. Prefers a point from which the
 * patient is reachable by a short clear connector, then the closest road point.
 * Returns undefined when the town has no usable nearby road, so callers can fall
 * back to the normal grass-bay selection.
 */
function roadFacing(road: { points: Point[] }, index: number): string {
  const a = road.points[Math.max(0, index - 1)];
  const b = road.points[Math.min(road.points.length - 1, index + 1)];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
}

/**
 * Roadside stopping point for a taxi when every grass parking bay near an
 * address is taken. A taxi only stops briefly, so it may use a clear point
 * on the road itself instead of failing the whole booking.
 */
export function chooseRoadsideStop(state: WorldState, target: string | Point, vehicleId: string): ParkingSpot | undefined {
  const address = typeof target === 'string' ? building(target) : undefined;
  const destination = address ? address.door : (target as Point);
  if (!destination) return undefined;
  const candidates: { spot: ParkingSpot; distance: number; approach: boolean }[] = [];
  for (const road of TOWN.roads) {
    for (let i = 0; i < road.points.length; i++) {
      const point = road.points[i];
      const d = distance(point, destination);
      if (d > 45) continue;
      if (!isOpen('town', point.x, point.y) || !unoccupied(state, point, vehicleId)) continue;
      if (TOWN.buildings.some((b) => distance(b.door, point) < 2.65)) continue;
      candidates.push({
        spot: { x: point.x, y: point.y, road: { ...point }, facing: roadFacing(road, i) },
        distance: d,
        approach: parkingConnector(point, destination).length > 0,
      });
    }
  }
  candidates.sort((a, b) => Number(b.approach) - Number(a.approach) || a.distance - b.distance);
  const selected = candidates[0];
  return selected ? { ...selected.spot, road: { ...selected.spot.road }, ...(address ? { buildingId: address.id } : {}) } : undefined;
}

export function chooseEmergencyStop(state: WorldState, target: string | Point, vehicleId: string): ParkingSpot | undefined {
  const address = typeof target === 'string' ? building(target) : undefined;
  const destination = address?.door || (target as Point);
  const candidates: { spot: ParkingSpot; distance: number; approach: boolean }[] = [];
  for (const road of TOWN.roads) {
    for (let i = 0; i < road.points.length; i++) { const point = road.points[i];
      const d = distance(point, destination);
      if (d > 16) continue;
      if (!isOpen('town', point.x, point.y) || !unoccupied(state, point, vehicleId)) continue;
      candidates.push({
        spot: { x: point.x, y: point.y, road: { ...point }, facing: roadFacing(road, i) },
        distance: d,
        approach: parkingConnector(point, destination).length > 0,
      });
    }
  }
  candidates.sort((a, b) => Number(b.approach) - Number(a.approach) || a.distance - b.distance);
  const selected = candidates[0];
  return selected ? { ...selected.spot, road: { ...selected.spot.road } } : undefined;
}

/** Migrate saved parked vehicles out of buildings/overlaps into free bays. */
export function migrateParking(state: WorldState): number {
  let moved = 0;
  for (const vehicle of state.vehicles) {
    if (vehicle.zone !== 'town' || vehicle.driver) continue;
    const overlapping = state.vehicles.some(v => v !== vehicle && v.zone === 'town' && distance(v, vehicle) < 2);
    const invalid = !bodyClear(vehicle) && !isRoadPoint(vehicle);
    if (vehicle.parkingTarget && distance(vehicle.parkingTarget, vehicle) > 3.1) delete vehicle.parkingTarget;
    if (!overlapping && !invalid) continue;
    const spot = chooseParkingSpot(state, vehicle, vehicle.id) ?? chooseRoadsideStop(state, vehicle, vehicle.id);
    if (spot) { vehicle.x = spot.x; vehicle.y = spot.y; vehicle.facing = spot.facing; delete vehicle.parkingTarget; moved++; }
  }
  return moved;
}
