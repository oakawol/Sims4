import type { ActiveTaxiTracking, Actor, Command, Point, Prop, Vehicle, VehicleParking, WorldState } from './types';
import { building, TOWN } from './world';
import { closestOnRoad, findPath, isOpen, isRoadPoint, standAt } from './pathfinding';
import { chooseParkingSpot, chooseRoadsideStop, parkingConnector, rememberParkedVehicle } from './parking';
import { vehicleSpeed } from './movement';
import { laneOffsetForVehicle, laneOffsetPoint, pedestrianAvoidance, separationSteering, trafficPriority, updateDeadlock, type DeadlockSample } from './vehicle-traffic';
import { insideBuildingFootprint } from './pathfinding';
import { onShift } from './work';
import { weatherForDay } from './town-life';
import { genderedTemplate } from './gender-grammar';
import { monsoonTaxiSurge, MONSOON_SURGE } from './seasons';
import { createCommunityAid, recordBusinessRevenue, retainSalaryTax, salaryTaxRateOf } from './community-aid';

export type TaxiStage = 'queued' | 'collecting_driver' | 'to_pickup' | 'waiting_pickup' | 'to_destination' | 'dropping_off' | 'completed' | 'cancelled' | 'failed';
/** Fare classes. Each tier dispatches a real vehicle of its own kind:
 *  Bike = motorcycle, Auto = auto-rickshaw, Mini = sedan, Premier = SUV
 *  (mini keeps the historic fare). A tier never silently sends a sedan. */
export type TaxiTierId = 'bike' | 'auto' | 'mini' | 'premier';
/** Physical vehicle kinds that may serve each tier. */
export const TAXI_TIER_VEHICLE_KINDS: Record<TaxiTierId, string[]> = {
  bike: ['motorcycle', 'bike', 'scooter'],
  auto: ['auto'],
  mini: ['sedan', 'hatchback'],
  premier: ['suv', 'sports'],
};
export const taxiVehicleMatchesTier = (vehicle: Pick<Vehicle, 'kind'>, tier: TaxiTierId): boolean =>
  TAXI_TIER_VEHICLE_KINDS[tier].includes(vehicle.kind);
/** Hindi driver text with the driver's own gender ("pooch raha/rahi hai"). */
export const taxiDriverText = (driver: Actor | undefined, template: string): string =>
  genderedTemplate(template, driver?.gender);
export interface TaxiTier { id: TaxiTierId; label: string; multiplier: number }
export const TAXI_TIERS: Record<TaxiTierId, TaxiTier> = {
  bike: { id: 'bike', label: 'Bike', multiplier: 0.65 },
  auto: { id: 'auto', label: 'Auto', multiplier: 0.85 },
  mini: { id: 'mini', label: 'Mini', multiplier: 1 },
  premier: { id: 'premier', label: 'Premier', multiplier: 1.45 },
};
export const TAXI_TIER_IDS = Object.keys(TAXI_TIERS) as TaxiTierId[];
export const DEFAULT_TAXI_TIER: TaxiTierId = 'mini';
/** Resolve a tier argument; undefined means the default, null means invalid. */
export function taxiTier(value?: unknown): TaxiTier | null {
  if (value === undefined || value === null || value === '') return TAXI_TIERS[DEFAULT_TAXI_TIER];
  const id = String(value).trim().toLowerCase();
  return (TAXI_TIERS as Record<string, TaxiTier>)[id] ?? null;
}
export interface TaxiRide {
  id: string; passengerId: string; driverId?: string; vehicleId?: string;
  destinationId: string; pickup: VehicleParking; dropoff: VehicleParking;
  fare: number; paidCash: number; paidBank: number; distance: number;
  stage: TaxiStage; bookedAt: number; stageAt: number; deadline: number; etaMinutes?: number;
  boardedAt?: number; settledAt?: number; refundedAt?: number; stopRequested?: boolean;
  lastProgressAt?: number; lastPosition?: Point; failure?: string;
  reassignments?: number; pickupUpdatedAt?: number; waitExtendedAt?: number; arrivedAt?: number; reroutes?: number;
  /** Optional so pre-tier saves load unchanged; backfilled on active rides. */
  tier?: TaxiTierId; otp?: string;
  /** Wrong OTP picks at pickup (player retry counter; ride never cancels). */
  otpAttempts?: number; otpAskedAt?: number;
  /** Fare split actually paid out on completion (70% driver / 30% till). */
  driverShare?: number; companyShare?: number;
  nudgedAt?: number; nudgeCount?: number;
}
export interface TaxiStatEntry {
  rideId: string; day: number; at: number; passengerId: string; driverId?: string;
  outcome: 'completed' | 'cancelled' | 'failed'; fare: number; waitMinutes: number;
  reason?: string; category?: string;
}
export interface TaxiHooks {
  goal(actor: Actor, zone: string, point: Point, activity: string): void;
  stop(id: string): void;
  transaction(actor: Actor, amount: number, reason: string): void;
  settleFare?(fare: number, ride: TaxiRide): void;
  say(id: string, text: string): void;
  props(zone: string): Prop[];
}
export interface TaxiQuote {
  ready: boolean; reason: string; fare: number; distance: number;
  pickup?: VehicleParking; dropoff?: VehicleParking;
  tier: TaxiTierId; multiplier: number;
}

const terminal = new Set<TaxiStage>(['completed', 'cancelled', 'failed']);
export interface TaxiFleetSpec {
  id: string; kind: string; tier: TaxiTierId; name: string; color: number;
  /** Building whose marked bay is this vehicle's home stand. Stands are
   *  spread across town (west homes, centre, east nightlife/office) so a
   *  pickup never waits for a cab to cross the whole 240-tile map from
   *  Patel Motors — the old all-at-garage fleet took 88 game-minutes to
   *  reach a noon playerhome pickup. */
  stand: string;
}
export const TAXI_FLEET: TaxiFleetSpec[] = [
  { id: 'city-taxi-1', kind: 'sedan', tier: 'mini', name: 'City taxi 1', color: 0xf1ca59, stand: 'garage' },
  { id: 'city-taxi-2', kind: 'sedan', tier: 'mini', name: 'City taxi 2', color: 0xf1ca59, stand: 'rajwada' },
  { id: 'city-taxi-3', kind: 'sedan', tier: 'mini', name: 'City taxi 3', color: 0xe7b942, stand: 'cafe' },
  { id: 'city-taxi-4', kind: 'sedan', tier: 'mini', name: 'City taxi 4', color: 0xe7b942, stand: 'office' },
  { id: 'city-taxi-5', kind: 'sedan', tier: 'mini', name: 'City taxi 5', color: 0xf1ca59, stand: 'home_market' },
  { id: 'city-taxi-6', kind: 'sedan', tier: 'mini', name: 'City taxi 6', color: 0xe7b942, stand: 'school' },
  { id: 'city-bike-1', kind: 'motorcycle', tier: 'bike', name: 'City bike taxi 1', color: 0x2e7d6b, stand: 'home_garden' },
  { id: 'city-bike-2', kind: 'motorcycle', tier: 'bike', name: 'City bike taxi 2', color: 0x38618c, stand: 'sarafa' },
  { id: 'city-auto-1', kind: 'auto', tier: 'auto', name: 'City auto rickshaw 1', color: 0x3f9e4d, stand: 'home_station' },
  { id: 'city-auto-2', kind: 'auto', tier: 'auto', name: 'City auto rickshaw 2', color: 0xe7b942, stand: 'poha' },
  { id: 'city-premier-1', kind: 'suv', tier: 'premier', name: 'Premier SUV taxi 1', color: 0x1f2733, stand: 'garage' },
  { id: 'city-premier-2', kind: 'suv', tier: 'premier', name: 'Premier SUV taxi 2', color: 0x2b3440, stand: 'hospital' },
  // Phase 3 (450 residents): fleet grows to 22, stands spread west /
  // centre / east so vehicle-first East trips never wait on one depot.
  { id: 'city-taxi-7', kind: 'sedan', tier: 'mini', name: 'City taxi 7', color: 0xf1ca59, stand: 'multiplex' },
  { id: 'city-taxi-8', kind: 'sedan', tier: 'mini', name: 'City taxi 8', color: 0xe7b942, stand: 'college' },
  { id: 'city-taxi-9', kind: 'sedan', tier: 'mini', name: 'City taxi 9', color: 0xf1ca59, stand: 'home_lake' },
  { id: 'city-taxi-10', kind: 'sedan', tier: 'mini', name: 'City taxi 10', color: 0xe7b942, stand: 'community_aid' },
  { id: 'city-bike-3', kind: 'motorcycle', tier: 'bike', name: 'City bike taxi 3', color: 0x2e7d6b, stand: 'pub' },
  { id: 'city-bike-4', kind: 'motorcycle', tier: 'bike', name: 'City bike taxi 4', color: 0x38618c, stand: 'grocer' },
  { id: 'city-auto-3', kind: 'auto', tier: 'auto', name: 'City auto rickshaw 3', color: 0x3f9e4d, stand: 'sarafa' },
  { id: 'city-auto-4', kind: 'auto', tier: 'auto', name: 'City auto rickshaw 4', color: 0xe7b942, stand: 'nightclub' },
  { id: 'city-auto-5', kind: 'auto', tier: 'auto', name: 'City auto rickshaw 5', color: 0x3f9e4d, stand: 'home_river' },
  { id: 'city-premier-3', kind: 'suv', tier: 'premier', name: 'Premier SUV taxi 3', color: 0x1f2733, stand: 'multiplex' },
];
export const taxiFleetSpec = (vehicleId: string): TaxiFleetSpec | undefined =>
  TAXI_FLEET.find(spec => spec.id === vehicleId);
/** Home stand building for a fleet vehicle (legacy extra sedans: garage). */
export const taxiStandFor = (vehicleId: string): string => taxiFleetSpec(vehicleId)?.stand ?? 'garage';
/** Each roster driver waits on shift with one fleet vehicle at its stand,
 *  so driver + vehicle start co-located across town instead of every
 *  driver commuting to Patel Motors in the far east. */
const TAXI_DRIVER_VEHICLE: Record<string, string> = {
  taxi_day1: 'city-bike-1', bus_day1: 'city-auto-1', taxi_night2: 'city-taxi-2',
  taxi_day2: 'city-bike-2', taxi_night1: 'city-premier-1', taxi_relief: 'city-taxi-3',
  aangan_taxi: 'city-taxi-4',
};
export const TAXI_FLEET_SIZE = TAXI_FLEET.length;
/** Fleet sized for evening/nightlife demand: 2 cabs left 25 residents
 *  queued 100+ game-minutes outside Nagar Taproom. */
/** NPC passengers give up after this long still QUEUED (no driver yet)
 *  and walk instead. The 240-tile town puts the garage ~120 tiles from
 *  west-side pickups, so collect+drive alone routinely takes 30-90
 *  game-minutes: the old flat 30-minute unboarded cancel killed almost
 *  every NPC ride before pickup (6 simultaneous bookings -> most
 *  cancelled, only the nearest pickup completed). A dispatched,
 *  progressing cab is therefore waited for (hard cap below); stuck
 *  cabs still end via reroute/reassign/missed-pickup. Players never
 *  auto-cancel. */
export const NPC_TAXI_MAX_WAIT_MINUTES = 90;
/** Absolute NPC wait cap even with a dispatched cab on its way. */
export const NPC_TAXI_HARD_WAIT_MINUTES = 240;
/** 24/7 promise: at least this many drivers are on duty/on call at once. */
export const TAXI_MIN_DUTY_DRIVERS = 6;
export const TAXI_DRIVER_SHARE = 0.7;
export const TAXI_NUDGE_COOLDOWN_MINUTES = 2;
/** Driver sprints to the cab at full run speed (movement.ts running). */
export const TAXI_DRIVER_SPRINT_SPEED = 5.2;
export const activeTaxiRide = (ride: TaxiRide): boolean => !terminal.has(ride.stage);
export const generateTaxiOtp = (): string => String(1000 + Math.floor(Math.random() * 9000));

/** The 4 OTP choices the driver offers at pickup: the real code plus
 *  three near-miss decoys, in a stable per-ride order (same on every
 *  re-render/reconnect, different position ride to ride). */
