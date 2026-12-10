import type { Actor, Point, Prop } from './types';

/**
 * Generic public seating: waiting sofas/benches and loose chairs.
 *
 * A sofa/bench prop is several one-tile seats side by side (the red
 * hospital waiting sofa seats three), a chair is one seat. Slots are
 * reserved through Actor.seatedAt so two people never share a cushion,
 * and anyone already physically sitting there (home sofa, dining order,
 * nightlife table) also blocks the slot.
 */

export interface SeatSlot {
  slot: number;
  point: Point;
  facing: 'up' | 'down' | 'left' | 'right';
  /** Dining/desk chairs step backwards out; lounge chairs step forwards. */
  stepBack?: boolean;
}

export const isSeatProp = (prop: Prop) => prop.kind === 'sofa' || prop.kind === 'chair';

/** Seat facing: chairs face their nearest desk/table; a sofa faces its
 *  television when one stands in front of it, otherwise out (down). */
function seatFacing(prop: Prop, props: Prop[]): SeatSlot['facing'] {
  const rotation = ((prop.rotation || 0) % 360 + 360) % 360;
  // Same convention as the dining-chair art: an east-side seat (rotation
  // 90) faces left toward its table, a west-side seat (270) faces right.
  if (rotation === 90) return 'left';
  if (rotation === 180) return 'up';
  if (rotation === 270) return 'right';
  if (prop.kind === 'sofa') {
    const centre = { x: prop.x + (prop.w || 1) / 2, y: prop.y + (prop.h || 1) / 2 };
    const tv = props.filter(p => p.kind === 'television' &&
      Math.abs(p.x + (p.w || 1) / 2 - centre.x) <= 2.6 && Math.abs(p.y + (p.h || 1) / 2 - centre.y) <= 3.2)
      .sort((a, b) => Math.hypot(a.x - centre.x, a.y - centre.y) - Math.hypot(b.x - centre.x, b.y - centre.y))[0];
    if (tv) return tv.y + (tv.h || 1) / 2 < centre.y ? 'up' : 'down';
  }
  if (prop.kind === 'chair') {
    const centre = { x: prop.x + (prop.w || 1) / 2, y: prop.y + (prop.h || 1) / 2 };
    const anchor = props
      .filter(p => p.id !== prop.id && ['desk', 'table', 'counter', 'workbench'].includes(p.kind))
      .sort((a, b) => Math.hypot(a.x + (a.w || 1) / 2 - centre.x, a.y + (a.h || 1) / 2 - centre.y)
        - Math.hypot(b.x + (b.w || 1) / 2 - centre.x, b.y + (b.h || 1) / 2 - centre.y))[0];
    if (anchor && Math.hypot(anchor.x + (anchor.w || 1) / 2 - centre.x, anchor.y + (anchor.h || 1) / 2 - centre.y) <= 2.0) {
      const dx = anchor.x + (anchor.w || 1) / 2 - centre.x;
      const dy = anchor.y + (anchor.h || 1) / 2 - centre.y;
      return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    }
  }
  return 'down';
}

export function seatSlots(prop: Prop, props: Prop[] = []): SeatSlot[] {
  if (!isSeatProp(prop)) return [];
  const facing = seatFacing(prop, props);
  const centre = { x: prop.x + (prop.w || 1) / 2, y: prop.y + (prop.h || 1) / 2 };
  const stepBack = prop.kind === 'chair' && props.some(p => p.id !== prop.id
    && ['desk', 'table', 'counter', 'workbench'].includes(p.kind)
    && Math.hypot(p.x + (p.w || 1) / 2 - centre.x, p.y + (p.h || 1) / 2 - centre.y) <= 2.0);
  const w = prop.w || 1, h = prop.h || 1;
  const count = prop.kind === 'sofa' ? Math.max(1, Math.round(w)) : 1;
  return Array.from({ length: count }, (_, slot) => ({
    slot,
    point: prop.kind === 'sofa'
      ? { x: prop.x + slot + 0.5, y: prop.y + Math.min(0.55, h / 2 + 0.05) }
      : { x: prop.x + w / 2, y: prop.y + h / 2 + 0.05 },
    facing,
    stepBack,
  }));
}

const SITTING_ACTIVITY = /sitting|seated|watching tv|relaxing on|reading a book|using pc|having chai|eating|drinking|waiting to order|waiting for the kitchen/i;

/** Is this slot already taken by someone other than `exceptId`? */
export function seatTaken(actors: Actor[], zone: string, prop: Prop, slot: SeatSlot, exceptId: string): boolean {
  return actors.some(other => {
    if (other.id === exceptId || other.zone !== zone) return false;
    if (other.seatedAt?.zone === zone && other.seatedAt.propId === prop.id && other.seatedAt.slot === slot.slot) return true;
    if (other.leisure?.seated && other.leisure.venueId === zone && other.leisure.seatId === prop.id) return true;
    // Someone physically sitting on this cushion (NPC home/dining seat).
    return Math.hypot(other.x - slot.point.x, other.y - slot.point.y) < 0.45 && SITTING_ACTIVITY.test(other.activity);
  });
}

/** Nearest free slot on the prop for an actor standing at `from`. */
export function freeSeatSlot(actors: Actor[], zone: string, prop: Prop, props: Prop[], from: Point, exceptId: string): SeatSlot | undefined {
  return seatSlots(prop, props)
    .filter(slot => !seatTaken(actors, zone, prop, slot, exceptId))
    .sort((a, b) => Math.hypot(a.point.x - from.x, a.point.y - from.y) - Math.hypot(b.point.x - from.x, b.point.y - from.y))[0];
}

/** Where to step when standing up. A sofa faces out, so step in front of
 * it; a chair faces its table/desk, so step backwards out of the chair
 * instead of into the furniture it faces. */
export function standPoint(prop: Prop, slot: SeatSlot): Point {
  const step = { down: [0, 1.15], up: [0, -1.15], left: [-1.15, 0], right: [1.15, 0] }[slot.facing];
  const sign = slot.stepBack ? -1 : 1;
  return { x: slot.point.x + sign * step[0], y: slot.point.y + sign * step[1] };
}
