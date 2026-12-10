import type { Actor, Command, Point, Prop, Vehicle, VehicleParking, WorldState } from './types';
import { building, TOWN } from './world';
import { closestOnRoad, findPath, isOpen, isRoadPoint, standAt } from './pathfinding';
import { chooseParkingSpot, chooseRoadsideStop, parkingConnector, rememberParkedVehicle } from './parking';
import { vehicleSpeed } from './movement';
import { laneOffsetPoint, pedestrianAvoidance, separationSteering, trafficPriority, updateDeadlock, type DeadlockSample } from './vehicle-traffic';
import { insideBuildingFootprint } from './pathfinding';
import { onShift } from './work';
import { weatherForDay } from './town-life';

export type TaxiStage = 'queued' | 'collecting_driver' | 'to_pickup' | 'waiting_pickup' | 'to_destination' | 'dropping_off' | 'completed' | 'cancelled' | 'failed';
export interface TaxiRide {
  id: string; passengerId: string; driverId?: string; vehicleId?: string;
  destinationId: string; pickup: VehicleParking; dropoff: VehicleParking;
  fare: number; paidCash: number; paidBank: number; distance: number;
  stage: TaxiStage; bookedAt: number; stageAt: number; deadline: number; etaMinutes?: number;
  boardedAt?: number; settledAt?: number; refundedAt?: number; stopRequested?: boolean;
  lastProgressAt?: number; lastPosition?: Point; failure?: string;
  reassignments?: number; pickupUpdatedAt?: number; arrivedAt?: number; reroutes?: number;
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
}

const terminal = new Set<TaxiStage>(['completed', 'cancelled', 'failed']);
/** Fleet sized for evening/nightlife demand: 2 cabs left 25 residents
 *  queued 100+ game-minutes outside Nagar Taproom. */
export const TAXI_FLEET_SIZE = 6;
/** NPC passengers give up after this long unboarded and walk instead;
 *  nobody stands roadside for two game-hours. Players never auto-cancel. */
export const NPC_TAXI_MAX_WAIT_MINUTES = 30;
export const activeTaxiRide = (ride: TaxiRide): boolean => !terminal.has(ride.stage);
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
  return chooseParkingSpot(withReserved, target, vehicleId) ?? chooseRoadsideStop(withReserved, target, vehicleId);
}

/** The fare uses the actual street route, fixed before any money changes hands. */
export function taxiQuote(state: WorldState, actor: Actor, destinationId: string): TaxiQuote {
  const no = (reason: string): TaxiQuote => ({ ready: false, reason, fare: 0, distance: 0 });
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
  const steps = routeLength(route), wx = weatherForDay(Math.floor(state.minutes / 1440)), fare = Math.ceil((25 + 3 * Math.ceil(steps / 10)) * wx.taxiFareMultiplier);
  return { ready: true, reason: `Fare reserved now${wx.taxiFareMultiplier > 1 ? ` (${wx.kind} surge x${wx.taxiFareMultiplier} — taxi demand zyada hai)` : ''}; fully refunded if cancelled before boarding. Walk to the marked pickup bay.`,
    fare, distance: steps, pickup: copyBay(pickup), dropoff: copyBay(dropoff) };
}

type Leg = { key: string; points: { point: Point; speed: number }[] };

