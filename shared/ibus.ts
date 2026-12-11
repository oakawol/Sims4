import type { Actor, Point, Vehicle, WorldState } from './types';
import { building, TOWN } from './world';
import { closestOnRoad, findPath } from './pathfinding';
import { laneOffsetPoint } from './vehicle-traffic';
import { EAST_X } from './town450';

/**
 * iBus: the East corridor service in the 450-NPC blueprint.
 *
 * East travel is vehicle-first with zero walking between buildings:
 * own vehicle, then taxi, then iBus. The iBus is a real physical
 * service, not a teleport: four buses loop the east stops plus a centre
 * interchange, departing a stop every 15 game-minutes (staggered so a
 * bus serves each stop at least that often), fare ₹15 paid from the
 * passenger's cash/bank into the service till (state.ibus.revenue).
 * Passengers walk only the last metres inside their origin/destination
 * building to the stop, wait, board, ride and alight.
 *
 * Stops are discovered from the map: every building whose door is in
 * the East (x >= EAST_X) plus centre interchanges, so Phase 1/2 east
 * venues get a stop automatically. The retired city bus stays retired;
 * this is a separate east-corridor service (kind 'ibus').
 */

export const IBUS_FARE = 15;
export const IBUS_HEADWAY_MINUTES = 15;
export const IBUS_FLEET_SIZE = 4;
export const IBUS_SPEED = 7.2;

export interface IBusStop { id: string; buildingId: string; name: string; point: Point }

const INTERCHANGES = ['cafe', 'rajwada', 'community_aid', 'college', 'sarafa'];

let cachedStops: IBusStop[] | undefined;
export function ibusStops(): IBusStop[] {
  if (cachedStops) return cachedStops;
  const stops: IBusStop[] = [];
  const seen = new Set<string>();
  const add = (buildingId: string) => {
    const place = building(buildingId);
    if (!place || seen.has(buildingId)) return;
    seen.add(buildingId);
    stops.push({
      id: `ibus-${buildingId}`, buildingId,
      name: `${place.name} iBus stop`,
      point: closestOnRoad(place.door),
    });
  };
  for (const id of INTERCHANGES) add(id);
  // East stops in a loop-friendly order: north to south on the east
  // strip, then back through the centre interchanges.
  const east = TOWN.buildings
    .filter(b => b.door.x >= EAST_X && !['home', 'playerhome'].includes(b.kind))
    .sort((a, b) => a.door.y - b.door.y || a.door.x - b.door.x);
  for (const b of east) add(b.id);
  // East homes (Phase 1 housing) also get stops, after the venues.
  for (const b of TOWN.buildings.filter(b => b.door.x >= EAST_X && ['home', 'playerhome', 'apartment', 'residential'].includes(b.kind))) add(b.id);
  cachedStops = stops;
  return stops;
}

export const ibusStopFor = (buildingId: string): IBusStop | undefined =>
  ibusStops().find(s => s.buildingId === buildingId)
  || ibusStops().sort((a, b) => {
    const door = building(buildingId)?.door || { x: 0, y: 0 };
    return Math.hypot(a.point.x - door.x, a.point.y - door.y)
      - Math.hypot(b.point.x - door.x, b.point.y - door.y);
  })[0];

/** Next scheduled departure minute at/after `at` (every 15 minutes). */
export const nextIbusDeparture = (at: number): number =>
  Math.ceil(at / IBUS_HEADWAY_MINUTES) * IBUS_HEADWAY_MINUTES;

interface Hooks {
  goal(actor: Actor, zone: string, point: Point, activity: string): void;
  stop(id: string): void;
  transaction(actor: Actor, amount: number, reason: string): void;
  say(id: string, text: string): void;
}

export class IBusService {
  private paths = new Map<string, Point[]>();
  private dwellUntil = new Map<string, number>();
  private stopIndex = new Map<string, number>();

  constructor(private state: WorldState, private hooks: Hooks) {
    state.ibus ||= { revenue: 0, passengersCarried: 0 };
    const stops = ibusStops();
    for (let i = 0; i < IBUS_FLEET_SIZE; i++) {
      const id = `ibus-${i + 1}`;
      if (state.vehicles.some(v => v.id === id)) continue;
      const stop = stops[Math.floor(i * stops.length / IBUS_FLEET_SIZE)] || stops[0];
      if (!stop) break;
      state.vehicles.push({
        id, kind: 'ibus', name: `iBus ${i + 1}`, x: stop.point.x, y: stop.point.y,
        zone: 'town', color: 0x0e7c86, facing: 'right', fuel: 100, health: 100,
        companyId: 'ibus', occupants: [],
      });
      this.stopIndex.set(id, stops.indexOf(stop));
    }
    // Stale trips from a save whose bus vanished are cleared, not stuck.
    for (const actor of [...Object.values(state.npcs), ...Object.values(state.players)]) {
      if (actor.ibusTrip?.stage === 'riding'
        && !state.vehicles.some(v => v.id === actor.ibusTrip!.vehicleId)) {
        delete actor.ibusTrip;
        if (actor.ridingVehicleId?.startsWith('ibus-')) delete actor.ridingVehicleId;
      }
    }
  }

