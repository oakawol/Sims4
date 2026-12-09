import type { Actor, Command, Point, Prop, Vehicle, VehicleParking, WorldState } from './types';
import { building, TOWN } from './world';
import { closestOnRoad, findPath, isOpen, isRoadPoint, standAt } from './pathfinding';
import { chooseParkingSpot, chooseRoadsideStop, parkingConnector } from './parking';
import { vehicleSpeed } from './movement';
import { onShift } from './work';

export type TaxiStage = 'queued' | 'collecting_driver' | 'to_pickup' | 'waiting_pickup' | 'to_destination' | 'dropping_off' | 'completed' | 'cancelled' | 'failed';
export interface TaxiRide {
  id: string; passengerId: string; driverId?: string; vehicleId?: string;
  destinationId: string; pickup: VehicleParking; dropoff: VehicleParking;
  fare: number; paidCash: number; paidBank: number; distance: number;
  stage: TaxiStage; bookedAt: number; stageAt: number; deadline: number; etaMinutes?: number;
  boardedAt?: number; settledAt?: number; refundedAt?: number; stopRequested?: boolean;
  lastProgressAt?: number; lastPosition?: Point; failure?: string;
}
export interface TaxiHooks {
  goal(actor: Actor, zone: string, point: Point, activity: string): void;
  stop(id: string): void;
  transaction(actor: Actor, amount: number, reason: string): void;
  settleFare?(fare: number): void;
  say(id: string, text: string): void;
  props(zone: string): Prop[];
}
export interface TaxiQuote {
  ready: boolean; reason: string; fare: number; distance: number;
  pickup?: VehicleParking; dropoff?: VehicleParking;
}

const terminal = new Set<TaxiStage>(['completed', 'cancelled', 'failed']);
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
  if (actor.vehicle || actor.ridingVehicleId || actor.taskUntil || actor.deliveryTrip) return no('Park and finish your current task before booking a taxi.');
  if (actor.jailUntil > state.minutes || actor.hospitalUntil > state.minutes || actor.needs.health < 30) return no('Recover before booking a taxi.');
  if (state.taxiRides?.some(ride => ride.passengerId === actor.id && activeTaxiRide(ride))) return no('You already have an active taxi booking.');
  const pickup = freeBay(state, origin, `taxi-quote-${actor.id}`);
  const dropoff = freeBay(state, destination.id, `taxi-quote-${actor.id}`);
  if (!pickup || !dropoff) return no('There is no safe taxi bay available at this address.');
  const route = findPath('town', pickup.road, dropoff.road, undefined, true);
  if (!route.length || !findPath('town', origin, pickup).length || !findPath('town', dropoff, destination.door).length) return no('This street address cannot currently be reached by taxi.');
  const steps = routeLength(route), fare = 25 + 3 * Math.ceil(steps / 10);
  return { ready: true, reason: 'Fare reserved now; fully refunded if cancelled before boarding. Walk to the marked pickup bay.',
    fare, distance: steps, pickup: copyBay(pickup), dropoff: copyBay(dropoff) };
}

type Leg = { key: string; points: { point: Point; speed: number }[] };

