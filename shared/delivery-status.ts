import type { RestaurantDeliverySummary, WorldState } from './types';

/** Derive anonymous activity from actual NPC orders before private player filtering. */
export function npcDeliverySummary(state: Pick<WorldState, 'minutes' | 'npcs' | 'foodOrders'>): RestaurantDeliverySummary {
  const day = Math.floor(state.minutes / 1440);
  const summary: RestaurantDeliverySummary = { day, queued: 0, preparing: 0, delivering: 0, deliveredToday: 0, orderedToday: 0 };
  for (const order of state.foodOrders || []) {
    if (!Object.prototype.hasOwnProperty.call(state.npcs, order.customerId)) continue;
    if (Math.floor(order.createdAt / 1440) === day) summary.orderedToday++;
    if (order.status === 'queued' || order.status === 'preparing' || order.status === 'delivering') summary[order.status]++;
    if (order.status === 'delivered' && Math.floor(order.updatedAt / 1440) === day) summary.deliveredToday++;
  }
  return summary;
}
