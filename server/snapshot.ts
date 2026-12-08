import { WebSocket } from 'ws';
import { npcDeliverySummary } from '../shared/delivery-status.js';
import type { RestaurantDeliverySummary, WorldSnapshot, WorldState } from '../shared/types.js';

type SnapshotSocket = Pick<WebSocket, 'readyState' | 'bufferedAmount' | 'send'>;
type AIStatus = WorldSnapshot['ai'];

export function canSendSnapshot(socket: Pick<SnapshotSocket, 'readyState' | 'bufferedAmount'>): boolean {
  return socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 1024 * 1024;
}

/**
 * A read-only view for immediate serialization. Unchanged branches share live data;
 * copy every branch that needs redaction instead of cloning private server memories.
 */
export function createSnapshot(state: WorldState, playerId: string, ai: AIStatus, summary = npcDeliverySummary(state)) {
  const view = { ...state };
  view.messages = state.messages.filter(message => message.from === playerId || message.to === playerId || message.to === '*').slice(-180);
  view.workEmails = state.workEmails?.filter(email => email.playerId === playerId);
  view.restaurantDeliverySummary = summary;
  view.foodOrders = state.foodOrders?.filter(order => order.customerId === playerId);
  view.taxiRides = state.taxiRides?.map(ride => ride.passengerId === playerId ? ride : { ...ride, paidCash: 0, paidBank: 0 });
  view.npcs = Object.fromEntries(Object.entries(state.npcs).map(([id, npc]) => [id, {
    ...npc, x: Math.round(npc.x*100)/100, y: Math.round(npc.y*100)/100, relationships: npc.relationships[playerId] ? { [playerId]: npc.relationships[playerId] } : {},
  }]));
  view.players = Object.fromEntries(Object.entries(state.players).map(([id, player]) => [
    id, id === playerId ? player : { ...player, relationships: {} },
  ]));
  view.incidents = state.incidents.map(incident => {
    if (incident.identified) return incident;
    const { suspectId, ...anonymous } = incident;
    return anonymous;
  });
  return { type: 'snapshot' as const, state: view, playerId, ai };
}

/** Do not construct or encode a world that this socket cannot accept. */
export function sendSnapshot(socket: SnapshotSocket, state: WorldState, playerId: string, ai: AIStatus, summary?: RestaurantDeliverySummary): boolean {
  if (!canSendSnapshot(socket)) return false;
  socket.send(JSON.stringify(createSnapshot(state, playerId, ai, summary)));
  return true;
}
