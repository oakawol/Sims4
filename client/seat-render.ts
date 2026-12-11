import type { Actor, Point, Prop } from '../shared/types';

/**
 * How a seated actor is drawn over their furniture.
 *
 * Props render at depth (prop.y + prop.h) * TILE, while actors used to
 * render at sprite.y + 5. A sofa seat point sits ~0.55 tile into the
 * sofa, so the sofa image (depth = its bottom edge) painted OVER the
 * actor's legs and hips — the person looked sunk inside the chair.
 * A seated actor must draw above the seat cushion/backrest, lifted a
 * few pixels so the hips rest on the cushion instead of the floor.
 */
export interface SeatRender {
  prop: Prop;
  /** Phaser depth: just above the seat prop's own depth. */
  depth: number;
  /** Pixels to lift the sprite so hips sit on the cushion. */
  liftPx: number;
  facing: 'up' | 'down' | 'left' | 'right';
}

const SEAT_KINDS = ['sofa', 'chair', 'bench', 'desk', 'table', 'counter'];
const SEATED_ACTIVITY = /sitting on |watching tv on sofa|relaxing on sofa|using pc at desk|reading a book|having chai at dining table|sitting at table|waiting to order|waiting for the kitchen|seated at|eating .* at table|eating at|drinking at/i;

export function isSeatedActor(actor: Actor, moving: boolean): boolean {
  if (moving || actor.vehicle) return false;
  if (actor.seatedAt?.zone === actor.zone) return true;
  if (actor.homeActivity?.seated && actor.homeActivity.seat
    && (actor.homeActivity.until || 0) > 0) return true;
  if (actor.leisure?.seated && actor.zone === actor.leisure.venueId) return true;
  return SEATED_ACTIVITY.test(actor.activity);
}

export function seatRender(actor: Actor, pose: Point, props: Prop[], tile: number): SeatRender | undefined {
  const wantedId = actor.seatedAt?.zone === actor.zone ? actor.seatedAt.propId
    : actor.homeActivity?.seatPropId
    || (actor.leisure?.seated ? actor.leisure.seatId : undefined);
  let prop = wantedId ? props.find(p => p.id === wantedId) : undefined;
  if (!prop) {
    // Dining/desk workers and legacy saves carry no seat id: use the
    // seat prop whose cushion the actor is physically on.
    prop = props.filter(p => SEAT_KINDS.includes(p.kind))
      .filter(p => pose.x >= p.x - .35 && pose.x < p.x + (p.w || 1) + .35
        && pose.y >= p.y - .35 && pose.y < p.y + (p.h || 1) + .35)
      .sort((a, b) => Math.hypot(pose.x - a.x - (a.w || 1) / 2, pose.y - a.y - (a.h || 1) / 2)
        - Math.hypot(pose.x - b.x - (b.w || 1) / 2, pose.y - b.y - (b.h || 1) / 2))[0];
  }
  if (!prop) return undefined;
  const facingRaw = actor.seatedAt?.facing || actor.homeActivity?.facing || actor.facing;
  const facing = (['up', 'down', 'left', 'right'].includes(facingRaw) ? facingRaw : 'down') as SeatRender['facing'];
  return {
    prop,
    depth: (prop.y + (prop.h || 1)) * tile + 6,
    liftPx: prop.kind === 'sofa' ? 5 : 8,
    facing,
  };
}
