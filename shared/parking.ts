import type { Point, Vehicle, WorldState } from './types';
import { building, STREET_PROPS, TOWN } from './world';
import { entranceConnection } from './streets';
import { isOpen, isRoadPoint } from './pathfinding';
import { activeTheftCase, hasVehiclePermission } from './vehicle-theft';

export interface ParkingSpot extends Point {
  road: Point;
  facing: string;
  buildingId?: string;
  ownerId?: string;
  parkedAt?: number;
  /** Brief kerbside/emergency stop on the carriageway. Never a parking bay:
   *  no bay is drawn for it and idle vehicles are migrated out of it. */
  temporary?: boolean;
  parkedBy?: string;
  manual?: boolean;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Painted bay footprint in tiles, sized to the vehicle sprite it holds.
 * Two-wheelers park upright (see vehicleAngle), so their bay stays narrow
 * and vertical whatever the recorded facing; other vehicles turn with it.
 */
export interface ParkingBayVisual { width: number; length: number; horizontal: boolean }
const BAY_SIZES: Record<string, { width: number; length: number }> = {
  scooter: { width: .95, length: 2.55 },
  motorcycle: { width: 1.05, length: 2.65 },
  auto: { width: 1.45, length: 2.75 },
  hatchback: { width: 1.5, length: 2.5 },
  car: { width: 1.65, length: 2.85 },
  sedan: { width: 1.65, length: 2.85 },
  police: { width: 1.65, length: 2.85 },
  sports: { width: 1.65, length: 2.85 },
  muscle: { width: 1.7, length: 2.9 },
  supercar: { width: 1.75, length: 2.9 },
  taxi: { width: 1.65, length: 2.85 },
  suv: { width: 1.85, length: 3 },
  pickup: { width: 1.85, length: 3 },
  van: { width: 1.9, length: 3.1 },
  ambulance: { width: 1.95, length: 3.15 },
  fireengine: { width: 1.95, length: 3.15 },
  truck: { width: 1.95, length: 3.15 },
};
export function parkingBayVisual(kind: string, facing: string): ParkingBayVisual {
  const normalized = kind === 'bike' ? 'motorcycle' : kind === 'fire' ? 'fireengine' : kind;
  const size = BAY_SIZES[normalized] || BAY_SIZES.car;
  const twoWheeler = normalized === 'scooter' || normalized === 'motorcycle';
  return { ...size, horizontal: !twoWheeler && (facing === 'left' || facing === 'right') };
}

/**
 * Nose-in bays on the apron south of Rajwada Police Station, one per patrol
 * car. Centres are 3.2 tiles apart (a car sprite is ~1.7 tiles wide), with
 * the station door walkway kept clear between the middle pair. The fleet
 * used to spawn 2 tiles apart in a row, so the cars overlapped.
 */
export const POLICE_PARKING_BAYS: (Point & { facing: string })[] =
  [140.7, 143.9, 147.1, 154.3, 157.5, 160.7].map(x => ({ x, y: 24.2, facing: 'up' }));

/** Home bays for service fleets: idle ambulances/fire engines live here,
 *  never abandoned where the last call ended. All off-road apron bays. */
export const SERVICE_HOME_BAYS: Record<string, ParkingSpot[]> = {
  // Ambulances park in side bays east of the hospital (x=94.5, beside
  // the building), never on the south apron in front of the entrance
  // (door 83.5,22.8) — the doorway walkway stays clear for patients.
  hospital: [13, 16.8, 20.6].map(y => ({ x: 94.5, y, road: { x: 102, y }, facing: 'down', buildingId: 'hospital' })),
  firestation: [112, 108, 120].map(x => ({ x, y: 24.2, road: { x, y: 28 }, facing: 'right', buildingId: 'firestation' })),
  police: POLICE_PARKING_BAYS.map(bay => ({ ...bay, road: { x: bay.x, y: 28 }, buildingId: 'police' })), // carriageway centre south of the apron; y+3 was off-road, so drive-home paths failed and cars were abandoned
  cleaner: [{ x: 211, y: 168, road: { x: 211, y: 172 }, facing: 'right', buildingId: 'cleaner' }],
  // Mayor House driveway bays (door 155.5,46.8): registered marked bays so
  // idle Z+ SUVs are never migrated away or left on grass; their road
  // anchor is the y=50 avenue due south, reached by the driveway strip.
  mayor_house: [152.8, 158.2].map(x => ({ x, y: 48, road: { x, y: 52 }, facing: 'down', buildingId: 'mayor_house' })),
  // Aangan delivery overflow bay on the cafe block's south-east apron:
  // the 15-scooter fleet fills every roadside candidate bay.
  cafe: [{ x: 160, y: 69.5, road: { x: 170, y: 69.5 }, facing: 'right', buildingId: 'cafe' }],
  // School bus parks on the school apron between runs.
  school: [{ x: 19.5, y: 93, road: { x: 19.5, y: 102 }, facing: 'down', buildingId: 'school' }],
};
export function serviceHomeBuilding(vehicle: Vehicle): string | undefined {
  if (vehicle.kind === 'ambulance') return 'hospital';
  if (vehicle.kind === 'fireengine') return 'firestation';
  if (vehicle.kind === 'police') return 'police';
  if (vehicle.id === 'safai-vehicle') return 'cleaner';
  if (vehicle.kind === 'school_bus') return 'school';
  if (vehicle.id === 'mayor_suv_1' || vehicle.id === 'mayor_suv_2') return 'mayor_house';
  return undefined;
}
function segmentDistance(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t);
}
const entrances = TOWN.buildings.map(b => ({ door: b.door, road: entranceConnection(b) })).filter(b => b.road);

