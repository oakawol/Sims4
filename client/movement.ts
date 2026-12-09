import type { Actor, Point, Prop, Vehicle, WorldState } from '../shared/types';
import { building } from '../shared/world';
import { isOpen, isOpenHoldingCell } from '../shared/pathfinding';
import { movementSpeed, impairedDirection } from '../shared/movement';

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const propsFor = (state: WorldState, zone: string): Prop[] => state.furniture[zone] || building(zone)?.interior.props || [];
// Matches the server's axis-separated, substepped collision movement.
function advance(point: Point, actor: Actor, state: WorldState, dx: number, dy: number, seconds: number, running = false) {
  const speed = movementSpeed(actor, state.vehicles.find(v => v.id === actor.vehicle), running);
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
    const maxError = Math.max(3, movementSpeed(actor, state.vehicles.find(v => v.id === actor.vehicle), this.running) * state.speed * .8);
    if (!this.pose || this.pose.zone !== actor.zone || this.pose.vehicle !== actor.vehicle || distance(this.pose, actor) > maxError || !this.allowed(actor, state)) {
      this.pose = { x: actor.x, y: actor.y, zone: actor.zone, vehicle: actor.vehicle, facing: actor.facing };
      this.correction = { x: 0, y: 0 }; return;
    }
    if (this.dx || this.dy) {
      // One simulation tick of lead absorbs the server's 100 ms step phase.
      const target = { x: actor.x, y: actor.y };
      advance(target, actor, state, this.dx, this.dy, .1, this.running);
      const error = distance(target, this.pose);
      this.correction = error > .4 ? { x: target.x - this.pose.x, y: target.y - this.pose.y } : { x: 0, y: 0 };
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
      const blend = 1 - Math.exp(-seconds / .22);
      const x = pose.x + this.correction.x * blend, y = pose.y + this.correction.y * blend;
      const props = propsFor(state, actor.zone);
      if (isOpen(actor.zone, x, y, props) && (actor.jailUntil <= state.minutes || actor.zone === 'police' && isOpenHoldingCell(x,y,props))) { pose.x = x; pose.y = y; }
      this.correction.x *= 1 - blend; this.correction.y *= 1 - blend;
    } else if (now - this.stoppedAt > 180 || !available) {
      // Let the final input reach the server before reconciling a released key.
      const blend = 1 - Math.exp(-seconds / .07);
      pose.x += (actor.x - pose.x) * blend; pose.y += (actor.y - pose.y) * blend;
      pose.facing = actor.facing;
      this.correction = { x: 0, y: 0 };
    }
    return pose;
  }
}

type Sample = Point & { at: number; zone: string };
export class RemoteMovement {
  private samples = new Map<string, Sample[]>();
  receive(actors: Actor[], now: number) {
    for (const actor of actors) {
      let list = this.samples.get(actor.id);
      if (!list || list.at(-1)?.zone !== actor.zone || distance(list.at(-1)!, actor) > 8) list = [];
      list.push({ x: actor.x, y: actor.y, zone: actor.zone, at: now });
      this.samples.set(actor.id, list.slice(-6));
    }
  }
  position(actor: Actor, now: number): Point {
    const list = this.samples.get(actor.id);
    if (!list?.length || list.at(-1)!.zone !== actor.zone) return actor;
    const at = now - 480;
    if (at <= list[0].at) return list[0];
    for (let i = 1; i < list.length; i++) if (list[i].at >= at) {
      const a = list[i - 1], b = list[i], t = (at - a.at) / Math.max(1, b.at - a.at);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    const last=list.at(-1)!,prev=list[list.length-2]; if(prev&&prev.zone===last.zone&&last.at>prev.at){const dt=Math.min(at-last.at,300);const vx=(last.x-prev.x)/(last.at-prev.at),vy=(last.y-prev.y)/(last.at-prev.at);if(Math.hypot(vx,vy)<0.02)return{x:last.x+vx*dt,y:last.y+vy*dt};} return last;
  }
}
