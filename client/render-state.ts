import type { Actor, DineInOrder, Point, Prop, WorldState } from '../shared/types';
import { sleepingBed } from '../shared/beds';
import { building } from '../shared/world';

const seatedStates = new Set(['choosing','seated','ordered','preparing','ready','serving','served','eating']);

/** Derived once per authoritative snapshot; never persisted or written into the world. */
export class RenderState {
  readonly actors: Actor[];
  readonly byZone = new Map<string, Actor[]>();
  readonly props = new Map<string, Map<string, Prop>>();
  readonly dining = new Map<string, DineInOrder>();
  readonly meals: DineInOrder[] = [];
  readonly beds = new Map<string, Prop>();
  readonly treatmentBeds = new Map<string, Prop>();

  constructor(readonly state: WorldState) {
    this.actors = [...Object.values(state.npcs), ...Object.values(state.players)];
    for (const [zone, props] of Object.entries(state.furniture)) this.props.set(zone, new Map(props.map(prop => [prop.id, prop])));
    for (const order of state.dineInOrders || []) {
      if (seatedStates.has(order.status) && !this.dining.has(order.customerId)) this.dining.set(order.customerId, order);
      if (order.status === 'serving' || ['served','eating'].includes(order.status) && order.servedAt !== undefined) this.meals.push(order);
    }
    for (const actor of this.actors) {
      if (actor.online === false && actor.id in state.players) continue;
      const zone = this.byZone.get(actor.zone);
      if (zone) zone.push(actor); else this.byZone.set(actor.zone, [actor]);
      const props = state.furniture[actor.zone] || building(actor.zone)?.interior.props || [];
      const bed = sleepingBed(actor, props, this.actors);
      if (bed) this.beds.set(actor.id, bed);
      if (actor.zone === 'hospital' && actor.hospitalUntil > state.minutes) {
        let nearest: Prop | undefined, best = Infinity;
        for (const prop of props) if (prop.kind === 'medical') {
          const distance = Math.hypot(actor.x - (prop.x + (prop.w || 1) / 2), actor.y - (prop.y + (prop.h || 1) + .7));
          if (distance < best) { nearest = prop; best = distance; }
        }
        if (nearest) this.treatmentBeds.set(actor.id, nearest);
      }
    }
  }
}

/** Include labels and speech bubbles before a character enters the camera. */
export function inRenderView(point: Point, view: { x: number; y: number; width: number; height: number }, padding = 128): boolean {
  return point.x >= view.x - padding && point.x <= view.x + view.width + padding
    && point.y >= view.y - padding && point.y <= view.y + view.height + padding;
}