/** Full carriageway test (isRoadPoint shrinks the road for driving bodies,
 *  which let bay rectangles spill onto the road edge). */
const roadSegments = TOWN.roads.flatMap(road => road.points.slice(1).map((end, i) => {
  const start = road.points[i], half = road.width / 2 + 1e-6;
  return { start, end, half,
    minX: Math.min(start.x, end.x) - half, maxX: Math.max(start.x, end.x) + half,
    minY: Math.min(start.y, end.y) - half, maxY: Math.max(start.y, end.y) + half };
}));
export function isRoadTile(point: Point): boolean {
  return roadSegments.some(segment =>
    point.x >= segment.minX && point.x <= segment.maxX
    && point.y >= segment.minY && point.y <= segment.maxY
    && segmentDistance(point, segment.start, segment.end) <= segment.half);
}
/** Vehicle footprint corners/edges for a bay facing. */
function footprintPoints(spot: Point & { facing: string }): Point[] {
  const alongRoad = spot.facing === 'left' || spot.facing === 'right';
  const hl = 1.65, hw = 1.05, points: Point[] = [];
  for (const a of [-hl, -hl / 2, 0, hl / 2, hl]) for (const b of [-hw, 0, hw])
    points.push(alongRoad ? { x: spot.x + a, y: spot.y + b } : { x: spot.x + b, y: spot.y + a });
  return points;
}
/** A bay is valid only when the whole vehicle body sits off every road
 *  (including intersections/crossings), clear of buildings and door paths. */
export function isValidParkingBay(spot: Point & { facing: string }): boolean {
  if (!Number.isFinite(spot.x + spot.y)) return false;
  const points = footprintPoints(spot);
  if (points.some(point => isRoadTile(point) || !isOpen('town', point.x, point.y))) return false;
  if (TOWN.buildings.some(b => points.some(point =>
    point.x > b.x - .15 && point.x < b.x + b.w + .15 && point.y > b.y - .15 && point.y < b.y + b.h + .15))) return false;
  if (entrances.some(entry => segmentDistance(spot, entry.door, entry.road!) < 2.2)) return false;
  if (TOWN.trees.some(tree => distance(tree, spot) < 1.9)) return false;
  return !STREET_PROPS.some(prop => points.some(point =>
    point.x > prop.x - .4 && point.x < prop.x + (prop.w || 1) + .4 && point.y > prop.y - .4 && point.y < prop.y + (prop.h || 1) + .4));
}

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
    const point = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    // Manoeuvring crosses the kerb/apron: only buildings and town bounds
    // block it, not the wide clearance a parked body needs.
    if (!isOpen('town', point.x, point.y)) return [];
    if (TOWN.buildings.some(b => point.x > b.x - .6 && point.x < b.x + b.w + .6 && point.y > b.y - .6 && point.y < b.y + b.h + .6)) return [];
  }
  return [{ ...from }, { ...to }];
}

