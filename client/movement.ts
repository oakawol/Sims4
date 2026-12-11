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
  static readonly BUFFER_MS = 170;
  static readonly EXTRAPOLATE_MS = 350;
  private samples = new Map<string, Sample[]>();
  private arrivals = new Map<string, number>();
  receive(entities: MovablePose[], now: number, keyPrefix = '') {
    for (const entity of entities) {
      const key = keyPrefix + entity.id;
      let list = this.samples.get(key);
      const last = list?.at(-1);
      if (!list || !last || last.zone !== entity.zone || distance(last, entity) > 8) {
        list = [];
        list.push({ x: entity.x, y: entity.y, zone: entity.zone, facing: entity.facing || 'down', at: now });
        this.samples.set(key, list);
        this.arrivals.set(key, now);
        continue;
      }
      const dtReal = now - (this.arrivals.get(key) ?? last.at);
      this.arrivals.set(key, now);
      // A snapshot landing a few ms after a movement packet (or vice
      // versa) is the same pose twice: refresh the newest sample in
      // place instead of adding a near-zero-length segment whose
      // implied velocity is a huge spike.
      if (dtReal < 25 && distance(last, entity) < .06) { last.x = entity.x; last.y = entity.y; last.facing = entity.facing || last.facing; continue; }
      // Cadence-normalised sample times. Packets are sent at a steady
      // 20 Hz but ARRIVE with +-15 ms network jitter; stamping samples
      // with arrival time makes segment lengths swing 25-75 ms, so
      // linear interpolation renders speed swinging ~3x packet to
      // packet — the remaining taxi jerk. Near-nominal gaps are
      // snapped toward 50 ms (real gaps/drops keep their length), with
      // a slow drift pull so virtual time never wanders from real time.
      let at: number;
      if (dtReal <= 90) {
        at = last.at + Math.max(46, Math.min(54, dtReal));
        at += (now - at) * .03;
        // A dropped packet hidden by jitter: arrival gap looks like
        // ~75 ms but the entity moved two packets' worth. Stretch the
        // segment back to its true length or rendered speed doubles
        // for that segment, then halves — a visible lurch.
        const prev = list.at(-2);
        if (prev) {
          const prevDist = distance(prev, last), dist = distance(last, entity);
          if (prevDist > .08 && dist > prevDist * 1.55 && dtReal > 58)
            at = last.at + Math.min(115, dtReal + 25);
        }
      } else at = last.at + dtReal;
      if (at <= last.at) at = last.at + 1;
      // Deadband: sub-centimetre server nudges (seated diners re-pinned to
      // their chair, waiters squeezed in an aisle) must not restart the
      // walk cycle or make the sprite tremble in place.
      const still = distance(last, entity) < .02;
      list.push({ x: still ? last.x : entity.x, y: still ? last.y : entity.y, zone: entity.zone, facing: entity.facing || 'down', at });
      // Keep ~1 second of history; older samples can never be rendered.
      while (list.length > 2 && list[1].at < at - 1000) list.shift();
      this.samples.set(key, list.slice(-24));
    }
  }
  position(entity: MovablePose, now: number, keyPrefix = ''): Point & { facing: string } {
    const list = this.samples.get(keyPrefix + entity.id);
    if (!list?.length || list.at(-1)!.zone !== entity.zone) return { x: entity.x, y: entity.y, facing: entity.facing || 'down' };
    const at = now - RemoteMovement.BUFFER_MS;
    if (at <= list[0].at) return list[0];
    for (let i = 1; i < list.length; i++) if (list[i].at >= at) {
      const a = list[i - 1], b = list[i], dt = Math.max(1, b.at - a.at), t = (at - a.at) / dt;
      // Cubic Hermite with finite-difference end velocities: rendered
      // velocity is continuous across packet boundaries instead of
      // stepping at every sample (linear interpolation's jerk).
      const prev = list[i - 2], next = list[i + 1];
      const avg = { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt };
      const cap = (v: Point) => {
        const limit = Math.hypot(avg.x, avg.y) * 1.3 + .001, mag = Math.hypot(v.x, v.y);
        return mag > limit ? { x: v.x * limit / mag, y: v.y * limit / mag } : v;
      };
      const va = cap(prev && b.at > prev.at
        ? { x: (b.x - prev.x) / (b.at - prev.at), y: (b.y - prev.y) / (b.at - prev.at) } : avg);
      const vb = cap(next && next.at > a.at
        ? { x: (next.x - a.x) / (next.at - a.at), y: (next.y - a.y) / (next.at - a.at) } : avg);
      const t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      return {
        x: h00 * a.x + h10 * dt * va.x + h01 * b.x + h11 * dt * vb.x,
        y: h00 * a.y + h10 * dt * va.y + h01 * b.y + h11 * dt * vb.y,
        facing: t < .5 ? a.facing : b.facing,
      };
    }
    const last = list.at(-1)!;
    // Extrapolation is for vehicles only: extrapolating a walking NPC past
    // their stop point, then snapping back on the next packet, is exactly
    // the restaurant jitter (waiters/diners stop-start every few tiles).
    // Velocity is measured over the last ~150 ms of samples (one packet
    // pair is too noisy) and decays exponentially, so a late packet
    // glides to a gentle stop instead of freezing mid-road and then
    // jumping — the client half of the taxi atak-atak.
    if (keyPrefix === 'v:' && at > last.at) {
      let anchor = list[0];
      for (let i = list.length - 2; i >= 0; i--) {
        anchor = list[i];
        if (last.at - anchor.at >= 120) break;
      }
      if (anchor.zone === last.zone && last.at > anchor.at) {
        const vx = (last.x - anchor.x) / (last.at - anchor.at), vy = (last.y - anchor.y) / (last.at - anchor.at);
        // Cap extrapolation speed at a fast vehicle (~16 tiles/s) so a
        // teleport/respawn sample cannot fling the sprite across town.
        if (Math.hypot(vx, vy) < 0.016) {
          const dt = Math.min(at - last.at, RemoteMovement.EXTRAPOLATE_MS);
          const tau = 180; // gentle decay: a late packet resumes without a speed step
          const travel = tau * (1 - Math.exp(-dt / tau));
          return { x: last.x + vx * travel, y: last.y + vy * travel, facing: last.facing };
        }
      }
    }
    return last;
  }
  /** Drop samples for entities that left the world. */
  prune(liveKeys: Set<string>) {
    for (const key of this.samples.keys()) if (!liveKeys.has(key)) { this.samples.delete(key); this.arrivals.delete(key); }
  }
}
