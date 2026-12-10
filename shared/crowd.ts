import type { Point } from './types';

/**
 * Crowd dispersion helpers: stop every resident doing the same thing on the
 * same tile at the same minute.
 *
 * All three helpers are pure and deterministic — the same id / position
 * always gives the same answer, on server and client, with no Math.random
 * and no state. That matters for prediction: both sides must agree where an
 * NPC is heading without extra network traffic.
 *
 * Typical use when wiring a routine (parent integration):
 *   const leaveAt = shiftStart + scheduleOffsetFor(npc.id);   // staggered
 *   const waitAt = { x: door.x + slot.x, y: door.y + slot.y } // not stacked
 *   const push = separationSteering(npc, nearby);             // nudge apart
 */

/** Earliest schedule offset, in game minutes before the nominal time. */
export const SCHEDULE_OFFSET_MIN = -20;
/** Latest schedule offset, in game minutes after the nominal time. */
export const SCHEDULE_OFFSET_MAX = 25;
/** Door waiting spots sit on a ring this many tiles from the door… */
export const DOOR_SLOT_MIN_RADIUS = 2;
/** …and no further than this many tiles from it. */
export const DOOR_SLOT_MAX_RADIUS = 4;
/** Neighbours closer than this many tiles push an actor away. */
export const DEFAULT_SEPARATION_RADIUS = 1.5;

/** Golden angle: successive slots land spread around the ring, not clumped. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const GOLDEN_FRACTION = (Math.sqrt(5) - 1) / 2;

/**
 * FNV-1a with a murmur-style avalanche finaliser. The finaliser is what
 * decorrelates near-identical ids ("npc-1", "npc-2", …): without it their
 * hashes differ only in the low bits and `% 46` would cluster them onto
 * neighbouring offsets instead of scattering them across the whole range.
 */
function hash32(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Deterministic value in [0, 1) for a seed string. */
function unitInterval(seed: string): number {
  return hash32(seed) / 4294967296;
}

/**
 * Per-actor schedule stagger in game minutes, an integer in [-20, +25].
 *
 * Add it to a nominal time (shift start, meal time, leaving home) so a
 * whole workplace or apartment block does not move on the same minute.
 * The window is slightly late-biased (+25 vs -20) so staggering alone
 * rarely makes anyone early enough to arrive before a place opens.
 * Stable per id: an NPC keeps their own habit day after day.
 */
export function scheduleOffsetFor(id: string | number): number {
  const span = SCHEDULE_OFFSET_MAX - SCHEDULE_OFFSET_MIN + 1; // 46 values
  return SCHEDULE_OFFSET_MIN + (hash32(`schedule:${id}`) % span);
}

/**
 * Waiting/arrival spot offset from a door, as a radial offset of
 * 2–4 tiles: add it to the door position to get where this actor should
 * stand or head for, instead of every actor targeting the door tile itself.
 *
 * The angle and radius come from the actor id, so different actors get
 * different spots around the ring (unique-ish: exact collisions need a
 * 32-bit hash collision). `slotIndex` is for re-queues / successive
 * arrivals: each next slot rotates by the golden angle and steps the
 * radius, so one actor's successive spots — or a queue handed slots
 * 0, 1, 2, … — spread around the ring rather than piling up.
 *
 * The caller still owns walkability: if the resulting point lands inside
 * a wall, nudge/snap it there; this helper only disperses.
 */
export function doorSlotOffset(actorId: string | number, slotIndex = 0): Point {
  const slot = Number.isFinite(slotIndex) ? Math.trunc(slotIndex) : 0;
  const angle = unitInterval(`door-angle:${actorId}`) * Math.PI * 2 + slot * GOLDEN_ANGLE;
  const radiusFraction = unitInterval(`door-radius:${actorId}`) + slot * GOLDEN_FRACTION;
  const wrapped = ((radiusFraction % 1) + 1) % 1;
  const radius = DOOR_SLOT_MIN_RADIUS
    + wrapped * (DOOR_SLOT_MAX_RADIUS - DOOR_SLOT_MIN_RADIUS);
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

export interface SeparationOptions {
  /** Personal-space radius in tiles. Default {@link DEFAULT_SEPARATION_RADIUS}. */
  radius?: number;
  /** Cap on the returned vector's magnitude. Default 1. */
  strength?: number;
}

/**
 * Lightweight pedestrian separation: a steering nudge away from nearby
 * neighbours, to add (scaled by the caller) to an actor's heading or
 * target so walkers do not overlap or walk through each other.
 *
 * Each neighbour inside `radius` pushes directly away with a weight that
 * fades quadratically to zero at the edge of the radius, so a neighbour
 * at arm's length barely matters and one on the same tile pushes hardest.
 * The summed vector is capped at `strength` (default 1), so a dense crowd
 * cannot fling an actor; scale the result by speed/weight when applying.
 *
 * Returns {x: 0, y: 0} when nobody is close. A neighbour exactly on top
 * of `pos` has no away-direction, so one is derived deterministically
 * from the actor's own id (falling back to the neighbour's id, then its
 * list index): two stacked actors therefore push in different directions
 * and actually separate instead of moving together. A neighbour with the
 * same id as `pos` is ignored, so callers may pass a list containing self.
 *
 * Note: this is the pedestrian namesake of the vehicle
 * `separationSteering` in vehicle-traffic.ts, which has a different
 * signature (heading + speed factor) — import from the right module.
 */
export function separationSteering(
  pos: Point & { id?: string | number },
  neighbors: readonly (Point & { id?: string | number })[],
  options: SeparationOptions = {},
): Point {
  const radius = options.radius !== undefined && Number.isFinite(options.radius) && options.radius > 0
    ? options.radius
    : DEFAULT_SEPARATION_RADIUS;
  const strength = options.strength !== undefined && Number.isFinite(options.strength) && options.strength > 0
    ? options.strength
    : 1;

  let x = 0;
  let y = 0;
  for (let i = 0; i < neighbors.length; i++) {
    const neighbor = neighbors[i];
    if (!Number.isFinite(neighbor.x) || !Number.isFinite(neighbor.y)) continue;
    if (pos.id !== undefined && neighbor.id !== undefined && String(neighbor.id) === String(pos.id)) continue;

    const dx = pos.x - neighbor.x;
    const dy = pos.y - neighbor.y;
    const dist = Math.hypot(dx, dy);
    if (dist >= radius) continue;

    const fade = 1 - dist / radius;
    const weight = fade * fade;
    if (dist > 1e-9) {
      x += (dx / dist) * weight;
      y += (dy / dist) * weight;
    } else {
      // Perfectly stacked: pick this actor's own deterministic escape
      // direction at full weight (fade is 1 at distance 0).
      const seed = pos.id !== undefined
        ? `separation:${pos.id}`
        : neighbor.id !== undefined
          ? `separation-away:${neighbor.id}`
          : `separation-index:${i}`;
      const angle = unitInterval(seed) * Math.PI * 2;
      x += Math.cos(angle) * weight;
      y += Math.sin(angle) * weight;
    }
  }

  const magnitude = Math.hypot(x, y);
  if (magnitude > strength) {
    x = (x / magnitude) * strength;
    y = (y / magnitude) * strength;
  }
  return { x, y };
}
