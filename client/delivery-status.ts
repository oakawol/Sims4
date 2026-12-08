import type { WorldState } from '../shared/types';
import { npcDeliverySummary } from '../shared/delivery-status';
import './delivery-status.css';

/** The server supplies public NPC totals independently from your private orders. */
export function renderNpcDeliveryStatus(state: WorldState): string {
  const counts = state.restaurantDeliverySummary || npcDeliverySummary(state);
  const stats = [
    ['queued', 'Queued', counts.queued],
    ['preparing', 'Preparing', counts.preparing],
    ['delivering', 'Out for delivery', counts.delivering],
    ['deliveredToday', 'Delivered today', counts.deliveredToday],
  ] as const;
  return `<section class="npc-delivery-status" aria-label="Neighbour online deliveries"><header><h3>Neighbour deliveries</h3><small>DAY ${counts.day + 1}</small></header><p>${counts.orderedToday} online ${counts.orderedToday === 1 ? 'order' : 'orders'} placed today by town residents.</p><dl>${stats.map(([key, label, count]) => `<div><dt>${label}</dt><dd data-delivery-stat="${key}">${count}</dd></div>`).join('')}</dl>${counts.orderedToday === 0 && counts.queued + counts.preparing + counts.delivering === 0 ? `<small class="delivery-quiet">${state.speed === 0 ? 'Town paused: resume the shared clock for NPC orders and riders. ' : 'Kitchen staff and riders need to arrive for service. '}Online orders: breakfast 07:30–10:00, lunch 12:00–15:00 and dinner 19:00–22:00.</small>` : '<small class="delivery-quiet">Live restaurant activity · Your own orders are listed separately below.</small>'}</section>`;
}