let candidates: ParkingSpot[] | undefined;
/** Static geography is shared by all residents, so its expensive checks run once.
 *  Bays sit in marked rows beside the carriageway: a kerbside row just clear
 *  of the road edge plus deeper apron rows. Every candidate's whole body is
 *  validated off-road (intersections included), clear of buildings and door
 *  paths, so no bay can ever be drawn on a road tile. */
function parkingCandidates(): ParkingSpot[] {
  if (candidates) return candidates;
  const result: ParkingSpot[] = [];
  for (const road of TOWN.roads) for (let i = 1; i < road.points.length; i++) {
    const start = road.points[i - 1], end = road.points[i], length = distance(start, end);
    const dx = (end.x - start.x) / length, dy = (end.y - start.y) / length;
    for (let along = 2; along < length - 2; along += 1.5) for (const side of [-1, 1])
      for (const clearance of [1.2, 2.6]) {
        const point = { x: start.x + dx * along, y: start.y + dy * along };
        const offset = road.width / 2 + clearance;
        const spot: ParkingSpot = { x: point.x - dy * side * offset, y: point.y + dx * side * offset,
          road: point, facing: Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up') };
        if (!isValidParkingBay(spot)) continue;
        if (!TOWN.buildings.some(b => distance(b.door, spot) <= 17)) continue;
        if (!isRoadPoint(point) || !parkingConnector(point, spot).length) continue;
        // The whole vehicle body must stay clear while manoeuvring in,
        // not just once parked (dense Phase 1 plots squeeze some bays).
        const alongRoad = spot.facing === 'left' || spot.facing === 'right';
        const corners = alongRoad
          ? [[-1.65, -1.05], [-1.65, 1.05], [1.65, -1.05], [1.65, 1.05]]
          : [[-1.05, -1.65], [-1.05, 1.65], [1.05, -1.65], [1.05, 1.65]];
        let bodyClear = true;
        for (let i = 0; i <= 20 && bodyClear; i++) {
          const t = i / 20, cx = point.x + (spot.x - point.x) * t, cy = point.y + (spot.y - point.y) * t;
          if (corners.some(([ox, oy]) => !isOpen('town', cx + ox, cy + oy))) bodyClear = false;
        }
        if (!bodyClear) continue;
        result.push(spot);
      }
  }
  candidates = result;
  return result;
}
/** Every marked bay in town (audit surface): general rows + service homes. */
export function allMarkedParkingBays(): ParkingSpot[] {
  const seen = new Set<string>(), result: ParkingSpot[] = [];
  for (const spot of [...parkingCandidates(), ...Object.values(SERVICE_HOME_BAYS).flat()]) {
    const key = `${spot.x},${spot.y}`;
    if (seen.has(key)) continue;
    seen.add(key); result.push({ ...spot, road: { ...spot.road } });
  }
  return result;
}

function unoccupied(state: WorldState, point: Point, vehicleId: string): boolean {
  return !state.vehicles.some(vehicle => {
    if (vehicle.id === vehicleId || vehicle.zone !== 'town') return false;
    const reserved = vehicle as Vehicle & { parkingTarget?: ParkingSpot };
    return (!vehicle.driver && distance(vehicle, point) < 3.1) || !!reserved.parkingTarget && distance(reserved.parkingTarget, point) < 3.1;
  });
}
/** Occupied/reserved points once, instead of rescanning every vehicle per candidate. */
function occupiedPoints(state: WorldState, vehicleId: string): Point[] {
  const points: Point[] = [];
  for (const vehicle of state.vehicles) {
    if (vehicle.id === vehicleId || vehicle.zone !== 'town') continue;
    if (!vehicle.driver) points.push(vehicle);
    const reserved = vehicle as Vehicle & { parkingTarget?: ParkingSpot };
    if (reserved.parkingTarget) points.push(reserved.parkingTarget);
  }
  return points;
}
const clearOf = (points: Point[], point: Point, clearance = 3.1) =>
  !points.some(p => Math.abs(p.x - point.x) < clearance && Math.abs(p.y - point.y) < clearance && distance(p, point) < clearance);

/** Businesses whose vehicles get a dedicated lot on their own block. */
export const BUSINESS_LOT_IDS = ['cafe','garage','grocer','poha','sarafa','bar','pub','nightclub','gunshop','showroom','pharmacy','pharmacy2','supermart','tailor','office','indoregram_hq','dilse_labs','indore_maps_hq','east_taxi_bay','dominos','wendys','bank','petrol','utility','cleaner','road_depot','hospital','firestation','police','community_aid','election_bhavan','multiplex','school','college'];
const lotCache = new Map<string, ParkingSpot[]>();
/** Dedicated neat bays for one business: marked candidates on its block,
 *  spaced so vehicles never overlap, nearest the door first. */
export const BUSINESS_LOT_SIZE = 8;
/** Lots sized to the fleet that must live there: the cafe's 15 delivery
 *  scooters and Patel Motors' 2 vans + 6 city taxis never fitted the
 *  generic 8-bay lot, so migration left the overflow scattered across
 *  the road on neighbouring blocks. Only the first BUSINESS_LOT_SIZE
 *  bays are painted permanently; overflow bays are drawn only while a
 *  vehicle is parked in them (see scene parking-bay layer). */
export const BUSINESS_LOT_CAPACITY: Record<string, number> = { cafe: 16, garage: 10, office: 12, indoregram_hq: 12, dilse_labs: 12, indore_maps_hq: 12, east_taxi_bay: 12, supermart: 10 };
export function businessParkingLot(buildingId: string): ParkingSpot[] {
  const hit = lotCache.get(buildingId); if (hit) return hit.map(s => ({ ...s, road: { ...s.road } }));
  const home = building(buildingId); if (!home) return [];
  const service = SERVICE_HOME_BAYS[buildingId] || [];
  // Small permanent lot on the building's OWN block only: bays across a
  // carriageway from the door belong to the opposite block, so a lot
  // never scatters painted boxes over the neighbours' grass.
  const ownBlock = (spot: Point) => {
    for (let i = 1; i < 12; i++) {
      const t = i / 12;
      if (isRoadTile({ x: home.door.x + (spot.x - home.door.x) * t, y: home.door.y + (spot.y - home.door.y) * t })) return false;
    }
    return true;
  };
  const capacity = Math.max(BUSINESS_LOT_SIZE, service.length, BUSINESS_LOT_CAPACITY[buildingId] || 0);
  // Fleet-sized lots search a little farther along their own block for
  // enough spaced bays; ordinary lots keep the tight 18-tile radius.
  const radius = capacity >= 16 ? 27 : capacity > BUSINESS_LOT_SIZE ? 22 : 18;
  const near = parkingCandidates()
    .filter(s => distance(s, home.door) <= radius && ownBlock(s))
    .sort((a, b) => distance(a, home.door) - distance(b, home.door) || a.x - b.x || a.y - b.y);
  const lot: ParkingSpot[] = [...service];
  for (const spot of near) {
    if (lot.length >= capacity) break;
    if (lot.some(s => distance(s, spot) < 3.2)) continue;
    lot.push({ ...spot, buildingId });
  }
  lotCache.set(buildingId, lot);
  return lot.map(s => ({ ...s, road: { ...s.road } }));
}
export function businessLotBuilding(vehicle: Vehicle): string | undefined {
  if (!vehicle.companyId) return undefined;
  const id = vehicle.companyId === 'taxi' ? 'garage' : vehicle.companyId;
  return BUSINESS_LOT_IDS.includes(id) ? id : undefined;
}
export function vehicleInBusinessLot(vehicle: Vehicle): boolean {
  const id = businessLotBuilding(vehicle); if (!id) return false;
  return businessParkingLot(id).some(bay => distance(bay, vehicle) <= .8);
}
export function chooseBusinessParkingSpot(state: WorldState, buildingId: string, vehicleId: string, clearance = 3.1): ParkingSpot | undefined {
  const occupied = occupiedPoints(state, vehicleId);
  const bay = businessParkingLot(buildingId).find(s => clearOf(occupied, s, clearance));
  return bay ? { ...bay, road: { ...bay.road } } : undefined;
}

const reservedLotKeyCache = new Map<string, Set<string>>();
function reservedLotKeySet(lotId: string | undefined, addressId: string | undefined): Set<string> {
  const cacheKey = `${lotId || ''}|${addressId || ''}`;
  let keys = reservedLotKeyCache.get(cacheKey);
  if (!keys) {
    keys = new Set(BUSINESS_LOT_IDS.filter(id => id !== lotId && id !== addressId)
      .flatMap(id => businessParkingLot(id).map(s => `${s.x},${s.y}`)));
    reservedLotKeyCache.set(cacheKey, keys);
  }
  return keys;
}
const candidatesByBuildingCache = new Map<string, ParkingSpot[]>();
function candidatesByBuilding(buildingId: string, door: Point): ParkingSpot[] {
  let sorted = candidatesByBuildingCache.get(buildingId);
  if (!sorted) {
    sorted = [...parkingCandidates()]
      .sort((a, b) => distance(a, door) - distance(b, door) || a.x - b.x || a.y - b.y);
    candidatesByBuildingCache.set(buildingId, sorted);
  }
  return sorted;
}

/** Return a nearby free grass bay, reservable before the resident starts driving. */
export function chooseParkingSpot(state: WorldState, destination: string | Point, vehicleId: string, maxDistance = 28, clearance = 3.1): ParkingSpot | undefined {
  const address = typeof destination === 'string' ? building(destination) : undefined;
  if (typeof destination === 'string' && !address) return;
  const target = address?.door || destination as Point;
  const own = state.vehicles.find(v => v.id === vehicleId);
  const lotId = own ? businessLotBuilding(own) : undefined;
  // Business/govt blocks have one small permanent lot and everybody
  // headed there (staff, visitors, company fleet) parks in it first.
  // Homes have no lot: a bay marking there exists only while a vehicle
  // is parked in it. Overflow (lot full) falls through to nearby bays.
  if (address && BUSINESS_LOT_IDS.includes(address.id)) {
    const lotSpot = chooseBusinessParkingSpot(state, address.id, vehicleId, clearance);
    if (lotSpot) return lotSpot;
  }
  // Nearest free bay (same ordering/tie-breaks as sorting every
  // candidate). Candidates are pre-sorted per building door and the
  // reserved-lot key set is cached: rebuilding both on every journey
  // decision was a top tick cost at 450 residents.
  let selected: ParkingSpot | undefined, best = Infinity;
  const occupied = occupiedPoints(state, vehicleId);
  const reservedLotKeys = reservedLotKeySet(lotId, address?.id);
  for (const spot of address ? candidatesByBuilding(address.id, address.door) : parkingCandidates()) {
    if (reservedLotKeys.has(`${spot.x},${spot.y}`)) continue;
    const d = distance(spot, target);
    if (address && (d > maxDistance || d > best)) break; // pre-sorted by distance
    if (d > maxDistance || d > best) continue;
    if (d === best && selected && (spot.x > selected.x || spot.x === selected.x && spot.y >= selected.y)) continue;
    if (!clearOf(occupied, spot, clearance)) continue;
    selected = spot; best = d;
  }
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
let roadsidePoints: (Point & { facing: string })[] | undefined;
function staticRoadsidePoints(): (Point & { facing: string })[] {
  if (roadsidePoints) return roadsidePoints;
  const result: (Point & { facing: string })[] = [];
  for (const road of TOWN.roads) {
    for (let i = 0; i < road.points.length; i++) {
      const points = [road.points[i]];
      const next = road.points[i + 1];
      if (next) for (let s = 2; s < distance(road.points[i], next); s += 2) {
        const f = s / distance(road.points[i], next);
        points.push({ x: road.points[i].x + (next.x - road.points[i].x) * f, y: road.points[i].y + (next.y - road.points[i].y) * f });
      }
      for (const point of points) {
        if (!isOpen('town', point.x, point.y)) continue;
        if (TOWN.buildings.some((b) => distance(b.door, point) < 2.65)) continue;
        result.push({ x: point.x, y: point.y, facing: roadFacing(road, i) });
      }
    }
  }
  roadsidePoints = result;
  return result;
}
export function chooseRoadsideStop(state: WorldState, target: string | Point, vehicleId: string, clearance = 3.1): ParkingSpot | undefined {
  const address = typeof target === 'string' ? building(target) : undefined;
  const destination = address ? address.door : (target as Point);
  if (!destination) return undefined;
  // Nearest point wins; the approach connector only breaks exact ties, so
  // it is only computed for tied candidates instead of every road point.
  const occupied = occupiedPoints(state, vehicleId);
  let best = Infinity;
  let tied: (Point & { facing: string })[] = [];
  for (const point of staticRoadsidePoints()) {
    const d = distance(point, destination);
    if (d > 45 || d > best || occupied.some(o=>Math.abs(o.x-point.x)<clearance&&Math.abs(o.y-point.y)<clearance&&distance(o,point)<clearance)) continue;
    if (d < best) { best = d; tied = [point]; } else tied.push(point);
  }
  const selected = tied.find(p => parkingConnector(p, destination).length > 0) || tied[0];
  return selected ? { x: selected.x, y: selected.y, road: { x: selected.x, y: selected.y },
    facing: selected.facing, temporary: true, ...(address ? { buildingId: address.id } : {}) } : undefined;
}

/** Free home bay for an idle service vehicle, reservable via parkingTarget. */
export function chooseServiceHomeBay(state: WorldState, vehicle: Vehicle): ParkingSpot | undefined {
  const home = serviceHomeBuilding(vehicle);
  if (!home) return undefined;
  const occupied = occupiedPoints(state, vehicle.id);
  const bay = SERVICE_HOME_BAYS[home].find(spot => clearOf(occupied, spot));
  return bay ? { ...bay, road: { ...bay.road } } : chooseParkingSpot(state, home, vehicle.id, 45);
}
export function vehicleInServiceHomeBay(vehicle: Vehicle): boolean {
  const home = serviceHomeBuilding(vehicle);
  return !!home && SERVICE_HOME_BAYS[home].some(bay => distance(bay, vehicle) <= .8);
}

export function chooseEmergencyStop(state: WorldState, target: string | Point, vehicleId: string): ParkingSpot | undefined {
  const address = typeof target === 'string' ? building(target) : undefined;
  const destination = address?.door || (target as Point);
  if (!destination) return undefined;
  // Hospital drop-off ends in an ambulance home bay, not on the apron/road.
  const vehicle = state.vehicles.find(v => v.id === vehicleId);
  if (address?.id === 'hospital' && vehicle?.kind === 'ambulance') {
    const home = chooseServiceHomeBay(state, vehicle);
    if (home) return home;
  }
  // Active call: nearest proper off-road bay to the patient first. Only
  // when every bay nearby is taken may the crew use a brief temporary
  // kerbside stop (marked temporary, no bay drawn, never left idle there).
  const bay = chooseParkingSpot(state, target, vehicleId, 20);
  if (bay) return bay;
  const roadside = chooseRoadsideStop(state, target, vehicleId);
  return roadside && distance(roadside, destination) <= 20 ? roadside : undefined;
}

const markedBayCache = new Map<string, ParkingSpot | undefined>();
/** The marked bay a point sits in, if any (roadside bays + police bays). */
export function markedParkingBay(point: Point): ParkingSpot | undefined {
  // Geography is static and parked vehicles sit still for hours, while
  // this is asked on every NPC think; cache by exact position.
  const key = `${point.x},${point.y}`;
  if (markedBayCache.has(key)) {
    const hit = markedBayCache.get(key);
    return hit ? { ...hit, road: { ...hit.road } } : undefined;
  }
  const service = Object.values(SERVICE_HOME_BAYS).flat().find(bay => distance(bay, point) <= .8);
  const found = service || parkingCandidates().find(spot => distance(spot, point) <= .8);
  const bay = found && isValidParkingBay(found) ? found : undefined;
  const result = bay ? { ...bay, road: { ...bay.road } } : undefined;
  if (markedBayCache.size > 4096) markedBayCache.clear();
  markedBayCache.set(key, result);
  return result ? { ...result, road: { ...result.road } } : undefined;
}

/** True when an idle vehicle is sitting in a proper marked bay, not in the
 *  middle of the road or abandoned on a lawn. */
export function vehicleInMarkedBay(vehicle: Vehicle): boolean {
  return vehicle.zone === 'town' && !!markedParkingBay(vehicle);
}

/**
 * Record where a vehicle was parked — on the vehicle and in its owner's
 * memory — so the owner walks back to that exact vehicle and heading.
 * Persisted in the save; never respawns the vehicle beside the owner.
 */
export function rememberParkedVehicle(state: WorldState, vehicle: Vehicle, spot?: ParkingSpot, parkedBy?: string): void {
  const ownerId = vehicle.ownerId || vehicle.assignedTo;
  const parked: ParkingSpot = spot
    ? { ...spot, road: { ...spot.road } }
    : vehicle.parking && distance(vehicle, vehicle.parking) < 2
      ? { ...vehicle.parking, road: { ...vehicle.parking.road } }
      : { x: vehicle.x, y: vehicle.y, road: { x: vehicle.x, y: vehicle.y }, facing: vehicle.facing };
  // A stop outside a marked bay (player parked on the road, brief kerbside
  // delivery/emergency stop) is remembered for retrieval but is NOT a bay.
  if (!markedParkingBay(parked)) parked.temporary = true; else delete parked.temporary;
  // A deliberate park (player/NPC left it here, grass included) is manual:
  // migration and owner-retrieval must never make it vanish or move it.
  if (parkedBy) { parked.parkedBy = parkedBy; parked.manual = true; }
  else if (spot && !spot.manual) { delete parked.parkedBy; delete parked.manual; }
  // Never write ownerId: undefined into the save; a reload re-remembering
  // the same bay must reproduce the exact same parking record.
  if (ownerId) parked.ownerId = ownerId; else delete parked.ownerId;
  // Re-remembering the same spot on load must not rewrite the save.
  const unchanged = vehicle.parking && vehicle.parking.x === parked.x
    && vehicle.parking.y === parked.y && vehicle.parking.facing === parked.facing;
  parked.parkedAt = unchanged ? vehicle.parking!.parkedAt ?? state.minutes : state.minutes;
  vehicle.parking = parked;
  vehicle.facing = parked.facing;
  const owner = ownerId && vehicle.companyId !== 'taxi'
    ? state.npcs[ownerId] || state.players[ownerId] : undefined;
  // Only the owner (or family/borrower with permission) updates the owner's
  // memory. A thief parking elsewhere must not rewrite where the owner
  // remembers leaving it — that spot is how they discover the theft.
  const parker = parkedBy ? state.npcs[parkedBy] || state.players[parkedBy] : undefined;
  if (owner && (!parkedBy || parkedBy === ownerId || (parker && hasVehiclePermission(state, parker, vehicle)))) {
    const memory = owner.parkedVehicle;
    const sameMemory = memory?.vehicleId === vehicle.id && memory.x === vehicle.x && memory.y === vehicle.y;
    owner.parkedVehicle = { vehicleId: vehicle.id, x: vehicle.x, y: vehicle.y,
      facing: vehicle.facing, buildingId: parked.buildingId,
      at: sameMemory ? memory!.at ?? state.minutes : state.minutes };
  }
}

/** Forget the parked memory once the owner is driving the vehicle again. */
export function forgetParkedVehicle(state: WorldState, vehicle: Vehicle, driverId?: string): void {
  const ownerId = vehicle.ownerId || vehicle.assignedTo;
  const owner = ownerId ? state.npcs[ownerId] || state.players[ownerId] : undefined;
  const driver = driverId ? state.npcs[driverId] || state.players[driverId] : undefined;
  // A thief taking the vehicle does not erase the owner's memory of where
  // they parked it; only owner/family/borrower driving clears it.
  if (owner?.parkedVehicle?.vehicleId === vehicle.id
    && (!driverId || driverId === ownerId || (driver && hasVehiclePermission(state, driver, vehicle))))
    delete owner.parkedVehicle;
  delete vehicle.parking;
}

/**
 * Migrate saved idle vehicles into marked bays. Zero exceptions for road
 * parking: an idle vehicle on a road/intersection tile, blocking a door
 * path, overlapping another vehicle, or sitting on random grass moves once
 * on load to a free marked bay (service fleets to their home bays first,
 * everyone else near home/work/company, overflow to the nearest lot in
 * town). Only vehicles being driven and
 * a player's vehicle already in a proper bay keep their exact place.
 */
export function migrateParking(state: WorldState): number {
  let moved = 0;
  // Service fleets first so ambulances/fire/police reclaim their home bays
  // before general traffic fills the apron, then business fleets so a
  // cafe scooter/taxi claims its own lot before a visitor's car does.
  const rank = (v: Vehicle) => serviceHomeBuilding(v) ? 0 : businessLotBuilding(v) ? 1 : 2;
  const ordered = [...state.vehicles].sort((a, b) => rank(a) - rank(b));
  for (const vehicle of ordered) {
    if (vehicle.zone !== 'town' || vehicle.driver) continue;
    if (vehicle.kind === 'ibus') continue; // iBus fleet lives on its route, not in a bay
    if (vehicle.parkingTarget && (vehicle.parkingTarget.temporary
      || !markedParkingBay(vehicle.parkingTarget))) delete vehicle.parkingTarget;
    // Manually parked (exactly where someone left it) and stolen vehicles
    // persist in place across reloads — never migrated away or deleted.
    const lotId = businessLotBuilding(vehicle);
    if ((vehicle.parking?.manual && !lotId || activeTheftCase(state, vehicle.id))
      && vehicle.parking && distance(vehicle, vehicle.parking) < .01) {
      rememberParkedVehicle(state, vehicle, vehicle.parking, vehicle.parking.parkedBy);
      continue;
    }
    const home = serviceHomeBuilding(vehicle);
    const bay = markedParkingBay(vehicle);
    const overlapping = state.vehicles.some(v => v !== vehicle && v.zone === 'town' && !v.driver
      && distance(v, vehicle) < 3.1
      && ordered.indexOf(v) < ordered.indexOf(vehicle));
    const inHomeBay = (!home || vehicleInServiceHomeBay(vehicle)) && (!lotId || vehicleInBusinessLot(vehicle));
    if (bay && !overlapping && inHomeBay) {
      // Snap to the bay centre/heading so orientation aligns with the bay.
      vehicle.x = bay.x; vehicle.y = bay.y; vehicle.facing = bay.facing;
      const nearest = TOWN.buildings.filter(b => distance(b.door, vehicle) <= 28)
        .sort((a, b) => distance(a.door, vehicle) - distance(b.door, vehicle))[0];
      rememberParkedVehicle(state, vehicle, { ...bay, buildingId: bay.buildingId || nearest?.id });
      continue;
    }
    const owner = vehicle.ownerId ? state.npcs[vehicle.ownerId] || state.players[vehicle.ownerId]
      : vehicle.assignedTo ? state.npcs[vehicle.assignedTo] : undefined;
    const anchors = [home, vehicle.companyId === 'taxi' ? 'garage' : vehicle.companyId,
      owner?.home, owner?.workplace]
      .filter((id): id is string => !!id && !!building(id));
    const spot = (lotId ? chooseBusinessParkingSpot(state, lotId, vehicle.id) : undefined)
      ?? (home ? chooseServiceHomeBay(state, vehicle) : undefined)
      ?? anchors.map(id => chooseParkingSpot(state, id, vehicle.id)).find(Boolean)
      ?? chooseParkingSpot(state, vehicle, vehicle.id)
      ?? anchors.map(id => chooseParkingSpot(state, id, vehicle.id, 70)).find(Boolean)
      ?? chooseParkingSpot(state, vehicle, vehicle.id, 200);
    if (!spot) { rememberParkedVehicle(state, vehicle); continue; }
    vehicle.x = spot.x; vehicle.y = spot.y; vehicle.facing = spot.facing;
    rememberParkedVehicle(state, vehicle, spot);
    moved++;
  }
  return moved;
}