export function taxiOtpOptions(ride: { id: string; otp?: string }): string[] {
  const correct = /^\d{4}$/.test(ride.otp || '') ? ride.otp! : '0000';
  let h = 2166136261;
  const seed = `${ride.id}:${correct}`;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  const rand = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) / 4294967296; };
  const options = new Set<string>([correct]);
  while (options.size < 4) {
    const digits = correct.split('');
    const swaps = 1 + Math.floor(rand() * 2);
    for (let i = 0; i < swaps; i++) {
      const at = Math.floor(rand() * 4);
      digits[at] = String((Number(digits[at]) + 1 + Math.floor(rand() * 9)) % 10);
    }
    const decoy = digits.join('');
    if (decoy !== correct) options.add(decoy);
  }
  const list = [...options];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** Night-owl drivers work a roster shift that starts in the evening/night
 *  (22:00-06:00 in the town roster); they are the ones woken first at
 *  03:17 instead of a day driver being dragged out of bed. */
export function taxiNightOwl(actor: Actor): boolean {
  if ((actor.shift?.[0] ?? 0) >= 1080) return true;
  return (actor.npcRoster || []).some(shift => !!shift && shift[0] >= 1080);
}
/** Stagger order: day drivers take the morning on-call windows, the
 *  night owls (taxi_night1/2, taxi_relief, aangan_taxi) the evening and
 *  deep-night windows. Unknown/new drivers slot in after, by id. */
const TAXI_DUTY_ORDER = ['taxi_day1', 'bus_day1', 'taxi_day2', 'taxi_night2', 'taxi_night1', 'taxi_relief', 'aangan_taxi'];
export function taxiDrivers(state: WorldState): Actor[] {
  const rank = (id: string) => { const i = TAXI_DUTY_ORDER.indexOf(id); return i < 0 ? TAXI_DUTY_ORDER.length : i; };
  return Object.values(state.npcs).filter(actor => actor.job === 'Taxi driver')
    .sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
}
export interface TaxiDriverCoverage {
  at: number; onDuty: string[]; onCall: string[]; duty: string[]; nightOwls: string[];
}
/**
 * 24/7 coverage without breaking the town roster rule (5 duties x 8h,
 * which alone leaves 0-2 drivers on shift, e.g. only 2 at 03:17 and
 * none at the 22:00 boundary): every driver also holds a staggered
 * on-call window. Windows start evenly across the day in duty order
 * and last max(12h, enough for 3-deep cover), so with the town's 7
 * drivers 3-4 are on call at every minute, night owls included in the
 * deep-night windows. On-call only matters when a ride is booked;
 * dispatch still prefers an on-shift, awake driver (see dispatch()).
 */
