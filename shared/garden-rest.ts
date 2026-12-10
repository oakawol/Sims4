import type { Actor, Point, Prop, WorldState } from './types';
import { building } from './world';
import { standAt } from './pathfinding';
import { isSeatProp, seatSlots, type SeatSlot } from './seating';

/**
 * Weekday "Resting in the Rajwada gardens" leisure stop.
 *
 * The old routine sent every resting resident to one of three hardcoded
 * town coordinates (`58 + index % 3, 23.7` — stale pre-map-240 points
 * that are not even in the garden any more), so a dozen NPCs stood
 * stacked on the same tile while the garden benches sat empty.
 *
 * Now a resting resident reserves one unique seat slot on a real
 * Rajwada garden bench / patio sofa / armchair through the shared
 * `seatedAt` reservation, walks to that exact cushion and sits facing
 * the seat's facing. When every seat is taken the overflow strolls to
 * a unique garden point instead of stacking, and when even those are
 * full the caller falls back to relaxing at home.
 */

export const GARDEN_REST_ZONE = 'rajwada';
export const GARDEN_REST_ACTIVITY = 'Resting on a bench in the Rajwada gardens';
export const GARDEN_STROLL_ACTIVITY = 'Strolling in the Rajwada gardens';

export interface GardenRestSpot {
  kind: 'seat' | 'stroll';
  zone: string;
  point: Point;
  activity: string;
  propId?: string;
  slot?: number;
  facing?: 'up' | 'down' | 'left' | 'right';
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Garden seat props, benches first, then patio sofas, then armchairs. */
export function gardenRestSeats(state: WorldState): Prop[] {
  const props = state.furniture[GARDEN_REST_ZONE]
    || building(GARDEN_REST_ZONE)?.interior.props || [];
  const rank = (prop: Prop) => /bench/i.test(prop.name) ? 0
    : /sofa/i.test(prop.name) ? 1 : 2;
  return props.filter(isSeatProp)
    .sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
}

function gardenProps(state: WorldState): Prop[] {
  return state.furniture[GARDEN_REST_ZONE]
    || building(GARDEN_REST_ZONE)?.interior.props || [];
}

const RESTING = /Resting on a (bench|sofa|armchair) in the Rajwada gardens|Strolling in the Rajwada gardens/;

/**
 * Drop garden-rest reservations whose holder has moved on to another
 * routine (work, meal, sleep…), so a preempted rest never blocks a
 * bench forever. Weekend-garden and player reservations are untouched:
 * only holders still travelling to / sitting in this rest keep theirs.
 */
export function cleanupGardenRestSeats(state: WorldState): void {
  for (const actor of Object.values(state.npcs)) {
    if (actor.seatedAt?.zone !== GARDEN_REST_ZONE) continue;
    if (actor.weekendGarden && !actor.weekendGarden.done) continue;
    const travelling = actor.targetZone === GARDEN_REST_ZONE && RESTING.test(actor.activity);
    const sitting = actor.zone === GARDEN_REST_ZONE && RESTING.test(actor.activity);
    if (!travelling && !sitting) delete actor.seatedAt;
  }
}

/** Release this actor's garden-rest reservation, if it holds one. */
export function releaseGardenRestSeat(actor: Actor): void {
  if (actor.seatedAt?.zone === GARDEN_REST_ZONE && !actor.weekendGarden) {
    delete actor.seatedAt;
  }
}

/** Unique stroll points around the plaza paths and lawns (overflow). */
export function gardenStrollPoints(state: WorldState): Point[] {
  const room = building(GARDEN_REST_ZONE)!;
  const { width, height, spawn } = room.interior;
  const props = gardenProps(state);
  const points: Point[] = [];
  for (const fy of [0.2, 0.38, 0.62, 0.8]) for (const fx of [0.16, 0.34, 0.66, 0.84]) {
    const point = standAt(GARDEN_REST_ZONE, { x: width * fx, y: height * fy }, props);
    if (dist(point, spawn) < 3) continue;
    if (!points.some(p => dist(p, point) < 1.6)) points.push(point);
  }
  return points;
}

/**
 * Reserve a unique garden seat (or overflow stroll point) for `actor`.
 * Idempotent across brain ticks: a still-valid reservation is returned
 * unchanged, so the resident never hops benches mid-rest. Returns
 * undefined when seats and stroll points are all taken — the caller
 * then relaxes at home instead of stacking on someone.
 */
export function reserveGardenRestSpot(state: WorldState, actor: Actor): GardenRestSpot | undefined {
  cleanupGardenRestSeats(state);
  const props = gardenProps(state);
  const actors = [...Object.values(state.npcs), ...Object.values(state.players)];

  // Keep an existing valid reservation (legacy duplicates: the lower
  // actor id keeps the cushion, the other resident re-books).
  const held = actor.seatedAt;
  if (held?.zone === GARDEN_REST_ZONE && !actor.weekendGarden) {
    const prop = props.find(p => p.id === held.propId && isSeatProp(p));
    const slot = prop && seatSlots(prop, props).find(s => s.slot === held.slot);
    const duplicate = actors.some(other => other.id < actor.id
      && other.seatedAt?.zone === GARDEN_REST_ZONE
      && other.seatedAt.propId === held.propId && other.seatedAt.slot === held.slot);
    if (prop && slot && !duplicate) {
      held.x = slot.point.x; held.y = slot.point.y; held.facing = slot.facing;
      return { kind: 'seat', zone: GARDEN_REST_ZONE, point: slot.point,
        activity: GARDEN_REST_ACTIVITY, propId: prop.id, slot: slot.slot, facing: slot.facing };
    }
    delete actor.seatedAt;
  }

  // Spread across benches: emptiest prop first, rotated by resident so
  // neighbours do not all queue for the same bench.
  const occupancy = (prop: Prop) => actors.filter(other => other.id !== actor.id
    && other.seatedAt?.zone === GARDEN_REST_ZONE && other.seatedAt.propId === prop.id).length;
  const seed = [...actor.id].reduce((n, c) => n + c.charCodeAt(0), 0);
  // A reservation blocks its cushion even while the holder is still
  // travelling to the garden (their zone is not 'rajwada' yet) — the
  // generic seatTaken() zone check would re-issue the same cushion.
  const slotTaken = (prop: Prop, slot: SeatSlot) => actors.some(other => {
    if (other.id === actor.id) return false;
    if (other.seatedAt?.zone === GARDEN_REST_ZONE
      && other.seatedAt.propId === prop.id && other.seatedAt.slot === slot.slot) return true;
    if (other.weekendGarden && !other.weekendGarden.done
      && other.weekendGarden.seatPropId === prop.id
      && other.weekendGarden.seatSlot === slot.slot) return true;
    return other.zone === GARDEN_REST_ZONE
      && dist(other, slot.point) < 0.45
      && /sitting|resting on a/i.test(other.activity);
  });
  const seats = gardenRestSeats(state)
    .map((prop, index) => ({ prop, index }))
    .sort((a, b) => occupancy(a.prop) - occupancy(b.prop)
      || a.index - b.index
      || ((a.index + seed) % 7) - ((b.index + seed) % 7));
  for (const { prop } of seats) {
    const free = seatSlots(prop, props)
      .filter(slot => !slotTaken(prop, slot))
      .sort((a, b) => a.slot - b.slot)[0];
    if (!free) continue;
    actor.seatedAt = { zone: GARDEN_REST_ZONE, propId: prop.id, slot: free.slot,
      x: free.point.x, y: free.point.y, facing: free.facing, since: state.minutes };
    return { kind: 'seat', zone: GARDEN_REST_ZONE, point: free.point,
      activity: GARDEN_REST_ACTIVITY, propId: prop.id, slot: free.slot, facing: free.facing };
  }

  // Overflow: stroll to a garden point nobody else is using/targeting.
  releaseGardenRestSeat(actor);
  const used = actors.filter(other => other.id !== actor.id).flatMap(other => [
    ...(other.zone === GARDEN_REST_ZONE ? [{ x: other.x, y: other.y }] : []),
    ...(other.targetZone === GARDEN_REST_ZONE && other.target ? [other.target] : []),
  ]);
  const stroll = gardenStrollPoints(state)
    .filter(point => !used.some(p => dist(p, point) < 1.4))
    .sort((a, b) => dist(a, actor) - dist(b, actor))[0];
  if (!stroll) return undefined;
  return { kind: 'stroll', zone: GARDEN_REST_ZONE, point: stroll, activity: GARDEN_STROLL_ACTIVITY };
}

/** Settle a resting resident onto their reserved cushion, facing out. */
export function settleGardenRest(state: WorldState, actor: Actor, spot: GardenRestSpot): boolean {
  if (spot.kind !== 'seat' || actor.zone !== GARDEN_REST_ZONE) return false;
  if (dist(actor, spot.point) > 1.3) return false;
  actor.x = spot.point.x; actor.y = spot.point.y;
  if (spot.facing) actor.facing = spot.facing;
  return true;
}