  private buses(): Vehicle[] {
    return this.state.vehicles.filter(v => v.kind === 'ibus' && v.companyId === 'ibus');
  }

  private onShift(a: Actor): boolean {
    if (!a.shift) return true;
    const minute = ((this.state.minutes % 1440) + 1440) % 1440;
    const [start, end] = a.shift;
    return end > 1440 ? minute >= start || minute < end - 1440 : minute >= start && minute < end;
  }

  private driverFor(bus: Vehicle): Actor | undefined {
    const drivers = Object.values(this.state.npcs).filter(a => a.job === 'iBus driver');
    const onDuty = drivers.filter(a => this.onShift(a));
    const pool = onDuty.length ? onDuty : drivers;
    const index = this.buses().findIndex(v => v.id === bus.id);
    return pool[index % Math.max(1, pool.length)];
  }

  /**
   * Book an iBus journey to a building. Returns false when the service
   * cannot serve the trip (no stop, cannot pay) so the caller can fall
   * back; East callers must not fall back to walking (see sim.setGoal).
   */
  book(actor: Actor, destinationId: string, resumeActivity?: string, resumePoint?: Point): boolean {
    if (actor.ibusTrip && actor.ibusTrip.stage !== 'done') return true;
    const originId = actor.zone === 'town'
      ? TOWN.buildings.sort((a, b) =>
          Math.hypot(a.door.x - actor.x, a.door.y - actor.y)
          - Math.hypot(b.door.x - actor.x, b.door.y - actor.y))[0]?.id
      : actor.zone;
    const from = originId ? ibusStopFor(originId) : undefined;
    const to = ibusStopFor(destinationId);
    if (!from || !to || from.id === to.id) return false;
    if (Math.max(0, actor.cash) + Math.max(0, actor.bank) < IBUS_FARE) return false;
    actor.ibusTrip = {
      destinationId, fromStopId: from.id, toStopId: to.id, stage: 'to-stop',
      bookedAt: this.state.minutes, fare: IBUS_FARE, resumeActivity, resumePoint,
    };
    actor.activity = `iBus stop ja rahe hain · ${from.name}`;
    this.hooks.goal(actor, 'town', { ...from.point }, actor.activity);
    return true;
  }

  /** True while the iBus owns this resident's routine. */
  think(actor: Actor): boolean {
    const trip = actor.ibusTrip;
    if (!trip) return false;
    if (trip.stage === 'riding') { actor.activity = 'iBus me safar kar rahe hain'; return true; }
    const stop = ibusStops().find(s => s.id === trip.fromStopId);
    if (!stop) { delete actor.ibusTrip; return false; }
    if (actor.zone === 'town' && Math.hypot(actor.x - stop.point.x, actor.y - stop.point.y) <= 2.2) {
      trip.stage = 'waiting';
      const next = nextIbusDeparture(this.state.minutes);
      actor.activity = `iBus ka intezaar · agli iBus ${Math.max(0, Math.round(next - this.state.minutes))} min me (₹${IBUS_FARE})`;
      this.hooks.stop(actor.id);
      return true;
    }
    trip.stage = 'to-stop';
    this.hooks.goal(actor, 'town', { ...stop.point }, `iBus stop ja rahe hain · ${stop.name}`);
    return true;
  }

