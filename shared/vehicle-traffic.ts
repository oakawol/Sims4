import type { Point, Vehicle } from './types';

/**
 * Inter-vehicle traffic behaviour for NPC drivers.
 *
 * Root cause of the intersection wobble: drivers steered at shared road
 * waypoints with no separation at all, so two vehicles could occupy the
 * same tile, orbit the same waypoint (capture radius missed at speed),
 * and flip heading forever. The stuck detector only fired when a vehicle
 * barely moved, but wobbling vehicles move plenty — just nowhere.
 *
 * Fixes provided here:
 *  - separation steering + follow/yield speed factor with deterministic
 *    priority (emergency vehicles win, then vehicle id order), so a
 *    head-on pair always has exactly one vehicle that gives way;
 *  - a keep-left lane offset (India drives on the left) so opposing
 *    vehicles pass on different lines instead of the same tile;
 *  - oscillation-based deadlock detection: lots of travel, almost no net
 *    displacement, or repeated heading flips.
 */

const EMERGENCY = /police|ambulance|fire/i;

/** Smoothstep 0 at/below `lo`, 1 at/above `hi`. Braking curves built on
 *  this ease in/out instead of snapping between stepped speed factors. */
export function smoothRamp(value: number, lo: number, hi: number): number {
  const t = Math.max(0, Math.min(1, (value - lo) / Math.max(1e-6, hi - lo)));
  return t * t * (3 - 2 * t);
}

/** Higher wins. Emergency vehicles first, then a stable id order so both
 *  drivers in a head-on pair agree on who yields. */
export function trafficPriority(vehicle: Pick<Vehicle, 'id' | 'kind' | 'name' | 'pursuit'>): number {
  return (vehicle.pursuit || EMERGENCY.test(`${vehicle.kind} ${vehicle.name}`) ? 1_000_000 : 0)
    + [...vehicle.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) / 1000;
}

export interface Separation {
  /** Unit-ish steering direction after separation is applied. */
  dirX: number;
  dirY: number;
  /** 0 = hold/yield, 1 = full speed. */
  speedFactor: number;
  /** Vehicle we are yielding to / following, if any. */
  blockerId?: string;
  headOn: boolean;
}

const FACING_DIR: Record<string, Point> = {
  up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
};

/**
 * Separation steering for one driver heading along (dirX, dirY).
 * `others` are nearby town vehicles (parked ones included: drivers slow
 * and steer around them instead of overlapping).
 */
export function separationSteering(
  self: Pick<Vehicle, 'id' | 'kind' | 'name' | 'pursuit'> & Point,
  dirX: number,
  dirY: number,
  others: Vehicle[],
  chase = false,
): Separation {
  const len = Math.hypot(dirX, dirY) || 1;
  let x = dirX / len;
  let y = dirY / len;
  let speedFactor = 1;
  let blockerId: string | undefined;
  let headOn = false;
  const myPriority = trafficPriority(self);

  for (const other of others) {
    if (other.id === self.id || other.zone !== 'town') continue;
    const dx = other.x - self.x;
    const dy = other.y - self.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 3.2 || dist < 1e-6) continue;
    const ahead = (dx * x + dy * y) / dist; // 1 = dead ahead, -1 = behind
    const lateral = (dx * -y + dy * x) / dist;
    const otherDir = FACING_DIR[other.facing] || { x: 0, y: 1 };
    const opposing = otherDir.x * x + otherDir.y * y < -0.5;

    // Push away from anything very close, strongest when overlapping.
    if (dist < 2.1) {
      const push = (2.1 - dist) * 0.9;
      x -= (dx / dist) * push;
      y -= (dy / dist) * push;
    }
    if (ahead <= 0.35) continue; // beside/behind us: steering push is enough

    if (other.driver && opposing && Math.abs(lateral) < 0.75 && dist < 3.2) {
      headOn = true;
      blockerId = other.id;
      // Exactly one side yields: the lower-priority driver holds and
      // steers to its left; the winner eases off slightly and passes.
      // Continuous ramps, not 0/0.25/0.55 steps: stepped factors made
      // taxis lurch stop-start as the gap crossed each threshold.
      if (myPriority < trafficPriority(other)) {
        speedFactor = Math.min(speedFactor, smoothRamp(dist, 1.7, 3.2) * 0.45);
        const leftX = y; // left of (x, y) in screen coords (y down)
        const leftY = -x;
        const steer = 0.8 * (1 - smoothRamp(dist, 1.7, 3.2) * 0.6);
        x += leftX * steer;
        y += leftY * steer;
      } else {
        speedFactor = Math.min(speedFactor, 0.6 + 0.4 * smoothRamp(dist, 1.6, 3.2));
      }
    } else if (dist < 2.4 && Math.abs(lateral) < 0.8) {
      // Following: match the gap, never ram. A parked vehicle beside the
      // lane (bay rows sit ~1.5 tiles off the carriageway) must not
      // brake passing traffic to a crawl — only a parked vehicle
      // squarely in the lane counts, and even then gently.
      if (!other.driver && Math.abs(lateral) > 0.45) continue;
      blockerId = other.id;
      const gapFactor = smoothRamp(dist, 1.15, 2.4);
      speedFactor = Math.min(speedFactor, other.driver ? Math.max(0.18, gapFactor) : Math.max(0.65, gapFactor));
    }
  }
  if (chase) speedFactor = Math.max(speedFactor, 0.45); // pursuit never fully stops
  const outLen = Math.hypot(x, y) || 1;
  return { dirX: x / outLen, dirY: y / outLen, speedFactor, blockerId, headOn };
}