/** Persistent cabs serve actual residents; no booking teleports a person or car. */
export class TaxiService {
  private legs = new Map<string, Leg>();
  private headings = new Map<string, number>();
  private yieldSince = new Map<string, number>();
  private deadlockSamples = new Map<string, DeadlockSample>();
  private maneuverUntil = new Map<string, number>();
  constructor(private state: WorldState, private hooks: TaxiHooks) {
    state.taxiRides ||= []; state.taxiStats ||= [];
    for (const ride of state.taxiRides) if (!activeTaxiRide(ride)) this.recordStat(ride, ride.stage as 'completed'|'cancelled'|'failed', ride.failure);
    for (let index = 1; index <= TAXI_FLEET_SIZE; index++) {
      const id = `city-taxi-${index}`;
      if (state.vehicles.some(vehicle => vehicle.id === id)) continue;
      const bay = chooseParkingSpot(state, 'garage', id);
      if (bay) {
        const taxi: Vehicle = { id, kind: 'sedan', name: `City taxi ${index}`, color: [0xe7b942, 0xf1ca59, 0xe7b942, 0xf1ca59, 0xe7b942, 0xf1ca59][index - 1],
          zone: 'town', x: bay.x, y: bay.y, facing: bay.facing, fuel: 100, health: 100, companyId: 'taxi', parking: copyBay(bay) };
        state.vehicles.push(taxi);
        // Cabs spawn after the constructor's parking migration, so record
        // the canonical parked state now; otherwise the first reload's
        // migration rewrites parking (adding parkedAt) and the save does
        // not round-trip unchanged.
        rememberParkedVehicle(state, taxi, bay);
      }
    }
    for (const actor of [...Object.values(state.players), ...Object.values(state.npcs)]) {
      if (actor.taxiRideId && !state.taxiRides.some(ride => ride.id === actor.taxiRideId && activeTaxiRide(ride))) {
        delete actor.taxiRideId; delete actor.ridingVehicleId;
      }
    }
    for (const ride of state.taxiRides.filter(activeTaxiRide)) {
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
  think(actor: Actor): boolean { return this.manages(actor.id); }
  private healthy(actor: Actor): boolean {
    return actor.needs.health >= 30 && (actor.jailUntil || 0) <= this.state.minutes && (actor.hospitalUntil || 0) <= this.state.minutes;
  }
  private availableDriver(actor: Actor, ride?: TaxiRide): boolean {
    const inCab = !!actor.vehicle && this.state.vehicles.some(v => v.id === actor.vehicle && v.companyId === 'taxi' && v.driver === actor.id);
    const idx = Object.keys(this.state.npcs).indexOf(actor.id);
    const onDuty = onShift(actor, this.state.minutes, idx) || onShift(actor, this.state.minutes - 90, idx);
    // Call-in: a rested off-duty driver is woken for paid overtime when
    // the queue is long or someone has already waited — a free cab plus
    // a rested driver must never leave a passenger at ETA 123 minutes.
    const queued = this.state.taxiRides!.filter(r => r.stage === 'queued').length;
    const waited = ride ? this.state.minutes - ride.bookedAt : 0;
    const callIn = !onDuty && actor.needs.energy >= 45 && actor.activity !== 'Sleeping'
      && (queued >= 3 || waited >= 10 || (!!ride && !!this.state.players[ride.passengerId] && waited >= 4));
    return actor.job === 'Taxi driver' && !this.manages(actor.id) && (!actor.vehicle || inCab) && !actor.ridingVehicleId && !actor.wanted
      && !this.state.incidents.some(incident => !['resolved', 'treated', 'extinguished'].includes(incident.status)
        && [incident.responderId, incident.actorId, incident.suspectId].includes(actor.id))
      && this.healthy(actor) && !actor.urgentNeed && actor.needs.hunger >= 12 && actor.needs.water >= 18 && actor.needs.energy >= 12
      && (actor.intoxication?.level || 0) < 1 && (onDuty || callIn);
  }

  command(actor: Actor, command: Command): string | undefined {
    if (command.type === 'bookTaxi') return this.book(actor, String(command.destinationId || command.buildingId || ''));
    if (!['taxiBoard', 'taxiCancel', 'taxiStop'].includes(command.type)) return undefined;
    const ride = this.state.taxiRides!.find(item => item.passengerId === actor.id && activeTaxiRide(item));
    if (!ride) return 'You have no active taxi booking.';
    if (command.type === 'taxiBoard') return this.board(ride, actor);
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

  private book(actor: Actor, destinationId: string): string {
    if (this.state.speed <= 0) return 'Resume the town before booking a taxi.';
    // NPC demand throttle: when every cab is booked several times over,
    // new NPC bookings refuse so nightlife falls back to walking home
    // instead of a 25-person roadside queue. Players always book.
    if (this.state.npcs[actor.id]
      && this.state.taxiRides!.filter(ride => ride.stage === 'queued').length >= TAXI_FLEET_SIZE)
      return 'All taxis are busy right now. Walk or try again shortly.';
    const quote = taxiQuote(this.state, actor, destinationId);
    if (!quote.ready) return quote.reason;
    if (Math.max(0,actor.cash) + Math.max(0,actor.bank) < quote.fare) return `The taxi costs ₹${quote.fare}. Save enough cash or bank funds first.`;
    const paidCash = Math.min(Math.max(0,actor.cash), quote.fare), paidBank = quote.fare - paidCash;
    if (paidCash) this.hooks.transaction(actor, -paidCash, 'Taxi fare reservation');
    if (paidBank) { actor.bank -= paidBank; this.ledger(actor, -paidBank, 'Taxi fare reservation (bank)'); }
    const ride: TaxiRide = { id: `taxi-${actor.id}-${Date.now().toString(36)}-${++sequence}`, passengerId: actor.id,
      destinationId, pickup: copyBay(quote.pickup!), dropoff: copyBay(quote.dropoff!), fare: quote.fare,
      paidCash, paidBank, distance: quote.distance, stage: 'queued', bookedAt: this.state.minutes,
      stageAt: this.state.minutes, deadline: this.state.minutes + 180, lastProgressAt: this.state.minutes };
    this.state.taxiRides!.push(ride); actor.taxiRideId = ride.id; this.hooks.stop(actor.id);
    actor.activity = 'Waiting for a taxi';
    this.dispatch(ride);
    return `Taxi booked for ₹${ride.fare}. Walk to your marked pickup bay; the fare is fully refundable before boarding.`;
  }

  private dispatch(ride: TaxiRide): void {
    const drivers = Object.values(this.state.npcs).filter(actor => this.availableDriver(actor, ride));
    // A dented cab (health 25-65) still drives; excluding it parked half
    // the old 2-cab fleet forever after one scrape.
    const cars = this.state.vehicles.filter(vehicle => vehicle.companyId === 'taxi' && (!vehicle.driver || drivers.some(d => d.id === vehicle.driver)) && vehicle.fuel > 0 && vehicle.health > 25
      && !this.state.taxiRides!.some(item => activeTaxiRide(item) && item.id !== ride.id && item.vehicleId === vehicle.id));
    // Score by realistic ETA minutes: walk 2.65 tiles/min, drive ~6 with
    // traffic. The old walk/1.5 + drive/3 formula inflated ETA ~2.5x and
    // the walk<=70 cap left rides queued while a rested driver sat free.
    const pairs = drivers.flatMap(driver => cars.map(vehicle => {
      const origin = driver.zone === 'town' ? driver : building(driver.zone)?.door || driver;
      const walk = driver.vehicle === vehicle.id ? 0 : distance(origin, vehicle);
      const eta = walk / 4.5 + distance(vehicle, ride.pickup) / 6;
      return { driver, vehicle, walk, eta, score: eta + (driver.zone === 'town' || driver.zone === 'garage' ? 0 : 3) };
    // Far walk to collect a cab only when the passenger has already
    // waited / queue is long / player — otherwise stay queued for a
    // driver already at Patel Motors instead of a cross-town walk.
    })).filter(pair => (!pair.driver.vehicle || pair.driver.vehicle === pair.vehicle.id)
      && (pair.walk <= 70 || this.state.minutes - ride.bookedAt >= 10
        || this.state.taxiRides!.filter(r => r.stage === 'queued').length >= 3
        || (!!this.state.players[ride.passengerId] && this.state.minutes - ride.bookedAt >= 4)))
      .sort((a, b) => a.score - b.score || a.driver.id.localeCompare(b.driver.id) || a.vehicle.id.localeCompare(b.vehicle.id));
    const pair = pairs[0]; if (!pair) return;
    ride.driverId = pair.driver.id; ride.vehicleId = pair.vehicle.id;
    ride.stage = 'collecting_driver'; ride.stageAt = this.state.minutes; ride.lastProgressAt = this.state.minutes;
    this.hooks.stop(pair.driver.id); this.legs.delete(`walk-${pair.driver.id}`);
    pair.driver.activity = pair.driver.vehicle === pair.vehicle.id ? 'Driving a taxi to a booked pickup' : 'Collecting the taxi for a pickup';
    if (pair.driver.vehicle === pair.vehicle.id) { ride.stage = 'to_pickup'; }
    ride.etaMinutes = Math.max(1, Math.ceil(pair.eta)); this.hooks.say(ride.passengerId, `${pair.driver.name} is collecting your taxi (ETA ~${ride.etaMinutes} min). Walk to the pickup bay shown in Taxi.`);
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

  private advance(actor: Actor, leg: Leg, gm: number): void {
    let time = gm, guard = 0;
    while (leg.points.length && time > 0 && guard++ < 200) {
      const next = leg.points[0], d = distance(actor, next.point);
      if (d < .001) { leg.points.shift(); continue; }
      const step = Math.min(d, time * next.speed), dx = (next.point.x - actor.x) / d, dy = (next.point.y - actor.y) / d;
      // Never walk onto a roof: diagonal hops slide along the wall
      // instead of cutting through the building footprint.
      const nx = actor.x + dx * step, ny = actor.y + dy * step;
      if (actor.zone === 'town' && !isOpen('town', nx, ny) && isOpen('town', actor.x, actor.y)) {
        if (isOpen('town', nx, actor.y)) actor.x = nx;
        else if (isOpen('town', actor.x, ny)) actor.y = ny;
        else { leg.points.shift(); continue; }
      } else { actor.x = nx; actor.y = ny; }
      time -= step / next.speed;
      actor.facing = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up';
      if (step >= d - .001) leg.points.shift();
    }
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

  /** Traffic-aware driving: keep-left lane line, separation steering
   *  (exactly one of a head-on pair yields), pedestrian braking, bounded
   *  turn rate, roof guard, and reverse+sidestep if yielding/deadlocked
   *  too long. Taxis used to advance() blindly into each other. */
  private driveAdvance(ride: TaxiRide, driver: Actor, vehicle: Vehicle, leg: Leg, gm: number): void {
    let time = gm, guard = 0;
    const origin = { x: driver.x, y: driver.y };
    const previousHeading = this.headings.get(ride.id);
    while (leg.points.length && time > 0 && guard++ < 200) {
      const next = leg.points[0], d = distance(driver, next.point);
      const street = next.speed > 3;
      if (d < (street ? .55 : .05)) { leg.points.shift(); continue; }
      // Missed capture radius at speed: once past the waypoint plane,
      // take the next one instead of orbiting it forever.
      const knownHeading = this.headings.get(ride.id);
      if (street && knownHeading !== undefined && d < 1.7
        && (next.point.x - driver.x) * Math.cos(knownHeading) + (next.point.y - driver.y) * Math.sin(knownHeading) < -.15) {
        leg.points.shift(); continue;
      }
      let dirX = (next.point.x - driver.x) / d, dirY = (next.point.y - driver.y) / d;
      let speedFactor = 1;
      let deflected = false;
      const maneuvering = (this.maneuverUntil.get(ride.id) || 0) > this.state.minutes;
      if (street && !maneuvering) {
        const aim = laneOffsetPoint(driver, next.point);
        const sep = separationSteering({ ...vehicle, x: driver.x, y: driver.y }, aim.x - driver.x, aim.y - driver.y,
          // Parked bays beside the road must not shove a passing cab
          // across the carriageway; only imminent overlap counts.
          this.state.vehicles.filter(other => other.id !== vehicle.id && other.zone === 'town'
            && distance(other, driver) < (other.driver ? 3.4 : 1.6)));
        deflected = sep.dirX * dirX + sep.dirY * dirY < .98 || sep.speedFactor < .99;
        dirX = sep.dirX; dirY = sep.dirY; speedFactor = sep.speedFactor;
        const ped = pedestrianAvoidance(driver, dirX, dirY,
          [...Object.values(this.state.players), ...Object.values(this.state.npcs)]
            .filter(o => o.id !== driver.id && o.id !== ride.passengerId && o.zone === 'town' && !o.vehicle && !o.ridingVehicleId && distance(o, driver) < 3.8));
        if (ped.blockerId) { deflected = true; dirX = ped.dirX; dirY = ped.dirY; speedFactor = Math.min(speedFactor, ped.speedFactor); }
        if (speedFactor <= 0) {
          // Yielding: hold briefly for the winner, then reverse+sidestep
          // so side-by-side taxis can never deadlock permanently.
          const since = this.yieldSince.get(ride.id) ?? this.state.minutes;
          this.yieldSince.set(ride.id, since);
          if (this.state.minutes - since >= 2.5) {
            const heading = this.headings.get(ride.id) ?? Math.atan2(dirY, dirX);
            if (this.reverseSidestep(ride, leg, heading)) continue;
            this.yieldSince.set(ride.id, this.state.minutes);
          }
          break;
        }
        this.yieldSince.delete(ride.id);
      }
      const desired = Math.atan2(dirY, dirX);
      let heading = this.headings.get(ride.id) ?? desired;
      if (street && !deflected) {
        // Clear road: drive straight at the waypoint. Heading steering
        // over dense grid waypoints wobbled the cab across the road.
        heading = desired; this.headings.set(ride.id, heading);
      } else if (street) {
        let diff = ((desired - heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        const maxTurn = 1.9 * Math.max(time, .01);
        heading += Math.max(-maxTurn, Math.min(maxTurn, diff));
        this.headings.set(ride.id, heading);
      } else { heading = desired; this.headings.set(ride.id, heading); }
      const step = Math.min(d, time * next.speed * speedFactor);
      const nx = driver.x + Math.cos(heading) * step, ny = driver.y + Math.sin(heading) * step;
      if (!isOpen('town', nx, ny) && isOpen('town', driver.x, driver.y)) {
        // Steering push must never shove a cab onto a roof/wall/hedge.
        if (isOpen('town', nx, driver.y)) driver.x = nx;
        else if (isOpen('town', driver.x, ny)) driver.y = ny;
        else break;
      } else { driver.x = nx; driver.y = ny; }
      time -= step / (next.speed * Math.max(speedFactor, .01));
      driver.facing = Math.abs(Math.cos(heading)) > Math.abs(Math.sin(heading))
        ? Math.cos(heading) > 0 ? 'right' : 'left' : Math.sin(heading) > 0 ? 'down' : 'up';
      if (distance(driver, next.point) < (street ? .55 : .05)) leg.points.shift();
    }
    // Oscillation deadlock (wobbling side-by-side, going nowhere):
    // lower-priority cab reverses out; winner keeps its line.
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
    if (distance(vehicle, bay) < 16 && this.state.vehicles.some(other => other.id !== vehicle.id && other.zone === 'town' && !other.driver && distance(other, bay) < 3.1)) {
      const alternate = freeBay(this.state, ride.stage === 'to_pickup' ? ride.pickup : ride.stopRequested ? vehicle : ride.destinationId, vehicle.id, ride.id);
      if (!alternate) return false;
      if (ride.stage === 'to_pickup') ride.pickup = copyBay(alternate); else ride.dropoff = copyBay(alternate);
      this.legs.delete(ride.id); bay = alternate;
    }
    const key = `${bay.x}:${bay.y}`;
    let leg = this.legs.get(ride.id);
    if (!leg || leg.key !== key) {
      const nodes: { point: Point; speed: number }[] = [];
      const append = (points: Point[], speed: number) => points.forEach(point => nodes.push({ point, speed }));
      // A reload during the final slow parking manoeuvre continues into its bay.
      const finalConnector = !isRoadPoint(vehicle) && distance(vehicle, bay) <= 12 ? parkingConnector(vehicle, bay) : [];
      if (distance(vehicle, bay) < .15) return true;
      if (finalConnector.length && vehicle.parkingTarget && distance(vehicle.parkingTarget, bay) < .1) append(finalConnector, 2.2);
      else {
        const start = isRoadPoint(vehicle) ? vehicle : vehicle.parking?.road || closestOnRoad(vehicle);
        if (!isRoadPoint(vehicle)) {
          const connector = parkingConnector(vehicle, start); if (!connector.length) return false;
          append(connector, 2.2);
        }
        const street = findPath('town', start, bay.road, undefined, true), park = parkingConnector(bay.road, bay);
        if (!street.length || !park.length) return false;
        append(street, vehicleSpeed(vehicle.kind)); append(park, 2.2);
      }
      leg = { key, points: nodes }; this.legs.set(ride.id, leg); vehicle.parkingTarget = copyBay(bay); delete vehicle.parking;
    }
    const origin = { x: driver.x, y: driver.y };
    this.driveAdvance(ride, driver, vehicle, leg, gm);
    Object.assign(vehicle, { x: driver.x, y: driver.y, facing: driver.facing, zone: 'town' });
    if (distance(origin, driver) > .001) {
      vehicle.fuel = Math.max(0, vehicle.fuel - gm * .025); ride.lastProgressAt = this.state.minutes;
    }
    if (leg.points.length) return false;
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
      const passenger = this.actor(ride.passengerId);
      if (!passenger) { this.finish(ride, 'failed', 'Passenger unavailable.', true); continue; }
      if (passenger.online === false && ride.boardedAt === undefined) { this.finish(ride, 'cancelled', 'Your taxi was cancelled and refunded while you were offline.', true); continue; }
      if ((passenger.jailUntil||0) > now || (passenger.hospitalUntil||0) > now || passenger.needs.health < 6) { this.finish(ride, 'failed', 'Taxi stopped for your emergency. Your fare was refunded.', true); continue; }
      // NPC max wait: unboarded after 30 game-minutes, refund and walk to
      // the destination instead of standing roadside indefinitely.
      if (this.state.npcs[passenger.id] && ride.boardedAt === undefined && now - ride.bookedAt >= NPC_TAXI_MAX_WAIT_MINUTES) {
        const destination = building(ride.destinationId);
        this.finish(ride, 'cancelled', 'Taxi bahut der se aayi, paisa wapas — paidal ja raha/rahi hoon.', true);
        if (destination) this.hooks.goal(passenger, destination.id, destination.interior.spawn, 'Walking after taxi wait timed out');
        continue;
      }
      if (ride.boardedAt === undefined && ride.vehicleId) {
        const cab = this.state.vehicles.find(v => v.id === ride.vehicleId);
        if (cab) ride.etaMinutes = ride.stage === 'waiting_pickup' ? 0 : Math.max(1, Math.ceil(distance(cab, ride.pickup) / 6));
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
      const driverBad = !driver || !this.healthy(driver) || driver.wanted || (driver.intoxication?.level || 0) >= 1;
      const vehicleBad = !vehicle || vehicle.health < 5 || vehicle.fuel <= 0 || vehicle.zone !== 'town';
      if (driverBad || vehicleBad) {
        if (this.reassign(ride, driverBad ? 'driver unavailable' : 'vehicle unavailable')) continue;
        this.finish(ride, 'failed', 'Taxi driver/vehicle unavailable repeatedly. Your fare was refunded.', true); continue;
      }
      if (!driver || !vehicle) continue;
      if (ride.stage === 'collecting_driver') {
        const before = { x: driver.x, y: driver.y };
        if (vehicle.driver && vehicle.driver !== driver.id) { if (!this.reassign(ride, 'cab taken by another driver')) this.finish(ride, 'failed', 'Taxi unavailable repeatedly. Fare refunded.', true); continue; }
        if (this.walk(driver, vehicle, gameMinutes, 'Collecting the taxi for a pickup', 4.5)) {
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
          this.hooks.say(passenger.id, 'Your taxi has arrived. Walk beside the yellow car and choose Board in Taxi.');
        }
      } else if (ride.stage === 'waiting_pickup') {
        driver.activity = 'Waiting at the taxi pickup bay';
        if ((passenger.zone === 'town' && (distance(passenger, vehicle) <= 8 || distance(passenger, ride.pickup) <= 8)) || passenger.zone === ride.pickup.buildingId) this.board(ride, passenger);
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
  const driverShare = Math.round(fare * .7), companyShare = fare - driverShare;
  const driver = ride.driverId ? state.players[ride.driverId] || state.npcs[ride.driverId] : undefined;
  if (driver && driverShare > 0) {
    driver.bank += driverShare;
    driver.earnedIncome = (driver.earnedIncome || 0) + driverShare;
    state.ledger.push({ at: state.minutes, actor: driver.id, amount: driverShare, reason: 'Taxi fare earnings (70% driver share)' });
  }
  const till = state.stock?.garage;
  if (till && companyShare > 0) {
    till.cash = (till.cash || 0) + companyShare;
    state.ledger.push({ at: state.minutes, actor: 'garage', amount: companyShare, reason: 'Taxi fare company share (30% Patel Motors till)' });
  }
  state.ledger = state.ledger.slice(-500);
  return { driverShare, companyShare };
}