  private boardAlight(bus: Vehicle, stop: IBusStop): void {
    const state = this.state;
    for (const actor of [...Object.values(state.npcs), ...Object.values(state.players)]) {
      const trip = actor.ibusTrip;
      if (!trip) continue;
      if (trip.stage === 'riding' && trip.vehicleId === bus.id && trip.toStopId === stop.id) {
        delete actor.ridingVehicleId;
        bus.occupants = (bus.occupants || []).filter(id => id !== actor.id);
        actor.zone = 'town';
        actor.x = stop.point.x + 1.2; actor.y = stop.point.y + 1.2;
        const destination = building(trip.destinationId);
        const resume = trip.resumeActivity || `Going to ${destination?.name || trip.destinationId}`;
        const point = trip.resumePoint || destination?.interior.spawn || { x: actor.x, y: actor.y };
        delete actor.ibusTrip;
        actor.activity = resume;
        if (destination) this.hooks.goal(actor, destination.id, point, resume);
      } else if (trip.stage === 'waiting' && trip.fromStopId === stop.id
        && actor.zone === 'town'
        && Math.hypot(actor.x - stop.point.x, actor.y - stop.point.y) <= 3.5) {
        // Fare is paid on boarding, cash first then bank, into the till.
        const cash = Math.min(Math.max(0, actor.cash), IBUS_FARE);
        if (cash) this.hooks.transaction(actor, -cash, 'iBus fare ₹15');
        if (IBUS_FARE - cash > 0) {
          actor.bank -= IBUS_FARE - cash;
          state.ledger.push({ at: state.minutes, actor: actor.id, amount: -(IBUS_FARE - cash), reason: 'iBus fare ₹15 (bank)' });
          state.ledger = state.ledger.slice(-500);
        }
        state.ibus!.revenue += IBUS_FARE;
        state.ibus!.passengersCarried++;
        trip.stage = 'riding';
        trip.vehicleId = bus.id;
        actor.ridingVehicleId = bus.id;
        actor.zone = 'town'; actor.x = bus.x; actor.y = bus.y;
        actor.activity = 'iBus me safar kar rahe hain';
        bus.occupants = [...new Set([...(bus.occupants || []), actor.id])];
        this.hooks.stop(actor.id);
      }
    }
  }

  tick(gm: number): void {
    if (!(gm > 0)) return;
    const stops = ibusStops();
    if (!stops.length) return;
    for (const bus of this.buses()) {
      const driver = this.driverFor(bus);
      if (driver) {
        bus.driver = driver.id;
        driver.vehicle = bus.id;
        driver.zone = 'town';
        driver.x = bus.x; driver.y = bus.y; driver.facing = bus.facing;
        if (!driver.urgentNeed) driver.activity = 'Driving the iBus (East corridor)';
      }
      // Passengers ride with the bus.
      for (const id of bus.occupants || []) {
        const passenger = this.state.npcs[id] || this.state.players[id];
        if (passenger?.ibusTrip?.stage === 'riding') {
          passenger.zone = 'town'; passenger.x = bus.x; passenger.y = bus.y;
        }
      }
      const index = this.stopIndex.get(bus.id) ?? 0;
      const target = stops[index % stops.length];
      if ((this.dwellUntil.get(bus.id) || 0) > this.state.minutes) {
        this.boardAlight(bus, target);
        continue;
      }
      if (Math.hypot(bus.x - target.point.x, bus.y - target.point.y) < 1.4) {
        this.boardAlight(bus, target);
        // Dwell until the next 15-minute departure slot so headway at a
        // stop is a real timetable, not whenever the bus happens by.
        const next = nextIbusDeparture(this.state.minutes + 0.01);
        this.dwellUntil.set(bus.id, Math.min(next, this.state.minutes + IBUS_HEADWAY_MINUTES));
        this.state.ibus!.lastDepartureAt = next;
        this.stopIndex.set(bus.id, (index + 1) % stops.length);
        this.paths.delete(bus.id);
        continue;
      }
      let path = this.paths.get(bus.id);
      if (!path?.length) {
        path = findPath('town', bus, target.point, undefined, true);
        this.paths.set(bus.id, path);
      }
      let budget = IBUS_SPEED * gm;
      while (budget > 0 && path.length) {
        const next = laneOffsetPoint(bus, path[0], 1.35);
        const dx = next.x - bus.x, dy = next.y - bus.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.08) { path.shift(); continue; }
        const step = Math.min(budget, dist);
        bus.x += dx / dist * step; bus.y += dy / dist * step;
        bus.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        budget -= step;
        if (step >= dist) path.shift();
      }
      if (!path.length && Math.hypot(bus.x - target.point.x, bus.y - target.point.y) >= 1.4) {
        // Off-route egress: head for the stop's road point directly.
        const dx = target.point.x - bus.x, dy = target.point.y - bus.y;
        const dist = Math.hypot(dx, dy) || 1;
        const step = Math.min(IBUS_SPEED * gm, dist);
        bus.x += dx / dist * step; bus.y += dy / dist * step;
        bus.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      }
      bus.fuel = Math.max(20, bus.fuel - gm * 0.01);
      if (driver) { driver.x = bus.x; driver.y = bus.y; driver.facing = bus.facing; }
    }
  }
}

