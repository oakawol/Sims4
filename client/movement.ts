import type { Actor, Point, Prop, Vehicle, WorldState } from '../shared/types';
import { building } from '../shared/world';
import { isOpen, isOpenHoldingCell } from '../shared/pathfinding';
import { movementSpeed, impairedDirection } from '../shared/movement';

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const propsFor = (state: WorldState, zone: string): Prop[] => state.furniture[zone] || building(zone)?.interior.props || [];
// Matches the server's axis-separated, substepped collision movement.
function advance(point: Point, actor: Actor, state: WorldState, dx: number, dy: number, seconds: number, running = false) {
  const speed = movementSpeed(actor, state.vehicles.find(v => v.id === actor.vehicle), running, (state.townLife as any)?.weather?.kind);
  ({ dx, dy } = impairedDirection(actor, dx, dy, state.minutes));
  const mx = dx * speed * state.speed * seconds, my = dy * speed * state.speed * seconds;
  const steps = Math.max(1, Math.ceil(Math.hypot(mx, my) / .3)), props = propsFor(state, actor.zone);
  for (let i = 0; i < steps; i++) {
    const open = (x:number,y:number) => isOpen(actor.zone,x,y,props)
      && (actor.jailUntil <= state.minutes || actor.zone === 'police' && isOpenHoldingCell(x,y,props));
    if (open(point.x + mx / steps, point.y)) point.x += mx / steps;
    if (open(point.x, point.y + my / steps)) point.y += my / steps;
  }
}

/** Owns a visual pose; authoritative snapshots are never mutated. */
export class LocalMovement {
  pose?: Point & { zone: string; vehicle?: string; facing: string };
  private actor?: Actor;
  private receivedAt = 0;
  private dx = 0;
  private dy = 0;
  private running = false;
  get isMoving() { return !!(this.dx || this.dy); }
  private stoppedAt = 0;
  private correction = { x: 0, y: 0 };
  private allowed(actor: Actor, state: WorldState) {
    return state.speed > 0 && !actor.medicalIncidentId && !actor.ridingVehicleId && (actor.intoxication?.blackoutUntil || 0) <= state.minutes && (actor.jailUntil <= state.minutes || actor.zone === 'police' && isOpenHoldingCell(actor.x,actor.y,propsFor(state,'police'))) && actor.hospitalUntil <= state.minutes && actor.needs.health > 5;
  }
  receive(actor: Actor, state: WorldState, now: number) {
    this.actor = actor; this.receivedAt = now;
    const maxError = Math.max(3, movementSpeed(actor, state.vehicles.find(v => v.id === actor.vehicle), this.running, (state.townLife as any)?.weather?.kind) * state.speed * .8);
    if (!this.pose || this.pose.zone !== actor.zone || this.pose.vehicle !== actor.vehicle || distance(this.pose, actor) > maxError || !this.allowed(actor, state)) {
      this.pose = { x: actor.x, y: actor.y, zone: actor.zone, vehicle: actor.vehicle, facing: actor.facing };
      this.correction = { x: 0, y: 0 }; return;
    }
    if (this.dx || this.dy) {
      // One simulation tick of lead absorbs the server's 100 ms step phase.
      const target = { x: actor.x, y: actor.y };
      advance(target, actor, state, this.dx, this.dy, .05, this.running);
      const error = distance(target, this.pose);
      this.correction = error > .06 ? { x: target.x - this.pose.x, y: target.y - this.pose.y } : { x: 0, y: 0 };
    }
  }
  update(state: WorldState, dx: number, dy: number, delta: number, now: number, connected: boolean, running = false) {
    const actor = this.actor, pose = this.pose;
    if (!actor || !pose) return;
    const available = connected && now - this.receivedAt < 750 && this.allowed(actor, state);
    if (!available) dx = dy = 0;
    if ((this.dx || this.dy) && !(dx || dy)) this.stoppedAt = now;
    this.dx = dx; this.dy = dy; this.running = available && running;
    const seconds = Math.min(delta, 100) / 1000;
    if (dx || dy) {
      advance(pose, actor, state, dx, dy, seconds, this.running);
      pose.facing = Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up';
      const blend = 1 - Math.exp(-seconds / .12);
      const x = pose.x + this.correction.x * blend, y = pose.y + this.correction.y * blend;
      const props = propsFor(state, actor.zone);
      if (isOpen(actor.zone, x, y, props) && (actor.jailUntil <= state.minutes || actor.zone === 'police' && isOpenHoldingCell(x,y,props))) { pose.x = x; pose.y = y; }
      this.correction.x *= 1 - blend; this.correction.y *= 1 - blend;
    } else if (now - this.stoppedAt > 90 || !available) {
      // Let the final input reach the server before reconciling a released key.
      const blend = 1 - Math.exp(-seconds / .05);
      pose.x += (actor.x - pose.x) * blend; pose.y += (actor.y - pose.y) * blend;
      pose.facing = actor.facing;
      this.correction = { x: 0, y: 0 };
    }
    return pose;
  }
}