/**
 * Lane discipline (Phase 3): two lanes each way on the 4-wide roads.
 * Slow / large traffic (two-wheelers, autos, iBus, school bus, vans)
 * keeps the outer lane; cars, SUVs, taxis and emergency vehicles use
 * the inner lane. Offsets are left-of-centre distances in tiles, so
 * eastbound and westbound each get two distinct lines (same north /
 * south, mirrored) instead of one shared line per direction.
 */
export const LANE_OFFSETS = [1.0, 0.45] as const;
const SLOW_LANE_KINDS = new Set(['scooter', 'motorcycle', 'bike', 'auto', 'ibus', 'schoolbus', 'bus', 'van', 'pickup']);
export function laneIndexForVehicle(vehicle: Pick<Vehicle, 'kind'>): 0 | 1 {
  return SLOW_LANE_KINDS.has(vehicle.kind) ? 0 : 1;
}
export function laneOffsetForVehicle(vehicle: Pick<Vehicle, 'kind'>): number {
  return LANE_OFFSETS[laneIndexForVehicle(vehicle)];
}

/** Keep-left lane offset for a waypoint, so opposing traffic uses
 *  different lines through the same intersection. */
export function laneOffsetPoint(from: Point, waypoint: Point, offset = 0.34): Point {
  const dx = waypoint.x - from.x;
  const dy = waypoint.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1.2) return waypoint; // final approach: aim at the real point
  // Left of travel direction.
  return { x: waypoint.x + (dy / len) * offset, y: waypoint.y - (dx / len) * offset };
}

/** True once the vehicle has passed the waypoint plane: orbiting a missed
 *  capture radius is what made cars circle/wobble on one tile. */
export function passedWaypoint(pos: Point, heading: number, waypoint: Point): boolean {
  const dx = waypoint.x - pos.x;
  const dy = waypoint.y - pos.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 1.7) return false;
  return dx * Math.cos(heading) + dy * Math.sin(heading) < -0.15;
}

export interface DeadlockSample {
  windowStart: number;
  startX: number;
  startY: number;
  travelled: number;
  flips: number;
  lastTurnSign: number;
}

/**
 * Feed one movement sample; returns true when the vehicle is deadlocked:
 * it has travelled a lot but ended up where it started (oscillation), or
 * its heading keeps flipping sign (wobble), over the sample window.
 */
export function updateDeadlock(
  sample: DeadlockSample | undefined,
  pos: Point,
  moved: number,
  heading: number,
  previousHeading: number | undefined,
  minutes: number,
): { sample: DeadlockSample; deadlocked: boolean } {
  const next: DeadlockSample = sample && minutes - sample.windowStart < 4
    ? { ...sample }
    : { windowStart: minutes, startX: pos.x, startY: pos.y, travelled: 0, flips: 0, lastTurnSign: 0 };
  next.travelled += moved;
  if (previousHeading !== undefined) {
    let diff = ((heading - previousHeading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    if (Math.abs(diff) > 0.35) {
      const sign = Math.sign(diff);
      if (next.lastTurnSign && sign !== next.lastTurnSign) next.flips++;
      next.lastTurnSign = sign;
    }
  }
  const elapsed = minutes - next.windowStart;
  const net = Math.hypot(pos.x - next.startX, pos.y - next.startY);
  const deadlocked = elapsed >= 1.2 && next.travelled > 2.4 && (net < 0.9 || next.flips >= 5);
  return { sample: next, deadlocked };
}

/** Pedestrian avoidance: NPC drivers brake/steer for people on foot ahead
 * (player included) instead of riding straight through them. Root cause
 * of the scooter hit: separation only considered other vehicles. */
export function pedestrianAvoidance(
  self: Point, dirX: number, dirY: number,
  pedestrians: (Point & { id: string })[],
): Separation {
  const len = Math.hypot(dirX, dirY) || 1;
  let x = dirX / len, y = dirY / len, speedFactor = 1, blockerId: string | undefined;
  for (const person of pedestrians) {
    const dx = person.x - self.x, dy = person.y - self.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 3.6 || dist < 1e-6) continue;
    const ahead = (dx * x + dy * y) / dist;
    const lateral = (dx * -y + dy * x) / dist;
    if (ahead <= 0.45 || Math.abs(lateral) > 0.85) continue;
    blockerId = person.id;
    // Continuous braking curve: full stop only within ~1.45 tiles, then
    // easing back to full speed by 3.6. The old 0/0.25/0.55 steps made
    // taxis freeze, lurch and freeze again beside every footpath crowd.
    // A person near the edge of the lane brakes us less than one centred.
    const centred = 1 - Math.abs(lateral) / 0.85;
    const brake = smoothRamp(dist, 1.45, 3.6);
    speedFactor = Math.min(speedFactor, dist < 1.45 ? 0 : 1 - (1 - brake) * (0.45 + 0.55 * centred));
    const side = lateral >= 0 ? -1 : 1; // steer to the opposite side
    const px = -y, py = x; const steer = 0.7 * (1 - brake);
    x += px * side * steer; y += py * side * steer;
  }
  const out = Math.hypot(x, y) || 1;
  return { dirX: x / out, dirY: y / out, speedFactor, blockerId, headOn: false };
}

/** Stable police search sector per officer (hash of id + dwell step), so
 * team-size changes never reshuffle sectors and officers don't cross
 * paths/wobble. Step advances after a dwell, expanding the ring. */
export function searchSectorPoint(known: Point, officerId: string, searchMinutes: number): Point {
  const hash = [...officerId].reduce((s, c) => s + c.charCodeAt(0) * 31, 7);
  const step = Math.floor(Math.max(0, searchMinutes) / 6);
  const ang = ((hash % 628) / 100) + step * 2.39996;
  const r = 3 + (hash % 4) * 2 + Math.min(12, step * 2);
  return { x: known.x + Math.cos(ang) * r, y: known.y + Math.sin(ang) * r };
}