/** Two persistent cabs serve actual residents; no booking teleports a person or car. */
export class TaxiService {
  private legs = new Map<string, Leg>();
  constructor(private state: WorldState, private hooks: TaxiHooks) {
    state.taxiRides ||= [];
    for (let index = 1; index <= 2; index++) {
      const id = `city-taxi-${index}`;
      if (state.vehicles.some(vehicle => vehicle.id === id)) continue;
      const bay = chooseParkingSpot(state, 'garage', id);
      if (bay) state.vehicles.push({ id, kind: 'sedan', name: `City taxi ${index}`, color: index === 1 ? 0xe7b942 : 0xf1ca59,
        zone: 'town', x: bay.x, y: bay.y, facing: bay.facing, fuel: 100, health: 100, companyId: 'taxi', parking: copyBay(bay) });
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
    return actor.needs.health >= 30 && actor.jailUntil <= this.state.minutes && actor.hospitalUntil <= this.state.minutes;
  }
  private availableDriver(actor: Actor): boolean {
    return actor.job === 'Taxi driver' && !this.manages(actor.id) && !actor.vehicle && !actor.ridingVehicleId && !actor.wanted
      && !this.state.incidents.some(incident => !['resolved', 'treated', 'extinguished'].includes(incident.status)
        && [incident.responderId, incident.actorId, incident.suspectId].includes(actor.id))
      && this.healthy(actor) && !actor.urgentNeed && actor.needs.hunger >= 25 && actor.needs.water >= 35 && actor.needs.energy >= 25
      && (actor.intoxication?.level || 0) < 1 && onShift(actor, this.state.minutes, Object.keys(this.state.npcs).indexOf(actor.id));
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
    const quote = taxiQuote(this.state, actor, destinationId);
    if (!quote.ready) return quote.reason;
    if (Math.max(0,actor.cash) + Math.max(0,actor.bank) < quote.fare) return `The taxi costs ₹${quote.fare}. Save enough cash or bank funds first.`;
    const paidCash = Math.min(Math.max(0,actor.cash), quote.fare), paidBank = quote.fare - paidCash;
    if (paidCash) this.hooks.transaction(actor, -paidCash, 'Taxi fare reservation');
    if (paidBank) { actor.bank -= paidBank; this.ledger(actor, -paidBank, 'Taxi fare reservation (bank)'); }
    const ride: TaxiRide = { id: `taxi-${actor.id}-${Date.now().toString(36)}-${++sequence}`, passengerId: actor.id,
      destinationId, pickup: copyBay(quote.pickup!), dropoff: copyBay(quote.dropoff!), fare: quote.fare,
      paidCash, paidBank, distance: quote.distance, stage: 'queued', bookedAt: this.state.minutes,
      stageAt: this.state.minutes, deadline: this.state.minutes + 60, lastProgressAt: this.state.minutes };
    this.state.taxiRides!.push(ride); actor.taxiRideId = ride.id; this.hooks.stop(actor.id);
    actor.activity = 'Waiting for a taxi';
    this.dispatch(ride);
    return `Taxi booked for ₹${ride.fare}. Walk to your marked pickup bay; the fare is fully refundable before boarding.`;
  }

  private dispatch(ride: TaxiRide): void {
    const drivers = Object.values(this.state.npcs).filter(actor => this.availableDriver(actor));
    const cars = this.state.vehicles.filter(vehicle => vehicle.companyId === 'taxi' && !vehicle.driver && vehicle.fuel > 0 && vehicle.health >= 5
      && !this.state.taxiRides!.some(item => activeTaxiRide(item) && item.id !== ride.id && item.vehicleId === vehicle.id));
    const pairs = drivers.flatMap(driver => cars.map(vehicle => {
      const origin = driver.zone === 'town' ? driver : building(driver.zone)?.door || driver;
      return { driver, vehicle, score: distance(origin, vehicle) + distance(vehicle, ride.pickup) + (driver.zone === 'town' || driver.zone === 'garage' ? 0 : 40) };
    })).sort((a, b) => a.score - b.score || a.driver.id.localeCompare(b.driver.id) || a.vehicle.id.localeCompare(b.vehicle.id));
    const pair = pairs[0]; if (!pair) return;
    ride.driverId = pair.driver.id; ride.vehicleId = pair.vehicle.id;
    ride.stage = 'collecting_driver'; ride.stageAt = this.state.minutes; ride.lastProgressAt = this.state.minutes;
    this.hooks.stop(pair.driver.id); this.legs.delete(`walk-${pair.driver.id}`);
    pair.driver.activity = 'Collecting the taxi for a pickup';
    ride.etaMinutes = Math.ceil(distance(pair.driver.zone === 'town' ? pair.driver : building(pair.driver.zone)?.door ?? pair.driver, pair.vehicle) / 1.5 + distance(pair.vehicle, ride.pickup) / 3); this.hooks.say(ride.passengerId, `${pair.driver.name} is collecting your taxi. Walk to the pickup bay shown in Travel.`);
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
    ride.deadline = this.state.minutes + 120; ride.lastProgressAt = this.state.minutes; this.legs.delete(ride.id);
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
    if (!refund && ride.settledAt === undefined) { ride.settledAt = this.state.minutes; if (ride.fare > 0) this.hooks.settleFare?.(ride.fare); }
    if (vehicle && vehicle.driver === driver?.id) { delete vehicle.driver; delete vehicle.parkingTarget; }
    if (driver) {
      const wasDriving = !!vehicle && driver.vehicle === vehicle.id;
      if (wasDriving) delete driver.vehicle;
      this.hooks.stop(driver.id); this.legs.delete(`walk-${driver.id}`);
      if (!driver.hospitalUntil && !driver.jailUntil && driver.needs.health >= 6) {
        if (wasDriving && vehicle && driver.zone === 'town') Object.assign(driver, this.exitPoint(vehicle));
        driver.activity = 'Taxi trip finished';
      }
    }
    ride.stage = stage; ride.stageAt = this.state.minutes;
    if (stage === 'failed') ride.failure = message;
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
  private walk(actor: Actor, target: Point, gm: number, activity: string): boolean {
    const room = actor.zone === 'town' ? undefined : building(actor.zone);
    const local = room ? room.interior.spawn : target;
    const key = `${actor.zone}:${local.x.toFixed(2)}:${local.y.toFixed(2)}`;
    let leg = this.legs.get(`walk-${actor.id}`);
    if (!leg || leg.key !== key) {
      const path = findPath(actor.zone, actor, local, this.hooks.props(actor.zone));
      if (!path.length) return false;
      leg = { key, points: path.map(point => ({ point, speed: 2.65 })) }; this.legs.set(`walk-${actor.id}`, leg);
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
      actor.x += dx * step; actor.y += dy * step; time -= step / next.speed;
      actor.facing = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up';
      if (step >= d - .001) leg.points.shift();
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
    this.advance(driver, leg, gm);
    Object.assign(vehicle, { x: driver.x, y: driver.y, facing: driver.facing, zone: 'town' });
    if (distance(origin, driver) > .001) {
      vehicle.fuel = Math.max(0, vehicle.fuel - gm * .025); ride.lastProgressAt = this.state.minutes;
    }
    if (leg.points.length) return false;
    vehicle.parking = copyBay(bay); vehicle.facing = bay.facing; driver.facing = bay.facing;
    delete vehicle.parkingTarget; this.legs.delete(ride.id);
    return true;
  }

  tick(gameMinutes: number): void {
    if (this.state.speed <= 0 || !Number.isFinite(gameMinutes) || gameMinutes <= 0) return;
    const now = this.state.minutes;
    for (const ride of this.state.taxiRides!.filter(activeTaxiRide)) {
      const passenger = this.actor(ride.passengerId);
      if (!passenger) { this.finish(ride, 'failed', 'Passenger unavailable.', true); continue; }
      if (passenger.online === false && ride.boardedAt === undefined) { this.finish(ride, 'cancelled', 'Your taxi was cancelled and refunded while you were offline.', true); continue; }
      if (passenger.jailUntil > now || passenger.hospitalUntil > now || passenger.needs.health < 6) { this.finish(ride, 'failed', 'Taxi stopped for your emergency. Your fare was refunded.', true); continue; }
      if (now > ride.deadline) { this.finish(ride, 'failed', 'The taxi could not complete your pickup or journey in time. Your fare was refunded.', true); continue; }
      if (this.state.npcs[passenger.id] && ride.boardedAt === undefined) {
        if (passenger.urgentNeed || passenger.needs.water < 8 || passenger.needs.hunger < 8 || passenger.needs.energy < 3) { this.finish(ride, 'cancelled', 'Taxi cancelled for an urgent personal need. Fare refunded.', true); continue; }
        this.walk(passenger, ride.pickup, gameMinutes, 'Walking to the taxi pickup bay');
      }
      if (ride.stage === 'queued') { this.dispatch(ride); continue; }
      const driver = this.actor(ride.driverId || ''), vehicle = this.state.vehicles.find(item => item.id === ride.vehicleId);
      if (!driver || !vehicle || !this.healthy(driver) || driver.wanted || driver.needs.water < 8 || driver.needs.hunger < 8 || driver.needs.energy < 3
        || (driver.intoxication?.level || 0) >= 1 || vehicle.health < 5 || vehicle.fuel <= 0 || vehicle.zone !== 'town') {
        this.finish(ride, 'failed', 'Your taxi is unavailable. The trip ended and your fare was refunded.', true); continue;
      }
      if (ride.stage === 'collecting_driver') {
        const before = { x: driver.x, y: driver.y };
        if (vehicle.driver && vehicle.driver !== driver.id) { this.finish(ride, 'failed', 'Taxi unavailable. Fare refunded.', true); continue; }
        if (this.walk(driver, vehicle, gameMinutes, 'Collecting the taxi for a pickup')) {
          this.hooks.stop(driver.id); driver.vehicle = vehicle.id; vehicle.driver = driver.id;
          driver.zone = 'town'; Object.assign(driver, { x: vehicle.x, y: vehicle.y });
          ride.stage = 'to_pickup'; ride.stageAt = now; ride.lastProgressAt = now;
        } else if (distance(before, driver) > .001) ride.lastProgressAt = now;
        continue;
      }
      if (driver.vehicle !== vehicle.id || vehicle.driver !== driver.id) { this.finish(ride, 'failed', 'Your taxi driver is unavailable. Fare refunded.', true); continue; }
      if (ride.stage === 'to_pickup') {
        driver.activity = 'Driving a taxi to a booked pickup';
        if (this.drive(ride, driver, vehicle, ride.pickup, gameMinutes)) {
          ride.stage = 'waiting_pickup'; ride.stageAt = now; ride.deadline = now + 10;
          driver.activity = 'Waiting at the taxi pickup bay';
          this.hooks.say(passenger.id, 'Your taxi has arrived. Walk beside the yellow car and choose Board in Travel.');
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
      if (['to_pickup', 'to_destination'].includes(ride.stage) && now - (ride.lastProgressAt ?? ride.stageAt) > 20) this.finish(ride, 'failed', 'The taxi route is blocked. Your fare was refunded.', true);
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