/**
 * Click-to-move steering. Manual input cancels it in the scene; here we
 * follow path waypoints and detect being stuck against street furniture
 * (a signpost used to trap the player forever): repath once, then stop
 * instead of walking in place indefinitely.
 */
export class ClickMove {
  path: Point[] = [];
  target?: Point;
  zone = '';
  private lastPos?: Point;
  private lastProgressAt = 0;
  private repaths = 0;
  get active() { return this.path.length > 0; }
  start(path: Point[], target: Point, zone: string, now: number) {
    this.path = path.map(point => ({ ...point }));
    this.target = { ...target };
    this.zone = zone;
    this.lastPos = undefined;
    this.lastProgressAt = now;
    this.repaths = 0;
  }
  restart(path: Point[], now: number) {
    this.path = path.map(point => ({ ...point }));
    this.lastPos = undefined;
    this.lastProgressAt = now;
  }
  cancel() { this.path = []; this.target = undefined; this.zone = ''; }
  direction(pos: Point, now: number): { dx: number; dy: number; repath?: boolean } {
    while (this.path.length && distance(pos, this.path[0]) < .35) this.path.shift();
    if (!this.path.length) { this.cancel(); return { dx: 0, dy: 0 }; }
    if (!this.lastPos || distance(pos, this.lastPos) >= .08) {
      this.lastPos = { ...pos };
      this.lastProgressAt = now;
    } else if (now - this.lastProgressAt > 1200) {
      if (this.repaths < 1) {
        this.repaths++;
        this.lastProgressAt = now;
        this.lastPos = undefined;
        return { dx: 0, dy: 0, repath: true };
      }
      this.cancel();
      return { dx: 0, dy: 0 };
    }
    const next = this.path[0], d = distance(pos, next) || 1;
    return { dx: (next.x - pos.x) / d, dy: (next.y - pos.y) / d };
  }
}

type Sample = Point & { at: number; zone: string; facing: string };
export type MovablePose = Point & { id: string; zone: string; facing?: string };

/**
 * Interpolation buffer for remote actors, vehicles and animals.
 *
 * Authoritative poses now arrive at 20 Hz, so rendering only needs a short
 * 110 ms buffer (about two packets) instead of the old 480 ms delay that
 * made NPCs and traffic feel like they were wading through syrup, then
 * surging to catch up. Between packets we interpolate linearly; after the
 * newest packet we extrapolate with the last velocity for at most 160 ms
 * so a dropped packet never freezes a moving vehicle.
 */
export class RemoteMovement {
  static readonly BUFFER_MS = 110;
  static readonly EXTRAPOLATE_MS = 160;
  private samples = new Map<string, Sample[]>();
  receive(entities: MovablePose[], now: number, keyPrefix = '') {
    for (const entity of entities) {
      const key = keyPrefix + entity.id;
      let list = this.samples.get(key);
      const last = list?.at(-1);
      if (!list || !last || last.zone !== entity.zone || distance(last, entity) > 8) list = [];
      else if (last.at === now) { last.x = entity.x; last.y = entity.y; last.facing = entity.facing || last.facing; continue; }
      list.push({ x: entity.x, y: entity.y, zone: entity.zone, facing: entity.facing || 'down', at: now });
      // Keep ~1 second of history; older samples can never be rendered.
      while (list.length > 2 && list[1].at < now - 1000) list.shift();
      this.samples.set(key, list.slice(-24));
    }
  }
  position(entity: MovablePose, now: number, keyPrefix = ''): Point & { facing: string } {
    const list = this.samples.get(keyPrefix + entity.id);
    if (!list?.length || list.at(-1)!.zone !== entity.zone) return { x: entity.x, y: entity.y, facing: entity.facing || 'down' };
    const at = now - RemoteMovement.BUFFER_MS;
    if (at <= list[0].at) return list[0];
    for (let i = 1; i < list.length; i++) if (list[i].at >= at) {
      const a = list[i - 1], b = list[i], t = (at - a.at) / Math.max(1, b.at - a.at);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, facing: t < .5 ? a.facing : b.facing };
    }
    const last = list.at(-1)!, prev = list[list.length - 2];
    if (prev && prev.zone === last.zone && last.at > prev.at) {
      const dt = Math.min(at - last.at, RemoteMovement.EXTRAPOLATE_MS);
      if (dt > 0) {
        const vx = (last.x - prev.x) / (last.at - prev.at), vy = (last.y - prev.y) / (last.at - prev.at);
        // Cap extrapolation speed at a fast vehicle (~16 tiles/s) so a
        // teleport/respawn sample cannot fling the sprite across town.
        if (Math.hypot(vx, vy) < 0.016) return { x: last.x + vx * dt, y: last.y + vy * dt, facing: last.facing };
      }
    }
    return last;
  }
  /** Drop samples for entities that left the world. */
  prune(liveKeys: Set<string>) {
    for (const key of this.samples.keys()) if (!liveKeys.has(key)) this.samples.delete(key);
  }
}