export function taxiDriverCoverage(state: WorldState, at = state.minutes): TaxiDriverCoverage {
  const drivers = taxiDrivers(state), count = drivers.length;
  const minute = ((at % 1440) + 1440) % 1440;
  const windowMinutes = count ? Math.min(1440, Math.max(720, Math.ceil(TAXI_MIN_DUTY_DRIVERS * 1440 / count))) : 0;
  const npcIds = Object.keys(state.npcs);
  const onDuty: string[] = [], onCall: string[] = [], nightOwls: string[] = [];
  drivers.forEach((driver, index) => {
    const idx = npcIds.indexOf(driver.id);
    // 90-minute grace after shift end: a driver finishing a ride stays
    // dispatchable instead of vanishing at the boundary.
    if (onShift(driver, at, idx) || onShift(driver, at - 90, idx)) onDuty.push(driver.id);
    const start = count ? index * 1440 / count : 0;
    const sinceStart = ((minute - start) % 1440 + 1440) % 1440;
    if (count && sinceStart < windowMinutes) onCall.push(driver.id);
    if (taxiNightOwl(driver)) nightOwls.push(driver.id);
  });
  return { at, onDuty, onCall, duty: [...new Set([...onDuty, ...onCall])], nightOwls };
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const copyBay = (bay: VehicleParking): VehicleParking => ({ ...bay, road: { ...bay.road } });
const routeLength = (points: Point[]) => points.slice(1).reduce((total, point, index) => total + distance(points[index], point), 0);
let sequence = 0;

/** Reserve both ends of each physical trip without changing the world in a quote. */
function freeBay(state: WorldState, target: string | Point, vehicleId: string, excludeRide?: string): VehicleParking | undefined {
  const reserved: Vehicle[] = [];
  for (const ride of state.taxiRides || []) {
    if (!activeTaxiRide(ride) || ride.id === excludeRide) continue;
    for (const [kind, bay] of [['pickup', ride.pickup], ['dropoff', ride.dropoff]] as const) {
      if (kind === 'pickup' && ride.boardedAt !== undefined) continue;
      reserved.push({ id: `${ride.id}-${kind}`, kind: 'sedan', name: '', zone: 'town', ...bay,
        color: 0, fuel: 100, health: 100 });
    }
  }
  const withReserved = { ...state, vehicles: [...state.vehicles, ...reserved] };
  // Taxi bays need extra clearance: the drive logic treats a parked
  // vehicle within 4.6 tiles of the bay as blocking it.
  return chooseParkingSpot(withReserved, target, vehicleId, 28, 4.7) ?? chooseRoadsideStop(withReserved, target, vehicleId);
}

/** The fare uses the actual street route, fixed before any money changes hands.
 *  `tier` is a TaxiTierId ('bike'|'auto'|'mini'|'premier'); omitted = mini. */
export function taxiQuote(state: WorldState, actor: Actor, destinationId: string,
  tierArg?: TaxiTierId | string | { tier?: unknown }): TaxiQuote {
  const tier = taxiTier(tierArg && typeof tierArg === 'object' ? tierArg.tier : tierArg);
  const no = (reason: string): TaxiQuote => ({ ready: false, reason, fare: 0, distance: 0,
    tier: tier?.id ?? DEFAULT_TAXI_TIER, multiplier: tier?.multiplier ?? 1 });
  if (!tier) return no(`Choose a valid taxi tier: ${TAXI_TIER_IDS.join(', ')}.`);
  const destination = TOWN.buildings.find(place => place.id === destinationId);
  const origin = actor.zone === 'town' ? actor : TOWN.buildings.find(place => place.id === actor.zone)?.door;
  if (!destination || !origin || actor.underworldAccess) return no('Choose a street address for pickup and drop-off.');
  if (actor.zone === destinationId || distance(origin, destination.door) < 3) return no('You are already here.');
  if (actor.vehicle || actor.ridingVehicleId || actor.taskUntil || actor.deliveryTrip) return no('Park and finish your current task before booking a taxi.');
  if (actor.jailUntil > state.minutes || actor.hospitalUntil > state.minutes || actor.needs.health < 30) return no('Recover before booking a taxi.');
  if (state.taxiRides?.some(ride => ride.passengerId === actor.id && activeTaxiRide(ride))) return no('You already have an active taxi booking.');
  const pickup = freeBay(state, origin, `taxi-quote-${actor.id}`);
  const dropoff = freeBay(state, destination.id, `taxi-quote-${actor.id}`);
  if (!pickup || !dropoff) return no('There is no safe taxi bay available at this address.');
  const route = findPath('town', pickup.road, dropoff.road, undefined, true);
  if (!route.length || !findPath('town', origin, pickup).length || !findPath('town', dropoff, destination.door).length) return no('This street address cannot currently be reached by taxi.');
  const steps = routeLength(route), wx = weatherForDay(Math.floor(state.minutes / 1440));
  // Round the Mini fare (base + surge) to whole rupees FIRST, then apply
  // the tier multiplier, so Premier = ceil(displayed Mini x 1.45) exactly.
  // Monsoon surge x1.35 applies only to enclosed Mini/Premier cabs.
  const surge = monsoonTaxiSurge(tier.id, wx.kind);
  const surgeMult = surge > 1 ? surge : tier.id === 'mini' || tier.id === 'premier' ? wx.taxiFareMultiplier : 1;
  const miniFare = Math.ceil((25 + 3 * Math.ceil(steps / 10)) * surgeMult);
  const fare = Math.ceil(miniFare * tier.multiplier);
  return { ready: true, reason: `${tier.label} fare reserved now${tier.multiplier !== 1 ? ` (x${tier.multiplier})` : ''}${surge > 1 ? ` (🌧️ Monsoon Surge x${MONSOON_SURGE} — baarish me cab demand zyada hai)` : surgeMult > 1 ? ` (${wx.kind} surge x${surgeMult} — taxi demand zyada hai)` : ''}; fully refunded if cancelled before boarding. Walk to the marked pickup bay.`,
    fare, distance: steps, pickup: copyBay(pickup), dropoff: copyBay(dropoff), tier: tier.id, multiplier: tier.multiplier };
}

type Leg = { key: string; points: { point: Point; speed: number }[] };

/** Persistent cabs serve actual residents; no booking teleports a person or car. */
export class TaxiService {
  private legs = new Map<string, Leg>();
  private headings = new Map<string, number>();
  /** Current road speed per ride (tiles/game-min) for the accel model. */
  private speeds = new Map<string, number>();
  /** Current acceleration / smoothed traffic factor / turn rate per ride,
   *  so accel, braking and steering all ramp instead of snapping. */
  private accels = new Map<string, number>();
  private factors = new Map<string, number>();
  private turnRates = new Map<string, number>();
  private loopWindows = new Map<string, { at: number; x: number; y: number; travelled: number }>();
  private loopEscapes = new Set<string>();
  private yieldSince = new Map<string, number>();
  private deadlockSamples = new Map<string, DeadlockSample>();
  private maneuverUntil = new Map<string, number>();
  /** Best (shortest) remaining route length seen per ride + when, for
   *  the stall watchdog in drive(). */
  private routeProgress = new Map<string, { remaining: number; at: number }>();
  constructor(private state: WorldState, private hooks: TaxiHooks) {
    state.taxiRides ||= []; state.taxiStats ||= [];
    for (const ride of state.taxiRides) if (!activeTaxiRide(ride)) this.recordStat(ride, ride.stage as 'completed'|'cancelled'|'failed', ride.failure);
    // Tier fleet staged at stands across town. Existing saves keep their
    // vehicles: a spec vehicle that is idle (no driver, no active ride)
    // and still in the old all-sedan garage cluster is converted to its
    // tier kind and moved to its stand bay; a vehicle out in town keeps
    // its place and the standby/return routine brings it home. Legacy
    // extra sedans (city-taxi-5/6) stay as extra Mini capacity.
    const garageDoor = building('garage')?.door;
    for (const spec of TAXI_FLEET) {
      const existing = state.vehicles.find(vehicle => vehicle.id === spec.id);
      if (existing) {
        const busy = !!existing.driver
          || state.taxiRides.some(ride => activeTaxiRide(ride) && ride.vehicleId === spec.id);
        const inOldCluster = !!garageDoor && distance(existing, garageDoor) < 30;
        if (!busy && existing.zone === 'town' && (existing.kind !== spec.kind || inOldCluster)) {
          const bay = chooseParkingSpot(state, spec.stand, spec.id) ?? chooseRoadsideStop(state, spec.stand, spec.id);
          existing.kind = spec.kind; existing.name = spec.name; existing.color = spec.color;
          existing.companyId = 'taxi';
          if (bay && distance(existing, bay) > .6) {
            Object.assign(existing, { x: bay.x, y: bay.y, facing: bay.facing, parking: copyBay(bay) });
            delete existing.parkingTarget;
            rememberParkedVehicle(state, existing, bay);
          }
        }
        continue;
      }
      const bay = chooseParkingSpot(state, spec.stand, spec.id) ?? chooseRoadsideStop(state, spec.stand, spec.id);
      if (bay) {
        const taxi: Vehicle = { id: spec.id, kind: spec.kind, name: spec.name, color: spec.color,
          zone: 'town', x: bay.x, y: bay.y, facing: bay.facing, fuel: 100, health: 100, companyId: 'taxi', parking: copyBay(bay) };
        state.vehicles.push(taxi);
        // Fleet vehicles spawn after the constructor's parking migration,
        // so record the canonical parked state now; otherwise the first
        // reload's migration rewrites parking (adding parkedAt) and the
        // save does not round-trip unchanged.
        rememberParkedVehicle(state, taxi, bay);
      }
    }
    for (const actor of [...Object.values(state.players), ...Object.values(state.npcs)]) {
      if (actor.taxiRideId && !state.taxiRides.some(ride => ride.id === actor.taxiRideId && activeTaxiRide(ride))) {
        delete actor.taxiRideId; delete actor.ridingVehicleId;
      }
    }
    for (const ride of state.taxiRides.filter(activeTaxiRide)) {
      // Pre-tier saves: an active ride gains the default tier and an OTP
      // so the app can always show both; finished rides stay untouched.
      ride.tier = taxiTier(ride.tier)?.id ?? DEFAULT_TAXI_TIER;
      if (!/^\d{4}$/.test(ride.otp || '')) ride.otp = generateTaxiOtp();
      const passenger = this.actor(ride.passengerId);
      if (passenger) passenger.taxiRideId = ride.id;
      if (ride.boardedAt !== undefined && passenger && ride.vehicleId) passenger.ridingVehicleId = ride.vehicleId;
      // Routes are deliberately transient; saved positions remain authoritative.
      ride.lastProgressAt ??= state.minutes;
    }
  }

  private actor(id: string): Actor | undefined { return this.state.players[id] || this.state.npcs[id]; }
  private rideFor(id: string): TaxiRide | undefined { return this.state.taxiRides!.find(ride => activeTaxiRide(ride) && (ride.passengerId === id || ride.driverId === id)); }
  manages(id: string): boolean { return !!this.rideFor(id); }
  /**
   * On-shift standby: a taxi driver waits with a fleet vehicle at its
   * town stand instead of commuting to Patel Motors (far east) and
   * eating at the cafe, which left west-side pickups waiting for a cab
   * to cross the whole map. Claiming the driver here (think runs before
   * the generic workplace routine) sends them to the stand — driving
   * the fleet vehicle there after a drop-off, so vehicles return to
   * their stands — and keeps them there, ready for nearest-pair
   * dispatch. Real needs still release them: urgent need, low
   * hunger/water/energy, illness, custody or an incident.
   */
  think(actor: Actor): boolean {
    if (this.manages(actor.id)) return true;
    if (actor.job !== 'Taxi driver' || this.state.npcs[actor.id] !== actor) return false;
    if (!this.healthy(actor) || actor.wanted || actor.urgentNeed || actor.ridingVehicleId
      || (actor.intoxication?.level || 0) >= 1
      || actor.needs.hunger < 25 || actor.needs.water < 25 || actor.needs.energy < 15
      || this.state.incidents.some(incident => !['resolved', 'treated', 'extinguished'].includes(incident.status)
        && [incident.responderId, incident.actorId, incident.suspectId].includes(actor.id))) return false;
    const npcIndex = Object.keys(this.state.npcs).indexOf(actor.id);
    // 30-minute lead so the driver reaches the stand by shift start.
    if (!onShift(actor, this.state.minutes, npcIndex, 30)) return false;
    const reserved = new Set(this.state.taxiRides!.filter(activeTaxiRide).map(ride => ride.vehicleId));
    const own = actor.vehicle
      ? this.state.vehicles.find(v => v.id === actor.vehicle && v.companyId === 'taxi' && v.driver === actor.id)
      : undefined;
    if (actor.vehicle && !own) return false; // in a personal vehicle: normal routine
    // A worn/dry cab goes to Patel Motors repair/refuel via the normal
    // routine instead of waiting at the stand unusable.
    if (own && (own.health <= 35 || own.fuel <= 10)) return false;
    const assignedId = TAXI_DRIVER_VEHICLE[actor.id]
      ?? TAXI_FLEET[Math.max(0, taxiDrivers(this.state).findIndex(d => d.id === actor.id)) % TAXI_FLEET.length].id;
    const origin = actor.zone === 'town' ? actor : building(actor.zone)?.door || actor;
    const vehicle = own
      ?? this.state.vehicles.find(v => v.id === assignedId && v.companyId === 'taxi' && !v.driver && !reserved.has(v.id) && v.fuel > 10 && v.health > 35)
      ?? this.state.vehicles.filter(v => v.companyId === 'taxi' && v.zone === 'town' && !v.driver && !reserved.has(v.id)
          && v.fuel > 0 && v.health > 25)
        .sort((a, b) => distance(origin, a) - distance(origin, b))[0];
    if (!vehicle) return false; // whole fleet out on rides: normal routine
    const stand = taxiStandFor(vehicle.id);
    const door = building(stand)?.door;
    if (!door) return false;
    const activity = `Waiting for taxi fares at ${building(stand)?.name || stand} stand`;
    const settled = actor.zone === 'town' && distance(actor, door) <= 10 && distance(actor, vehicle) <= 14;
    if (settled) {
      if (actor.activity !== activity) { this.hooks.stop(actor.id); actor.activity = activity; }
      return true;
    }
    this.hooks.goal(actor, 'town', { ...door }, activity);
    return true;
  }
  private healthy(actor: Actor): boolean {
    return actor.needs.health >= 30 && (actor.jailUntil || 0) <= this.state.minutes && (actor.hospitalUntil || 0) <= this.state.minutes;
  }
  /** How this driver may be dispatched right now, or undefined. */
  private driverDuty(actor: Actor, ride: TaxiRide | undefined, coverage: TaxiDriverCoverage): 'shift' | 'oncall' | 'callin' | undefined {
    if (coverage.onDuty.includes(actor.id)) return 'shift';
    if (coverage.onCall.includes(actor.id)) return 'oncall';
    // Legacy call-in: a rested off-duty driver is woken for paid overtime
    // when the queue is long or someone has already waited — a free cab
    // plus a rested driver must never leave a passenger at ETA 123.
    const queued = this.state.taxiRides!.filter(r => r.stage === 'queued').length;
    const waited = ride ? this.state.minutes - ride.bookedAt : 0;
    if (actor.needs.energy >= 45 && actor.activity !== 'Sleeping'
      && (queued >= 3 || waited >= 10 || (!!ride && !!this.state.players[ride.passengerId] && waited >= 4))) return 'callin';
    return undefined;
  }
  private availableDriver(actor: Actor, ride: TaxiRide | undefined, coverage: TaxiDriverCoverage): boolean {
    const inCab = !!actor.vehicle && this.state.vehicles.some(v => v.id === actor.vehicle && v.companyId === 'taxi' && v.driver === actor.id);
    // A hygiene urge never blocks duty (it is served after the ride);
    // food/water/rest urges still do, via the need floors below.
    const blockingUrge = !!actor.urgentNeed && actor.urgentNeed.kind !== 'hygiene';
    // A driver mid-meal at a restaurant table is not dispatchable: the
    // restaurant tick keeps them seated and the collect walk stalls
    // against it for an hour. They free up when the meal ends.
    return actor.job === 'Taxi driver' && !this.manages(actor.id) && (!actor.vehicle || inCab) && !actor.ridingVehicleId && !actor.wanted
      && !((actor.diningUntil || 0) > this.state.minutes) && !actor.seatedAt
      && !this.state.incidents.some(incident => !['resolved', 'treated', 'extinguished'].includes(incident.status)
        && [incident.responderId, incident.actorId, incident.suspectId].includes(actor.id))
      && this.healthy(actor) && !blockingUrge && actor.needs.hunger >= 12 && actor.needs.water >= 18 && actor.needs.energy >= 12
      && (actor.intoxication?.level || 0) < 1 && !!this.driverDuty(actor, ride, coverage);
  }

  command(actor: Actor, command: Command): string | undefined {
    if (command.type === 'bookTaxi') return this.book(actor, String(command.destinationId || command.buildingId || ''),
      command.tier ?? command.tierId ?? command.vehicleTier);
    if (!['taxiBoard', 'taxiCancel', 'taxiStop', 'taxiNudge'].includes(command.type)) return undefined;
    const ride = this.state.taxiRides!.find(item => item.passengerId === actor.id && activeTaxiRide(item));
    if (!ride) return 'You have no active taxi booking.';
    if (command.type === 'taxiNudge') return this.nudge(ride, actor);
    if (command.type === 'taxiBoard') {
      // At pickup the driver asks for the OTP and the player picks it
      // from 4 options in the Taxi app. A player ride NEVER boards
      // without the correct pick; a wrong pick just retries (the cab
      // keeps waiting, fare untouched). NPC passengers board as before.
      const otp = command.otp === undefined || command.otp === null || command.otp === '' ? undefined : String(command.otp);
      const driver = this.actor(ride.driverId || '');
      const cab = this.state.vehicles.find(item => item.id === ride.vehicleId);
      const atPickup = !!cab && (ride.stage === 'waiting_pickup' || ride.stage === 'to_pickup') && distance(cab, ride.pickup) <= 8;
      if (!atPickup) return this.board(ride, actor); // "not reached yet" etc.
      if (otp !== undefined && ride.otp && otp !== ride.otp) {
        ride.otpAttempts = (ride.otpAttempts || 0) + 1;
        return taxiDriverText(driver, `Wrong OTP — ${driver?.name || 'Driver'} bol raha/rahi hai: "Ye wala nahi hai, app me apna OTP dekho aur sahi wala chuno." Dobara try karo.`);
      }
      if (otp === undefined && this.state.players[actor.id])
        return taxiDriverText(driver, `${driver?.name || 'Driver'} OTP pooch raha/rahi hai — Taxi app me 4 options me se apna OTP chuno, phir ride shuru hogi.`);
      const boarded = this.board(ride, actor);
      if (boarded.startsWith('On board') && driver)
        this.hooks.say(actor.id, `${driver.name}: "OTP sahi hai, baith jao!" Ride shuru ho gayi.`);
      return boarded;
    }
    if (command.type === 'taxiCancel') {
      if (ride.boardedAt !== undefined) return 'You are already on board. Request a safe stop instead.';
      this.finish(ride, 'cancelled', 'Taxi cancelled; your reserved fare was refunded.', true);
      return 'Taxi cancelled. Your fare was refunded to the original cash and bank balances.';
    }
    if (ride.boardedAt === undefined) return 'Board your taxi before requesting a stop.';
    if (ride.stopRequested) return 'Your driver is already finding a safe place to stop.';
    ride.stopRequested = true;
    const vehicle = this.state.vehicles.find(item => item.id === ride.vehicleId);
    const bay = vehicle && freeBay(this.state, vehicle, vehicle.id, ride.id);
    if (bay) { ride.dropoff = copyBay(bay); this.legs.delete(ride.id); }
    return 'Your driver will stop at the next reachable safe bay. The booked fare still applies.';
  }

  /** Passenger pings the driver: a queued ride re-dispatches at once
   *  (far/on-call drivers included), an assigned driver is reminded.
   *  Never teleports or speeds the cab; 2 game-minute cooldown. */
  private nudge(ride: TaxiRide, passenger: Actor): string {
    if (ride.nudgedAt !== undefined && this.state.minutes - ride.nudgedAt < TAXI_NUDGE_COOLDOWN_MINUTES)
      return 'Driver ko abhi ping kiya tha. Thoda ruko, taxi aa rahi hai.';
    ride.nudgedAt = this.state.minutes; ride.nudgeCount = (ride.nudgeCount || 0) + 1;
    if (ride.stage === 'queued') {
      this.dispatch(ride, true);
      if (ride.stage === 'queued') return 'Ping bhej diya. Abhi saari taxi busy hain, pehli free taxi tumhari hogi.';
    }
    const driver = this.actor(ride.driverId || '');
    if (driver) this.hooks.say(driver.id, genderedTemplate(`${passenger.name} taxi app se ping kar raha/rahi hai — jaldi pickup karo.`, passenger.gender));
    const eta = ride.etaMinutes !== undefined ? ` ETA ~${ride.etaMinutes} min.` : '';
    return driver ? `${driver.name} ko ping bhej diya.${eta}` : `Ping bhej diya.${eta}`;
  }

  private book(actor: Actor, destinationId: string, tierArg?: unknown): string {
    if (this.state.speed <= 0) return 'Resume the town before booking a taxi.';
    // NPC demand throttle: when every cab is booked several times over,
    // new NPC bookings refuse so nightlife falls back to walking home
    // instead of a 25-person roadside queue. Players always book.
    if (this.state.npcs[actor.id]
      && this.state.taxiRides!.filter(ride => ride.stage === 'queued').length >= TAXI_FLEET_SIZE)
      return 'All taxis are busy right now. Walk or try again shortly.';
    const quote = taxiQuote(this.state, actor, destinationId, tierArg as string | undefined);
    if (!quote.ready) return quote.reason;
    if (Math.max(0,actor.cash) + Math.max(0,actor.bank) < quote.fare) return `The taxi costs ₹${quote.fare}. Save enough cash or bank funds first.`;
    const paidCash = Math.min(Math.max(0,actor.cash), quote.fare), paidBank = quote.fare - paidCash;
    if (paidCash) this.hooks.transaction(actor, -paidCash, 'Taxi fare reservation');
    if (paidBank) { actor.bank -= paidBank; this.ledger(actor, -paidBank, 'Taxi fare reservation (bank)'); }
    const ride: TaxiRide = { id: `taxi-${actor.id}-${Date.now().toString(36)}-${++sequence}`, passengerId: actor.id,
      destinationId, pickup: copyBay(quote.pickup!), dropoff: copyBay(quote.dropoff!), fare: quote.fare,
      paidCash, paidBank, distance: quote.distance, stage: 'queued', bookedAt: this.state.minutes,
      stageAt: this.state.minutes, deadline: this.state.minutes + 180, lastProgressAt: this.state.minutes,
      tier: quote.tier, otp: generateTaxiOtp() };
    this.state.taxiRides!.push(ride); actor.taxiRideId = ride.id; this.hooks.stop(actor.id);
    actor.activity = 'Waiting for a taxi';
    this.dispatch(ride);
    return `Taxi booked (${TAXI_TIERS[quote.tier].label}) for ₹${ride.fare}. OTP ${ride.otp} — driver ko batao. Walk to your marked pickup bay; the fare is fully refundable before boarding.`;
  }

  /** Tiles the driver must sprint to reach the vehicle, including the
   *  walk out of a (possibly huge apartment) interior to its door —
   *  ignoring that quoted ETA 6 for a 45-minute pickup. */
  private collectWalkTiles(driver: Actor, vehicle: Vehicle): number {
    if (driver.vehicle === vehicle.id) return 0;
    if (driver.zone === 'town') return distance(driver, vehicle);
    const room = building(driver.zone);
    if (!room) return distance(driver, vehicle);
    // Actual indoor route out (apartment corridors detour far beyond
    // the straight line to the spawn point).
    const indoor = findPath(driver.zone, driver, room.interior.spawn, this.hooks.props(driver.zone));
    return (indoor.length ? routeLength(indoor) : distance(driver, room.interior.spawn))
      + distance(room.door, vehicle);
  }

  /** Sprint minutes to collect the vehicle; apartment-interior tiles
   *  are corridor/stair scale and covered at double sprint speed. */
  private collectEtaMinutes(driver: Actor, vehicle: Vehicle): number {
    if (driver.vehicle === vehicle.id) return 0;
    if (driver.zone === 'town') return distance(driver, vehicle) / TAXI_DRIVER_SPRINT_SPEED;
    const room = building(driver.zone);
    if (!room) return distance(driver, vehicle) / TAXI_DRIVER_SPRINT_SPEED;
    const indoorFactor = room.interior.width * room.interior.height > 900 ? 2 : 1;
    const indoor = findPath(driver.zone, driver, room.interior.spawn, this.hooks.props(driver.zone));
    const indoorTiles = indoor.length ? routeLength(indoor) : distance(driver, room.interior.spawn);
    return indoorTiles / (TAXI_DRIVER_SPRINT_SPEED * indoorFactor)
      + distance(room.door, vehicle) / TAXI_DRIVER_SPRINT_SPEED;
  }

  /** Honest drive ETA from the actual road route (euclidean distance
   *  quoted 4 min for a 67-tile detour route), at below top speed for
   *  traffic/accel, plus parking-connector allowance at both ends. */
  private driveEtaMinutes(vehicle: Vehicle, to: VehicleParking): number {
    const start = vehicle.parking?.road || vehicle;
    const route = findPath('town', start, to.road, undefined, true);
    const tiles = route.length ? routeLength(route)
      : Math.abs(vehicle.x - to.x) + Math.abs(vehicle.y - to.y);
    return tiles / (vehicleSpeed(vehicle.kind) * .8) + 2;
  }

  /** Collect walk + ETA with one indoor path per driver (dispatch pairs
   *  used to pathfind indoors twice per driver-vehicle pair). */
  private collectInfo(driver: Actor, vehicle: Vehicle, indoorCache: Map<string, number>): { walk: number; eta: number } {
    if (driver.vehicle === vehicle.id) return { walk: 0, eta: 0 };
    if (driver.zone === 'town') {
      const walk = distance(driver, vehicle);
      return { walk, eta: walk / TAXI_DRIVER_SPRINT_SPEED };
    }
    const room = building(driver.zone);
    if (!room) {
      const walk = distance(driver, vehicle);
      return { walk, eta: walk / TAXI_DRIVER_SPRINT_SPEED };
    }
    let indoorTiles = indoorCache.get(driver.id);
    if (indoorTiles === undefined) {
      const indoor = findPath(driver.zone, driver, room.interior.spawn, this.hooks.props(driver.zone));
      indoorTiles = indoor.length ? routeLength(indoor) : distance(driver, room.interior.spawn);
      indoorCache.set(driver.id, indoorTiles);
    }
    const indoorFactor = room.interior.width * room.interior.height > 900 ? 2 : 1;
    return {
      walk: indoorTiles + distance(room.door, vehicle),
      eta: indoorTiles / (TAXI_DRIVER_SPRINT_SPEED * indoorFactor)
        + distance(room.door, vehicle) / TAXI_DRIVER_SPRINT_SPEED,
    };
  }

  private dispatch(ride: TaxiRide, forceFar = false): void {
    const tier = taxiTier(ride.tier)?.id ?? DEFAULT_TAXI_TIER;
    const coverage = taxiDriverCoverage(this.state);
    const drivers = Object.values(this.state.npcs).filter(actor => this.availableDriver(actor, ride, coverage));
    // Only a vehicle of the booked tier's kind may serve the ride: a
    // Bike booking gets a motorcycle, Auto an auto-rickshaw, never a
    // sedan with a different fare. A dented vehicle (health 25-65)
    // still drives; excluding it parked half the old fleet forever.
    const cars = this.state.vehicles.filter(vehicle => vehicle.companyId === 'taxi' && taxiVehicleMatchesTier(vehicle, tier) && (!vehicle.driver || drivers.some(d => d.id === vehicle.driver)) && vehicle.fuel > 0 && vehicle.health > 25
      && !this.state.taxiRides!.some(item => activeTaxiRide(item) && item.id !== ride.id && item.vehicleId === vehicle.id));
    // Nearest available driver+vehicle pair by realistic ETA: sprint to
    // collect, then drive the road route at the vehicle's own speed.
    // No duty penalty — it used to pick a far on-shift driver over a
    // near on-call one and stall pickups; only waking a sleeper costs.
    // Drive ETA depends only on the vehicle: compute once per car, not
    // once per driver-car pair (18 drivers x 10 cars pathfound the same
    // road route 180 times per queued ride, every tick).
    const driveEta = new Map(cars.map(vehicle => [vehicle.id, this.driveEtaMinutes(vehicle, ride.pickup)]));
    const indoorCache = new Map<string, number>();
    const allPairs = drivers.flatMap(driver => cars.map(vehicle => {
      const { walk, eta: collectEta } = this.collectInfo(driver, vehicle, indoorCache);
      const eta = collectEta + (driveEta.get(vehicle.id) || 0);
      const sleepPenalty = driver.activity === 'Sleeping' ? (taxiNightOwl(driver) ? 6 : 12) : 0;
      return { driver, vehicle, walk, eta,
        score: eta + sleepPenalty };
    })).filter(pair => !pair.driver.vehicle || pair.driver.vehicle === pair.vehicle.id
      // Seated in another fleet vehicle at a stand: the driver may leave
      // it and collect this tier's vehicle instead.
      || this.state.vehicles.some(v => v.id === pair.driver.vehicle && v.companyId === 'taxi'))
      .sort((a, b) => a.score - b.score || a.driver.id.localeCompare(b.driver.id) || a.vehicle.id.localeCompare(b.vehicle.id));
    // A player ride dispatches the nearest pair immediately at any hour:
    // sitting queued hoping a nearer driver appears was part of the
    // 88-minute noon pickup. NPC rides keep the far-walk guard so a
    // resident does not sprint across town for a routine trip when a
    // standby driver is about to free up.
    const waited = this.state.minutes - ride.bookedAt;
    const isPlayer = !!this.state.players[ride.passengerId];
    const preferred = allPairs.filter(pair => pair.walk <= 70 || waited >= 10
);
    const pairs = isPlayer || forceFar ? allPairs : preferred;
    let pair = pairs[0];
    // 24/7 guarantee: a player (any hour, night included) never sits
    // queued because every driver is asleep / hungry / off-duty or
    // every cab is dented or near-empty. Wake the best rested-enough
    // driver (needs/urgent/duty ignored; real emergencies still block)
    // and take the best usable cab. NPC rides get the same rescue
    // after a 10-minute wait. Only a genuinely busy fleet queues.
    if (!pair && !allPairs.length && (this.state.players[ride.passengerId] || waited >= 10)) {
      const busy = new Set(this.state.taxiRides!.filter(r => activeTaxiRide(r) && r.id !== ride.id)
        .flatMap(r => [r.driverId, r.passengerId]).filter(Boolean));
      const rescueDrivers = taxiDrivers(this.state).filter(driver =>
        !busy.has(driver.id) && this.healthy(driver) && !driver.wanted
        && (driver.intoxication?.level || 0) < 1
        && !this.state.incidents.some(incident => !['resolved', 'treated', 'extinguished'].includes(incident.status)
          && [incident.responderId, incident.actorId, incident.suspectId].includes(driver.id)));
      let rescueCars = this.state.vehicles.filter(vehicle => vehicle.companyId === 'taxi' && taxiVehicleMatchesTier(vehicle, tier)
        && vehicle.zone === 'town' && vehicle.health > 5 && vehicle.fuel > 0
        && !this.state.taxiRides!.some(item => activeTaxiRide(item) && item.id !== ride.id && item.vehicleId === vehicle.id));
      if (!rescueCars.length) {
        // Every cab dry: Patel Motors emergency fuel from the company
        // till so the night ride still happens (paid, not minted).
        const dry = this.state.vehicles.filter(v => v.companyId === 'taxi' && taxiVehicleMatchesTier(v, tier) && v.zone === 'town' && v.health > 5
          && !this.state.taxiRides!.some(item => activeTaxiRide(item) && item.id !== ride.id && item.vehicleId === v.id))
          .sort((a, b) => b.health - a.health)[0];
        if (dry) {
          dry.fuel = 30;
          if (this.state.stock?.garage) this.state.stock.garage.cash = Math.max(0, (this.state.stock.garage.cash || 0) - 150);
          rescueCars = [dry];
        }
      }
      const rescueDriveEta = new Map(rescueCars.map(vehicle => [vehicle.id, this.driveEtaMinutes(vehicle, ride.pickup)]));
      const rescuePairs = rescueDrivers.flatMap(driver => rescueCars.map(vehicle => {
        const { walk, eta: collectEta } = this.collectInfo(driver, vehicle, indoorCache);
        const eta = collectEta + (rescueDriveEta.get(vehicle.id) || 0);
        return { driver, vehicle, walk, eta,
          score: eta + (driver.activity === 'Sleeping' ? (taxiNightOwl(driver) ? 4 : 10) : 0)
            + Math.max(0, 30 - driver.needs.energy) / 10 };
      })).sort((a, b) => a.score - b.score);
      pair = rescuePairs[0];
      if (pair) {
        // Wake / free the rescue driver for duty.
        if (pair.driver.vehicle && pair.driver.vehicle !== pair.vehicle.id) {
          const own = this.state.vehicles.find(v => v.id === pair.driver.vehicle);
          if (own && own.driver === pair.driver.id) delete own.driver;
          delete pair.driver.vehicle;
          if (pair.driver.zone !== 'town') {
            const door = building(pair.driver.zone)?.door;
            pair.driver.zone = 'town';
            if (door) Object.assign(pair.driver, door);
          }
        }
        delete pair.driver.ridingVehicleId;
        pair.driver.urgentNeed = undefined;
        if (pair.vehicle.driver && pair.vehicle.driver !== pair.driver.id) delete pair.vehicle.driver;
      }
    }
    if (!pair) return;
    // Release whatever the driver was sitting in / doing: another fleet
    // vehicle at a stand, a restaurant table, a leisure seat.
    if (pair.driver.vehicle && pair.driver.vehicle !== pair.vehicle.id) {
      const old = this.state.vehicles.find(v => v.id === pair.driver.vehicle);
      if (old && old.driver === pair.driver.id) delete old.driver;
      delete pair.driver.vehicle;
    }
    delete pair.driver.diningUntil; delete pair.driver.seatedAt;
    delete pair.driver.mealSlot; delete pair.driver.leisure;
    ride.driverId = pair.driver.id; ride.vehicleId = pair.vehicle.id;
    ride.stage = 'collecting_driver'; ride.stageAt = this.state.minutes; ride.lastProgressAt = this.state.minutes;
    this.hooks.stop(pair.driver.id); this.legs.delete(`walk-${pair.driver.id}`);
    pair.driver.activity = pair.driver.vehicle === pair.vehicle.id ? 'Driving a taxi to a booked pickup' : 'Sprinting to collect the taxi for a pickup';
    if (pair.driver.vehicle === pair.vehicle.id) { ride.stage = 'to_pickup'; }
    ride.etaMinutes = Math.max(1, Math.ceil(pair.eta)); this.hooks.say(ride.passengerId, `${pair.driver.name} is collecting your taxi (ETA ~${ride.etaMinutes} min). OTP ${ride.otp || ''} driver ko batao. Walk to the pickup bay shown in Taxi.`);
  }

  private board(ride: TaxiRide, passenger: Actor): string {
    const vehicle = this.state.vehicles.find(item => item.id === ride.vehicleId);
    if (!vehicle || (ride.stage !== 'waiting_pickup' && ride.stage !== 'to_pickup') || distance(vehicle, ride.pickup) > 8) return 'Your taxi has not reached the pickup bay yet.';
    if ((passenger.zone !== 'town' || (distance(passenger, vehicle) > 8 && distance(passenger, ride.pickup) > 8)) && !(ride.pickup.buildingId && passenger.zone === ride.pickup.buildingId)) return 'Walk beside your stopped taxi to board.';
    if (passenger.vehicle && passenger.vehicle !== vehicle.id) { const own = this.state.vehicles.find(item => item.id === passenger.vehicle); if (own && own.driver === passenger.id) { own.driver = undefined; own.parkingTarget = undefined; } passenger.vehicle = undefined; }
    if (passenger.vehicle || !this.healthy(passenger)) return 'You cannot board a taxi right now.';
    this.hooks.stop(passenger.id); this.legs.delete(`walk-${passenger.id}`);
    passenger.ridingVehicleId = vehicle.id; passenger.taxiRideId = ride.id;
    Object.assign(passenger, { zone: 'town', x: vehicle.x, y: vehicle.y, facing: vehicle.facing, activity: 'Riding in a taxi' });
    ride.boardedAt = this.state.minutes; ride.stage = 'to_destination'; ride.stageAt = this.state.minutes;
    ride.deadline = this.state.minutes + 180; ride.lastProgressAt = this.state.minutes; this.legs.delete(ride.id);
    return `On board. Your driver is taking you to ${building(ride.destinationId)?.name || ride.destinationId}.`;
  }

  private ledger(actor: Actor, amount: number, reason: string): void {
    this.state.ledger.push({ at: this.state.minutes, actor: actor.id, amount, reason });
    this.state.ledger = this.state.ledger.slice(-500);
  }

  /** A medic takes custody only after releasing the cab and reserved fare. */
  handoverToMedic(actor: Actor): void {
    const ride=this.state.taxiRides!.find(ride=>ride.passengerId===actor.id&&activeTaxiRide(ride));
    if(ride)this.finish(ride,'failed','Taxi ended for ambulance care. Your fare was refunded.',true);
  }

  private recordStat(ride: TaxiRide, outcome: 'completed'|'cancelled'|'failed', reason?: string): void {
    this.state.taxiStats ||= [];
    if (this.state.taxiStats.some(entry => entry.rideId === ride.id)) return;
    const at = outcome === 'completed' ? (ride.settledAt ?? ride.stageAt) : ride.stageAt;
    const category = outcome === 'completed' ? undefined
      : /cancelled by|You cancelled|urgent personal/i.test(reason || '') ? 'Passenger cancelled'
      : /offline/i.test(reason || '') ? 'Passenger offline'
      : /missed|pickup/i.test(reason || '') ? 'Missed pickup'
      : /blocked|route/i.test(reason || '') ? 'Route blocked'
      : /driver|unavailable|vehicle/i.test(reason || '') ? 'Driver/vehicle unavailable'
      : /emergency|ambulance|hospital|jail/i.test(reason || '') ? 'Emergency'
      : /time/i.test(reason || '') ? 'Timed out' : 'Other';
    this.state.taxiStats.push({ rideId: ride.id, day: Math.floor(at / 1440), at, passengerId: ride.passengerId,
      driverId: ride.driverId, outcome, fare: outcome === 'completed' ? ride.fare : 0,
      waitMinutes: Math.max(0, Math.round((ride.boardedAt ?? at) - ride.bookedAt)), reason, category });
    const cutoff = Math.floor(this.state.minutes / 1440) - 13;
    this.state.taxiStats = this.state.taxiStats.filter(entry => entry.day >= cutoff).slice(-600);
  }

  /** Driver/car trouble before boarding: release them and queue for another
   * cab instead of cancelling the passenger. Only give up after repeats. */
  private reassign(ride: TaxiRide, why: string): boolean {
    if (ride.boardedAt !== undefined || (ride.reassignments || 0) >= 12) return false;
    const driver = this.actor(ride.driverId || ''), vehicle = this.state.vehicles.find(v => v.id === ride.vehicleId);
    if (vehicle && vehicle.driver === ride.driverId) { delete vehicle.driver; delete vehicle.parkingTarget; }
    if (driver && driver.vehicle === ride.vehicleId) { delete driver.vehicle; driver.activity = 'Taxi trip reassigned'; }
    ride.driverId = undefined; ride.vehicleId = undefined; ride.stage = 'queued';
    ride.stageAt = this.state.minutes; ride.lastProgressAt = this.state.minutes;
    ride.deadline = this.state.minutes + 180; ride.reassignments = (ride.reassignments || 0) + 1;
    this.legs.delete(ride.id);
    this.hooks.say(ride.passengerId, `Taxi badal di gayi (${why}). Dusri taxi aa rahi hai, fare wahi rahega.`);
    this.dispatch(ride);
    return true;
  }

  private finish(ride: TaxiRide, stage: 'completed' | 'cancelled' | 'failed', message: string, refund: boolean): void {
    if (!activeTaxiRide(ride)) return;
    const passenger = this.actor(ride.passengerId), driver = this.actor(ride.driverId || '');
    const vehicle = this.state.vehicles.find(item => item.id === ride.vehicleId);
    if (passenger) {
      if (passenger.ridingVehicleId && vehicle) {
        const exit = this.exitPoint(vehicle);
        // Emergency actors may already have been taken to hospital or custody.
        if (passenger.zone === 'town' && passenger.hospitalUntil <= this.state.minutes && passenger.jailUntil <= this.state.minutes) Object.assign(passenger, exit);
      }
      delete passenger.ridingVehicleId; delete passenger.taxiRideId; this.hooks.stop(passenger.id);
      if (!passenger.hospitalUntil && !passenger.jailUntil) passenger.activity = stage === 'completed' ? 'Arrived by taxi' : 'Taxi booking ended';
      if (refund && ride.refundedAt === undefined && ride.settledAt === undefined) {
        if (ride.paidCash) this.hooks.transaction(passenger, ride.paidCash, 'Taxi fare refund');
        if (ride.paidBank) { passenger.bank += ride.paidBank; this.ledger(passenger, ride.paidBank, 'Taxi fare refund (bank)'); }
        ride.refundedAt = this.state.minutes;
      }
      this.hooks.say(passenger.id, message);
    }
    if (!refund && ride.settledAt === undefined) { ride.settledAt = this.state.minutes; if (ride.fare > 0) this.hooks.settleFare?.(ride.fare, ride); }
    if (driver) {
      const wasDriving = !!vehicle && driver.vehicle === vehicle.id && vehicle.driver === driver.id;
      const fitToDrive = !driver.hospitalUntil && !driver.jailUntil && driver.needs.health >= 30
        && (driver.intoxication?.level || 0) < 1 && !!vehicle && vehicle.fuel > 0 && vehicle.health > 25;
      this.hooks.stop(driver.id); this.legs.delete(`walk-${driver.id}`);
      if (wasDriving && fitToDrive && driver.zone === 'town') {
        // Stay with the cab: the next routine drives it back to Patel
        // Motors and parks in a bay. Exiting here left the taxi abandoned
        // at the drop-off while the driver walked across town to work.
        Object.assign(driver, { x: vehicle!.x, y: vehicle!.y, facing: vehicle!.facing });
        driver.activity = 'Returning taxi to Patel Motors';
      } else {
        if (vehicle && vehicle.driver === driver.id) { delete vehicle.driver; delete vehicle.parkingTarget; }
        if (wasDriving) delete driver.vehicle;
        if (!driver.hospitalUntil && !driver.jailUntil && driver.needs.health >= 6) {
          if (wasDriving && vehicle && driver.zone === 'town') Object.assign(driver, this.exitPoint(vehicle));
          driver.activity = 'Taxi trip finished';
        }
      }
    } else if (vehicle) { delete vehicle.driver; delete vehicle.parkingTarget; }
    ride.stage = stage; ride.stageAt = this.state.minutes; this.recordStat(ride, stage, stage === 'completed' ? undefined : message);
    // Keep the outcome on the ride so Taxi can show why it ended even if
    // the toast was missed or clipped behind the phone.
    if (stage !== 'completed') ride.failure = message;
    this.legs.delete(ride.id); this.legs.delete(`walk-${ride.passengerId}`);
    if (passenger && this.state.npcs[passenger.id] && stage === 'completed' && !ride.stopRequested) {
      const destination = building(ride.destinationId);
      if (destination) this.hooks.goal(passenger, destination.id, destination.interior.spawn, 'Walking in after the taxi ride');
    }
  }

  private exitPoint(vehicle: Vehicle): Point {
    for (const [dx, dy] of [[1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]]) {
      const point = { x: vehicle.x + dx, y: vehicle.y + dy };
      if (isOpen('town', point.x, point.y)) return point;
    }
    return standAt('town', vehicle);
  }

  /** Walk through actual exits, including after reloading an indoor pickup. */
  private walk(actor: Actor, target: Point, gm: number, activity: string, speed = 2.65): boolean {
    const room = actor.zone === 'town' ? undefined : building(actor.zone);
    const local = room ? room.interior.spawn : target;
    const key = `${actor.zone}:${local.x.toFixed(2)}:${local.y.toFixed(2)}`;
    let leg = this.legs.get(`walk-${actor.id}`);
    if (!leg || leg.key !== key) {
      const path = findPath(actor.zone, actor, local, this.hooks.props(actor.zone));
      if (!path.length) return false;
      leg = { key, points: path.map(point => ({ point, speed })) }; this.legs.set(`walk-${actor.id}`, leg);
    }
    actor.activity = activity;
    this.advance(actor, leg, gm);
    if (leg.points.length) return false;
    this.legs.delete(`walk-${actor.id}`);
    if (room) { actor.zone = 'town'; Object.assign(actor, room.door); return false; }
    return distance(actor, target) < .25;
  }

  private walkSpeeds = new Map<string, number>();
  private advance(actor: Actor, leg: Leg, gm: number): void {
    let time = gm, guard = 0;
    // Sprint/walk speed ramps up (and eases into the final point)
    // instead of snapping 0 -> full speed in one tick.
    let speed = this.walkSpeeds.get(actor.id) ?? 0;
    while (leg.points.length && time > 0 && guard++ < 400) {
      const next = leg.points[0], d = distance(actor, next.point);
      if (d < .001) { leg.points.shift(); continue; }
      const remaining = leg.points.reduce((sum, node, i) =>
        sum + distance(i === 0 ? actor : leg.points[i - 1].point, node.point), 0);
      const target = Math.min(next.speed, Math.max(.8, Math.sqrt(2 * 16 * Math.max(0, remaining - .05))));
      const dt = Math.min(time, .02);
      speed += Math.max(-16 * dt, Math.min(16 * dt, target - speed));
      const step = Math.min(d, dt * speed), dx = (next.point.x - actor.x) / d, dy = (next.point.y - actor.y) / d;
      // Never walk onto a roof: diagonal hops slide along the wall
      // instead of cutting through the building footprint.
      const nx = actor.x + dx * step, ny = actor.y + dy * step;
      if (actor.zone === 'town' && !isOpen('town', nx, ny) && isOpen('town', actor.x, actor.y)) {
        if (isOpen('town', nx, actor.y)) actor.x = nx;
        else if (isOpen('town', actor.x, ny)) actor.y = ny;
        else { leg.points.shift(); continue; }
      } else { actor.x = nx; actor.y = ny; }
      time -= dt;
      actor.facing = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up';
      if (step >= d - .001) leg.points.shift();
    }
    this.walkSpeeds.set(actor.id, leg.points.length ? speed : 0);
  }

  /** Reverse + sidestep out of a head-on/side-by-side deadlock, then the
   *  original route resumes. Points are verified open (never a roof). */
  private reverseSidestep(ride: TaxiRide, leg: Leg, heading: number): boolean {
    const vehicle = this.state.vehicles.find(v => v.id === ride.vehicleId);
    if (!vehicle) return false;
    for (const sideSign of [1, -1, 0]) {
      const back = { x: vehicle.x - Math.cos(heading) * 2.4, y: vehicle.y - Math.sin(heading) * 2.4 };
      const side = { x: back.x + Math.sin(heading) * 1.7 * sideSign, y: back.y - Math.cos(heading) * 1.7 * sideSign };
      const points = sideSign === 0 ? [back] : [back, side];
      if (points.every(point => isOpen('town', point.x, point.y) && !insideBuildingFootprint(point))) {
        leg.points.unshift(...points.map(point => ({ point, speed: 2.2 })));
        this.maneuverUntil.set(ride.id, this.state.minutes + 1.2);
        this.yieldSince.delete(ride.id);
        this.deadlockSamples.delete(ride.id);
        return true;
      }
    }
    return false;
  }

  /** Traffic-aware driving with a real acceleration model: keep-left
   *  lane line, separation steering (exactly one of a head-on pair
   *  yields), continuous pedestrian braking, pure-pursuit steering at a
   *  lookahead point, bounded turn rate, roof guard, and
   *  reverse+sidestep if yielding/deadlocked too long.
   *
   *  Smoothness (the atak-atak bug): speed is stateful per ride and
   *  chases its target under accel/decel limits, so braking for a
   *  pedestrian or a corner eases in and out instead of snapping
   *  7.5 -> 0 -> 7.5 tiles/min between 20 Hz packets. Steering aims at
   *  a lookahead point along the leg instead of each dense grid
   *  waypoint, so corners sweep instead of zig-zagging. */
  private driveAdvance(ride: TaxiRide, driver: Actor, vehicle: Vehicle, leg: Leg, gm: number): void {
    const ACCEL = 11, DECEL = 17; // tiles/min per game-minute
    const JERK = 85; // accel itself ramps: no instant +11 -> -17 flip
    const origin = { x: driver.x, y: driver.y };
    const previousHeading = this.headings.get(ride.id);
    let speed = this.speeds.get(ride.id) ?? 0;
    let time = gm, guard = 0;
    while (leg.points.length && time > 1e-9 && guard++ < 400) {
      const next = leg.points[0], d = distance(driver, next.point);
      const street = next.speed > 3;
      // Capture radius scales with speed: at 7.5 tiles/min the turn
      // radius is ~3 tiles, so a fixed .55 capture made cabs orbit a
      // waypoint forever (circling in one place).
      const capture = street ? Math.max(.55, speed * .24) : .05;
      if (d < capture) { leg.points.shift(); continue; }
      const knownHeading = this.headings.get(ride.id);
      if (street && knownHeading !== undefined && d < Math.max(1.7, speed * .4)
        && (next.point.x - driver.x) * Math.cos(knownHeading) + (next.point.y - driver.y) * Math.sin(knownHeading) < -.15) {
        leg.points.shift(); continue;
      }
      // Pure pursuit: aim lookahead tiles along the leg (through dense
      // grid waypoints) so the cab cuts a smooth arc through corners.
      // The final parking approach keeps aiming at the exact bay point.
      const lookahead = street ? Math.max(1.4, Math.min(3.2, speed * .38)) : 0;
      let aimPoint = next.point, remaining = lookahead, cursor: Point = driver;
      for (const node of lookahead > 0 ? leg.points : []) {
        const seg = distance(cursor, node.point);
        if (seg >= remaining) {
          const t = seg > 0 ? remaining / seg : 0;
          aimPoint = { x: cursor.x + (node.point.x - cursor.x) * t, y: cursor.y + (node.point.y - cursor.y) * t };
          break;
        }
        remaining -= seg; cursor = node.point; aimPoint = node.point;
      }
      const aimDist = Math.max(.001, distance(driver, aimPoint));
      let dirX = (aimPoint.x - driver.x) / aimDist, dirY = (aimPoint.y - driver.y) / aimDist;
      let speedFactor = 1;
      const maneuvering = (this.maneuverUntil.get(ride.id) || 0) > this.state.minutes;
      if (street && !maneuvering) {
        const aim = laneOffsetPoint(driver, aimPoint, laneOffsetForVehicle(vehicle));
        const sep = separationSteering({ ...vehicle, x: driver.x, y: driver.y }, aim.x - driver.x, aim.y - driver.y,
          this.state.vehicles.filter(other => other.id !== vehicle.id && other.zone === 'town'
            && distance(other, driver) < (other.driver ? 3.4 : 1.6)));
        dirX = sep.dirX; dirY = sep.dirY; speedFactor = sep.speedFactor;
        const ped = pedestrianAvoidance(driver, dirX, dirY,
          [...Object.values(this.state.players), ...Object.values(this.state.npcs)]
            .filter(o => o.id !== driver.id && o.id !== ride.passengerId && o.zone === 'town' && !o.vehicle && !o.ridingVehicleId && distance(o, driver) < 3.8));
        if (ped.blockerId) { dirX = ped.dirX; dirY = ped.dirY; speedFactor = Math.min(speedFactor, ped.speedFactor); }
      }
      // Traffic factor low-pass: a pedestrian/car entering or leaving
      // the avoidance radius eases braking in/out instead of stepping
      // it. A hard-stop factor 0 stays 0 (full DECEL via jerk limit).
      if (speedFactor > 0) {
        const prevFactor = this.factors.get(ride.id) ?? speedFactor;
        speedFactor = prevFactor + (speedFactor - prevFactor) * (1 - Math.exp(-Math.min(time, .02) / .16));
        this.factors.set(ride.id, speedFactor);
      } else this.factors.set(ride.id, 0);
      // Target speed: leg speed x traffic factor, eased for sharp
      // heading changes and for the final approach into the bay.
      const desired = Math.atan2(dirY, dirX);
      let heading = this.headings.get(ride.id) ?? desired;
      const diff = ((desired - heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      // Slow right down for sharp heading changes: at full street speed
      // the turn radius overshoots the avenue and the vehicle circles
      // the corner for minutes (observed on the west bike stand exit).
      let target = next.speed * speedFactor * Math.max(.38, Math.cos(diff));
      // Stall-escape manoeuvre: creep through the crowd, never charge it.
      if (maneuvering) target = Math.min(target, 3.2);
      const legRemaining = leg.points.reduce((sum, node, i) =>
        sum + distance(i === 0 ? driver : leg.points[i - 1].point, node.point), 0);
      if (legRemaining < 6) target = Math.min(target, Math.max(.7, Math.sqrt(2 * DECEL * Math.max(0, legRemaining - .1))));
      if (speedFactor <= 0) {
        // Yielding / hard brake: decelerate to a hold, then
        // reverse+sidestep if held too long (deadlock escape).
        const since = this.yieldSince.get(ride.id) ?? this.state.minutes;
        this.yieldSince.set(ride.id, since);
        if (this.state.minutes - since >= 2.5 && speed < .4) {
          if (this.reverseSidestep(ride, leg, heading)) { speed = 0; continue; }
          this.yieldSince.set(ride.id, this.state.minutes);
        }
      } else this.yieldSince.delete(ride.id);
      // Integrate in small slices so accel/steering stay stable at any
      // tick size (0.05 game-min live, 0.25 in tests, coarse fast-fwd).
      const dt = Math.min(time, .02);
      // Jerk-limited acceleration: chase the target speed with an
      // acceleration that itself ramps, so pull-away and braking feel
      // like a real car instead of a speed graph with corners.
      let accel = this.accels.get(ride.id) ?? 0;
      const wanted = Math.max(-DECEL, Math.min(ACCEL, (target - speed) / Math.max(dt, .05)));
      accel += Math.max(-JERK * dt, Math.min(JERK * dt, wanted - accel));
      const beforeSpeed = speed;
      speed += accel * dt;
      if ((beforeSpeed - target) * (speed - target) <= 0 && Math.abs(target - beforeSpeed) < Math.abs(accel * dt)) {
        speed = target; accel = 0;
      }
      speed = Math.max(0, speed);
      this.accels.set(ride.id, accel);
      if (speed < .01 && target <= 0) { speed = 0; this.accels.set(ride.id, 0); break; }
      // Turn rate ramps too: heading sweeps into corners.
      const maxRate = street ? 2.4 : 3.2;
      let turnRate = this.turnRates.get(ride.id) ?? 0;
      const wantedRate = Math.max(-maxRate, Math.min(maxRate, diff / Math.max(dt, .05)));
      turnRate += Math.max(-9 * dt, Math.min(9 * dt, wantedRate - turnRate));
      let turn = turnRate * dt;
      if (Math.abs(turn) > Math.abs(diff)) { turn = diff; turnRate = diff / dt; }
      this.turnRates.set(ride.id, turnRate);
      heading += turn;
      this.headings.set(ride.id, heading);
      const step = speed * dt;
      const nx = driver.x + Math.cos(heading) * step, ny = driver.y + Math.sin(heading) * step;
      if (!isOpen('town', nx, ny) && isOpen('town', driver.x, driver.y)) {
        if (isOpen('town', nx, driver.y)) driver.x = nx;
        else if (isOpen('town', driver.x, ny)) driver.y = ny;
        else { speed = 0; break; }
      } else { driver.x = nx; driver.y = ny; }
      time -= dt;
      driver.facing = Math.abs(Math.cos(heading)) > Math.abs(Math.sin(heading))
        ? Math.cos(heading) > 0 ? 'right' : 'left' : Math.sin(heading) > 0 ? 'down' : 'up';
      if (distance(driver, next.point) < capture) leg.points.shift();
    }
    this.speeds.set(ride.id, leg.points.length ? speed : 0);
    // Circling escape: lots of travel, almost no net movement over a
    // window = orbiting a waypoint/block. Rebuild the route from
    // wherever the cab actually is instead of looping forever.
    {
      const win = this.loopWindows.get(ride.id);
      const moved = distance(origin, driver);
      if (!win || this.state.minutes - win.at >= 3) {
        this.loopWindows.set(ride.id, { at: this.state.minutes, x: driver.x, y: driver.y, travelled: moved });
      } else {
        win.travelled += moved;
        const net = Math.hypot(driver.x - win.x, driver.y - win.y);
        if (this.state.minutes - win.at >= 2 && win.travelled > 7 && net < 2.2 && leg.points.length) {
          this.loopEscapes.add(ride.id);
          this.loopWindows.delete(ride.id);
        }
      }
    }
    if (leg.points.length && leg.points[0].speed > 3) {
      const heading = this.headings.get(ride.id) ?? 0;
      const check = updateDeadlock(this.deadlockSamples.get(ride.id), driver, distance(origin, driver), heading, previousHeading, this.state.minutes);
      this.deadlockSamples.set(ride.id, check.sample);
      if (check.deadlocked) {
        const others = this.state.vehicles.filter(other => other.id !== vehicle.id && other.zone === 'town' && other.driver && distance(other, driver) < 4);
        const iYield = !others.length || others.some(other => trafficPriority(other) > trafficPriority(vehicle));
        if (iYield) this.reverseSidestep(ride, leg, heading);
        else this.deadlockSamples.delete(ride.id);
      }
    }
  }

  private drive(ride: TaxiRide, driver: Actor, vehicle: Vehicle, bay: VehicleParking, gm: number): boolean {
    // A car parked by someone else since booking cannot share the reserved bay.
    if (distance(vehicle, bay) < 16 && this.state.vehicles.some(other => other.id !== vehicle.id && other.zone === 'town' && !other.driver && distance(other, bay) < 4.6)) {
      let alternate = freeBay(this.state, ride.stage === 'to_pickup' ? ride.pickup : ride.stopRequested ? vehicle : ride.destinationId, vehicle.id, ride.id);
      // freeBay can hand back the same blocked bay; a roadside stop a
      // few tiles away beats orbiting the blocked bay forever. Only
      // accept an alternate that is itself clear of parked vehicles —
      // flip-flopping between two blocked bays rebuilt the leg every
      // tick and the cab oscillated in place.
      const clear = (candidate?: VehicleParking) => !!candidate && distance(candidate, bay) > 1
        && !this.state.vehicles.some(other => other.id !== vehicle.id && other.zone === 'town'
          && !other.driver && distance(other, candidate) < 4.6);
      if (!clear(alternate))
        alternate = chooseRoadsideStop(this.state, ride.stage === 'to_pickup' ? ride.pickup : ride.destinationId, vehicle.id);
      if (clear(alternate)) {
        if (ride.stage === 'to_pickup') ride.pickup = copyBay(alternate!); else ride.dropoff = copyBay(alternate!);
        this.legs.delete(ride.id); bay = alternate!;
      }
    }
    const key = `${bay.x}:${bay.y}`;
    let leg = this.legs.get(ride.id);
    if (!leg || leg.key !== key) {
      const nodes: { point: Point; speed: number }[] = [];
      const append = (points: Point[], speed: number) => points.forEach(point => nodes.push({ point, speed }));
      // A reload during the final slow parking manoeuvre continues into its bay.
      const finalConnector = !isRoadPoint(vehicle) && distance(vehicle, bay) <= 12 ? parkingConnector(vehicle, bay) : [];
      if (distance(vehicle, bay) < .15) return true;
      const connectorSpeed = ['motorcycle', 'bike', 'scooter', 'auto'].includes(vehicle.kind) ? 3.4 : 2.2;
      if (finalConnector.length && vehicle.parkingTarget && distance(vehicle.parkingTarget, bay) < .1) append(finalConnector, connectorSpeed);
      else {
        const start = isRoadPoint(vehicle) ? vehicle : vehicle.parking?.road || closestOnRoad(vehicle);
        if (!isRoadPoint(vehicle)) {
          const connector = parkingConnector(vehicle, start); if (!connector.length) return false;
          append(connector, connectorSpeed);
        }
        const street = findPath('town', start, bay.road, undefined, true), park = parkingConnector(bay.road, bay);
        if (!street.length || !park.length) return false;
        append(street, vehicleSpeed(vehicle.kind)); append(park, connectorSpeed);
      }
      leg = { key, points: nodes }; this.legs.set(ride.id, leg); vehicle.parkingTarget = copyBay(bay); delete vehicle.parking;
    }
    // Final creep into the bay: pure-pursuit steering can orbit a bay
    // point a few tiles away forever (observed at the office drop-off),
    // so the last tiles are a direct slow approach, then park.
    if (distance(vehicle, bay) <= 3.8) {
      const d = distance(driver, bay);
      if (d <= .12) {
        Object.assign(driver, { x: bay.x, y: bay.y, facing: bay.facing });
        Object.assign(vehicle, { x: bay.x, y: bay.y, facing: bay.facing, zone: 'town' });
        rememberParkedVehicle(this.state, vehicle, copyBay(bay));
        delete vehicle.parkingTarget; this.legs.delete(ride.id);
        this.routeProgress.delete(ride.id); this.speeds.set(ride.id, 0);
        ride.lastProgressAt = this.state.minutes;
        return true;
      }
      const creepSpeed = Math.max(2.2, (this.speeds.get(ride.id) ?? 2.2) - 17 * gm);
      this.speeds.set(ride.id, creepSpeed);
      const step = Math.min(Math.max(d - .1, 0), creepSpeed * gm);
      driver.x += (bay.x - driver.x) / d * step;
      driver.y += (bay.y - driver.y) / d * step;
      Object.assign(vehicle, { x: driver.x, y: driver.y, facing: driver.facing, zone: 'town' });
      ride.lastProgressAt = this.state.minutes;
      return false;
    }
    const origin = { x: driver.x, y: driver.y };
    this.driveAdvance(ride, driver, vehicle, leg, gm);
    Object.assign(vehicle, { x: driver.x, y: driver.y, facing: driver.facing, zone: 'town' });
    if (this.loopEscapes.delete(ride.id)) {
      // Drop the stale leg + heading; next tick rebuilds a fresh route
      // from the cab's real position (connector if off-road).
      this.legs.delete(ride.id);
      this.headings.delete(ride.id);
      this.turnRates.delete(ride.id);
      this.deadlockSamples.delete(ride.id);
      return false;
    }
    if (distance(origin, driver) > .001) vehicle.fuel = Math.max(0, vehicle.fuel - gm * .025);
    // Stall watchdog: circling/yielding in a crowd (the cafe avenue
    // gridlock that held a noon pickup for ~60 game-minutes) is motion
    // without progress, so progress means the remaining route actually
    // shrinking. No real progress for 3 game-minutes: drop the leg,
    // rebuild the route from here, and push through the crowd at
    // manoeuvre speed (separation/pedestrian yielding paused) instead
    // of yielding forever. lastProgressAt only advances on real
    // progress, so the reroute/reassign logic in tick() also sees it.
    if (leg.points.length) {
      const remaining = leg.points.reduce((sum, node, i) =>
        sum + distance(i === 0 ? driver : leg.points[i - 1].point, node.point), 0);
      const best = this.routeProgress.get(ride.id);
      if (!best || remaining < best.remaining - 1.5) {
        this.routeProgress.set(ride.id, { remaining, at: this.state.minutes });
        ride.lastProgressAt = this.state.minutes;
      } else if (remaining > 4 && this.state.minutes - best.at >= 3) {
        this.routeProgress.delete(ride.id);
        this.legs.delete(ride.id);
        this.headings.delete(ride.id);
        this.turnRates.delete(ride.id);
        this.deadlockSamples.delete(ride.id);
        this.yieldSince.delete(ride.id);
        this.maneuverUntil.set(ride.id, this.state.minutes + 4);
        ride.lastProgressAt = this.state.minutes;
        return false;
      }
      return false;
    }
    this.routeProgress.delete(ride.id);
    rememberParkedVehicle(this.state, vehicle, copyBay(bay)); driver.facing = bay.facing;
    delete vehicle.parkingTarget; this.legs.delete(ride.id);
    return true;
  }

  tick(gameMinutes: number): void {
    if (this.state.speed <= 0 || !Number.isFinite(gameMinutes) || gameMinutes <= 0) return;
    const now = this.state.minutes;
    // Players first, then oldest booking: a player never waits behind a
    // 20-deep NPC nightlife queue.
    for (const ride of this.state.taxiRides!.filter(r => r.stage === 'queued')
      .sort((a, b) => (this.state.players[b.passengerId] ? 1 : 0) - (this.state.players[a.passengerId] ? 1 : 0) || a.bookedAt - b.bookedAt)) this.dispatch(ride);
    for (const ride of this.state.taxiRides!.filter(activeTaxiRide)) {
      if (ride.driverId && this.state.players[ride.driverId]) continue; // player gig ride: player drives manually
      const passenger = this.actor(ride.passengerId);
      if (!passenger) { this.finish(ride, 'failed', 'Passenger unavailable.', true); continue; }
      if (passenger.online === false && ride.boardedAt === undefined) { this.finish(ride, 'cancelled', 'Your taxi was cancelled and refunded while you were offline.', true); continue; }
      if ((passenger.jailUntil||0) > now || (passenger.hospitalUntil||0) > now || passenger.needs.health < 6) { this.finish(ride, 'failed', 'Taxi stopped for your emergency. Your fare was refunded.', true); continue; }
      // NPC max wait: still queued (no driver) after 90 min, or unboarded
      // past the 240-min hard cap, refund and walk. A dispatched cab that
      // is still coming is waited for; a cab visibly close near the cap
      // earns one 15-minute patience extension.
      if (this.state.npcs[passenger.id] && ride.boardedAt === undefined && !ride.waitExtendedAt
        && now - ride.bookedAt >= NPC_TAXI_HARD_WAIT_MINUTES - 5 && (ride.etaMinutes ?? 99) <= 12
        && (ride.stage === 'collecting_driver' || ride.stage === 'to_pickup')) ride.waitExtendedAt = now;
      if (this.state.npcs[passenger.id] && ride.boardedAt === undefined
        && ((ride.stage === 'queued' && now - ride.bookedAt >= NPC_TAXI_MAX_WAIT_MINUTES)
          || now - ride.bookedAt >= NPC_TAXI_HARD_WAIT_MINUTES + (ride.waitExtendedAt ? 15 : 0))) {
        const destination = building(ride.destinationId);
        this.finish(ride, 'cancelled', 'Taxi bahut der se aayi, paisa wapas — paidal ja raha/rahi hoon.', true);
        if (destination) this.hooks.goal(passenger, destination.id, destination.interior.spawn, 'Walking after taxi wait timed out');
        continue;
      }
      if (ride.boardedAt === undefined && ride.vehicleId) {
        const cab = this.state.vehicles.find(v => v.id === ride.vehicleId);
        const drv = this.actor(ride.driverId || '');
        if (cab) {
          const collect = ride.stage === 'collecting_driver' && drv
            ? this.collectEtaMinutes(drv, cab) : 0;
          ride.etaMinutes = ride.stage === 'waiting_pickup' ? 0
            : Math.max(1, Math.ceil(collect + this.driveEtaMinutes(cab, ride.pickup)));
        }
      }
      if (now > ride.deadline) {
        // Queued / en-route rides never expire just because both cabs were
        // busy (mass commute). Only a genuinely missed pickup ends a ride.
        if (ride.stage === 'waiting_pickup') {
          const vehicle = this.state.vehicles.find(v => v.id === ride.vehicleId);
          const near = vehicle && passenger.zone === 'town' && distance(passenger, vehicle) <= 20;
          if (near || passenger.zone === ride.pickup.buildingId) { ride.deadline = now + 15; }
          else { this.finish(ride, 'failed', 'Missed pickup: taxi waited 30 minutes at the pickup bay. Your fare was refunded.', true); continue; }
        } else ride.deadline = now + 60;
      }
      if (this.state.npcs[passenger.id] && ride.boardedAt === undefined) {
        this.walk(passenger, ride.pickup, gameMinutes, 'Walking to the taxi pickup bay');
      }
      if (ride.boardedAt === undefined && ['queued','collecting_driver','to_pickup'].includes(ride.stage)
        && now - (ride.pickupUpdatedAt ?? ride.bookedAt) >= 5) {
        const origin = passenger.zone === 'town' ? passenger : building(passenger.zone)?.door;
        if (origin && distance(origin, ride.pickup) > 28) {
          const bay = freeBay(this.state, passenger.zone === 'town' ? passenger : passenger.zone, ride.vehicleId || `taxi-${ride.id}`, ride.id);
          if (bay) { ride.pickup = copyBay(bay); ride.pickupUpdatedAt = now; this.legs.delete(ride.id);
            this.hooks.say(passenger.id, 'Pickup point tumhari nayi jagah ke paas update kar diya gaya hai.'); }
        }
      }
      if (ride.stage === 'queued') { this.dispatch(ride); continue; }
      const driver = this.actor(ride.driverId || ''), vehicle = this.state.vehicles.find(item => item.id === ride.vehicleId);
      // Duty lock: an assigned driver finishes the ride. Shift ending,
      // rest window, sleep or an urgent personal need never cancels or
      // reassigns mid-ride (think() also returns early for them, so no
      // sleep/meal routine can claim them); only a real emergency —
      // jail, hospital, critical health, wanted, drunk — breaks it.
      const driverBad = !driver || !this.healthy(driver) || driver.wanted || (driver.intoxication?.level || 0) >= 1;
      const vehicleBad = !vehicle || vehicle.health < 5 || vehicle.fuel <= 0 || vehicle.zone !== 'town';
      if (driverBad || vehicleBad) {
        if (this.reassign(ride, driverBad ? 'driver unavailable' : 'vehicle unavailable')) continue;
        this.finish(ride, 'failed', 'Taxi driver/vehicle unavailable repeatedly. Your fare was refunded.', true); continue;
      }
      if (!driver || !vehicle) continue;
      if (driver.activity === 'Sleeping') driver.activity = 'Sprinting to collect the taxi for a pickup';
      if (ride.stage === 'collecting_driver') {
        const before = { x: driver.x, y: driver.y };
        if (vehicle.driver && vehicle.driver !== driver.id) { if (!this.reassign(ride, 'cab taken by another driver')) this.finish(ride, 'failed', 'Taxi unavailable repeatedly. Fare refunded.', true); continue; }
        // Final approach beside the vehicle: walk the last tiles at
        // sprint speed and board (the path-walk completion check used
        // to stall here for 30+ game-minutes; snapping in from 1.6
        // tiles read as a 30 tiles/min lurch).
        if (driver.zone === 'town' && distance(driver, vehicle) <= 1.6 && distance(driver, vehicle) > .3) {
          const d = distance(driver, vehicle), step = Math.min(d - .25, TAXI_DRIVER_SPRINT_SPEED * gameMinutes);
          driver.x += (vehicle.x - driver.x) / d * step;
          driver.y += (vehicle.y - driver.y) / d * step;
          driver.activity = 'Sprinting to collect the taxi for a pickup';
          ride.lastProgressAt = now;
          continue;
        }
        if ((driver.zone === 'town' && distance(driver, vehicle) <= .3)
          || this.walk(driver, vehicle, gameMinutes, 'Sprinting to collect the taxi for a pickup',
            TAXI_DRIVER_SPRINT_SPEED * (driver.zone !== 'town'
              && (building(driver.zone)?.interior.width || 0) * (building(driver.zone)?.interior.height || 0) > 900 ? 2 : 1))) {
          this.hooks.stop(driver.id); driver.vehicle = vehicle.id; vehicle.driver = driver.id;
          driver.zone = 'town'; Object.assign(driver, { x: vehicle.x, y: vehicle.y });
          ride.stage = 'to_pickup'; ride.stageAt = now; ride.lastProgressAt = now;
        } else if (distance(before, driver) > .001) ride.lastProgressAt = now;
        else if (now - (ride.lastProgressAt ?? ride.stageAt) > 12) {
          if (this.reassign(ride, 'driver could not reach the cab')) continue;
          this.finish(ride, 'failed', 'Taxi driver could not reach the cab. Fare refunded.', true);
        }
        continue;
      }
      if (driver.vehicle !== vehicle.id || vehicle.driver !== driver.id) {
        if (this.reassign(ride, 'driver left the cab')) continue;
        this.finish(ride, 'failed', 'Your taxi driver is unavailable. Fare refunded.', true); continue;
      }
      if (ride.stage === 'to_pickup') {
        driver.activity = 'Driving a taxi to a booked pickup';
        if (this.drive(ride, driver, vehicle, ride.pickup, gameMinutes)) {
          ride.stage = 'waiting_pickup'; ride.stageAt = now; ride.arrivedAt = now; ride.deadline = now + 30;
          driver.activity = 'Waiting at the taxi pickup bay';
          this.hooks.say(passenger.id, taxiDriverText(driver, `Your taxi has arrived. ${driver.name} OTP poochega/poochegi — paas jaakar Taxi app me 4 options me se apna OTP chuno.`));
        }
      } else if (ride.stage === 'waiting_pickup') {
        const near = (passenger.zone === 'town' && (distance(passenger, vehicle) <= 8 || distance(passenger, ride.pickup) <= 8)) || passenger.zone === ride.pickup.buildingId;
        if (this.state.players[passenger.id]) {
          // Player: no auto-board. The driver asks for the OTP and the
          // ride starts only after the correct pick in the Taxi app.
          driver.activity = near ? 'Asking the passenger for the OTP' : 'Waiting at the taxi pickup bay';
          if (near && ride.otpAskedAt === undefined) {
            ride.otpAskedAt = now;
            this.hooks.say(passenger.id, `${driver.name}: "OTP batao, phir chalte hain." Taxi app me 4 options me se apna OTP chuno.`);
          }
        } else {
          driver.activity = 'Waiting at the taxi pickup bay';
          if (near) this.board(ride, passenger);
        }
      } else if (ride.stage === 'to_destination') {
        driver.activity = 'Driving a taxi passenger';
        if (this.drive(ride, driver, vehicle, ride.dropoff, gameMinutes)) { ride.stage = 'dropping_off'; ride.stageAt = now; }
      } else if (ride.stage === 'dropping_off') {
        this.finish(ride, 'completed', ride.stopRequested ? 'Taxi stopped safely. Your booked fare has been settled.' : `Arrived near ${building(ride.destinationId)?.name || ride.destinationId}. Your fare has been settled.`, false);
      }
      if (passenger.ridingVehicleId === vehicle.id) Object.assign(passenger, { zone: 'town', x: vehicle.x, y: vehicle.y, facing: vehicle.facing, activity: 'Riding in a taxi' });
      if (['to_pickup', 'to_destination'].includes(ride.stage) && now - (ride.lastProgressAt ?? ride.stageAt) > 6) {
        ride.reroutes = (ride.reroutes || 0) + 1; ride.lastProgressAt = now; this.legs.delete(ride.id);
        const target = ride.stage === 'to_pickup' ? ride.pickup : ride.dropoff;
        const alternate = freeBay(this.state, ride.stage === 'to_pickup' ? (passenger.zone === 'town' ? passenger : passenger.zone) : ride.destinationId, vehicle.id, ride.id);
        if (alternate && distance(alternate, target) > 1) { if (ride.stage === 'to_pickup') ride.pickup = copyBay(alternate); else ride.dropoff = copyBay(alternate); }
        if (ride.reroutes > 3 && !this.reassign(ride, 'route blocked')) this.finish(ride, 'failed', 'The taxi route stayed blocked after rerouting. Your fare was refunded.', true);
      }
    }
    // Keep outstanding trips and a short receipt history without dropping escrow.
    const finished = this.state.taxiRides!.filter(ride => !activeTaxiRide(ride));
    if (finished.length > 40) {
      const remove = new Set(finished.slice(0, finished.length - 40).map(ride => ride.id));
      this.state.taxiRides = this.state.taxiRides!.filter(ride => !remove.has(ride.id));
    }
  }
}

/** Taxi collection and physical passenger journeys count as real paid duty. */
export function taxiOnDuty(state: WorldState, actor: Actor): boolean {
  return actor.job === 'Taxi driver' && !!state.taxiRides?.some(ride => activeTaxiRide(ride) && ride.driverId === actor.id);
}

/**
 * Settle a completed fare: 70% to the driver who did the trip, 30% to the
 * Patel Motors taxi company till. The money was already reserved from the
 * passenger at booking, so this only moves it — nothing is minted.
 */
export function settleTaxiFare(state: WorldState, fare: number, ride: TaxiRide): { driverShare: number; companyShare: number } {
  // Idempotent: the split recorded on the ride is the paid marker, so a
  // reload/retry can never pay the driver (or the till) twice.
  if (ride.driverShare !== undefined && ride.companyShare !== undefined)
    return { driverShare: ride.driverShare, companyShare: ride.companyShare };
  const driver = ride.driverId ? state.players[ride.driverId] || state.npcs[ride.driverId] : undefined;
  // No driver on record: the whole fare stays with the company till
  // instead of the 70% share vanishing.
  const driverShare = driver ? Math.round(fare * TAXI_DRIVER_SHARE) : 0;
  const companyShare = fare - driverShare;
  if (driver && driverShare > 0) {
    // Driver share is earned income: single salary tax to Community Aid
    // (company share separately enters the business-tax base below).
    const aid = state.communityAid ??= createCommunityAid();
    const tax = retainSalaryTax(aid, Math.floor(state.minutes / 1440), driver, driverShare);
    const net = driverShare - tax;
    driver.bank += net;
    driver.earnedIncome = (driver.earnedIncome || 0) + driverShare;
    state.ledger.push({ at: state.minutes, actor: driver.id, amount: net,
      reason: `Taxi fare earnings (70% driver share · gross ₹${driverShare} · salary tax ${Math.round(salaryTaxRateOf(aid) * 100)}% ₹${tax} to Community Aid · net ₹${net})` });
  }
  state.stock ||= {};
  const till = state.stock.garage ||= {};
  if (companyShare > 0) {
    till.cash = (till.cash || 0) + companyShare;
    // Patel Motors' share is business revenue in the Community Aid tax base.
    recordBusinessRevenue(state, 'garage', companyShare);
    state.ledger.push({ at: state.minutes, actor: 'garage', amount: companyShare, reason: 'Taxi fare company share (30% Patel Motors till)' });
  }
  ride.driverShare = driverShare; ride.companyShare = companyShare;
  state.ledger = state.ledger.slice(-500);
  return { driverShare, companyShare };
}

/** Town-tile coordinates for an actor who may be indoors (door point). */
function townCoords(actor: Actor | undefined, fallback: Point): { x: number; y: number; zone: string } {
  if (!actor) return { x: fallback.x, y: fallback.y, zone: 'town' };
  if (actor.zone === 'town') return { x: actor.x, y: actor.y, zone: 'town' };
  const door = building(actor.zone)?.door;
  return door ? { x: door.x, y: door.y, zone: actor.zone } : { x: fallback.x, y: fallback.y, zone: actor.zone };
}
const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Compact live telemetry for the passenger's snapshot, mirroring
 * foodOrderTracking: the active taxi/driver coordinates ride along in
 * every snapshot even when the cab is far outside the viewport culling
 * radius. Pickup/drop-off coordinates are always present; driver and
 * vehicle coordinates appear as soon as a driver is assigned (a queued
 * ride with every cab busy has no taxi to locate yet).
 */
export function getActiveTaxiTracking(state: WorldState, playerId: string): ActiveTaxiTracking | undefined {
  const ride = state.taxiRides?.find(item => item.passengerId === playerId && activeTaxiRide(item));
  if (!ride) return undefined;
  const driver = ride.driverId ? state.npcs[ride.driverId] || state.players[ride.driverId] : undefined;
  const vehicle = ride.vehicleId ? state.vehicles.find(item => item.id === ride.vehicleId) : undefined;
  const driverPos = driver ? townCoords(driver, ride.pickup) : undefined;
  const coverage = taxiDriverCoverage(state);
  const headline = taxiDriverText(driver, ride.stage === 'queued' ? 'Taxi dhundh rahe hain — driver assign ho raha hai'
    : ride.stage === 'collecting_driver' ? `${driver?.name || 'Driver'} taxi collect kar raha/rahi hai`
    : ride.stage === 'to_pickup' ? `${driver?.name || 'Driver'} pickup par aa raha/rahi hai`
    : ride.stage === 'waiting_pickup' ? 'Taxi aa gayi hai — driver OTP pooch raha/rahi hai, sahi wala chuno'
    : ride.stage === 'dropping_off' ? 'Destination aa gaya, taxi park ho rahi hai'
    : `${driver?.name || 'Driver'} tumhe destination le ja raha/rahi hai`);
  return {
    rideId: ride.id, stage: ride.stage, tier: ride.tier ?? DEFAULT_TAXI_TIER, otp: ride.otp,
    fare: ride.fare, destinationId: ride.destinationId, etaMinutes: ride.etaMinutes,
    driverId: driver?.id, driverName: driver?.name,
    driverX: driverPos ? round2(driverPos.x) : undefined,
    driverY: driverPos ? round2(driverPos.y) : undefined,
    driverZone: driverPos?.zone,
    vehicleId: vehicle?.id, vehicleName: vehicle?.name,
    vehicleX: vehicle ? round2(vehicle.x) : undefined,
    vehicleY: vehicle ? round2(vehicle.y) : undefined,
    pickupX: round2(ride.pickup.x), pickupY: round2(ride.pickup.y),
    dropoffX: round2(ride.dropoff.x), dropoffY: round2(ride.dropoff.y),
    driversOnDuty: coverage.duty.length, headline,
  };
}
