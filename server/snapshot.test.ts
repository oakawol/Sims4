import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { Simulation } from '../shared/sim';
import * as delivery from '../shared/delivery-status';
import type { FoodOrder, WorldSnapshot, WorldState } from '../shared/types';
import { canSendSnapshot, createSnapshot, sendSnapshot } from './snapshot';

const ai: WorldSnapshot['ai'] = { enabled: true, queued: 1, models: ['gemma-4-31b-it', 'gemini-3.5-flash-lite'], status: 'connected' };

function fixture() {
  const sim = new Simulation();
  for (let i = 1; i <= 4; i++) sim.addPlayer(`p${i}`, `Player ${i}`, i % 2 ? 'male' : 'female');
  const state = sim.state;
  state.roomId = 'SNAP22'; state.minutes = 2240;
  const resident = Object.values(state.npcs)[0];
  resident.relationships.p1 = { trust: 55, affection: 10, attraction: 5, status: 'friend', memories: ['A memory shared with player one.'] };
  resident.relationships.p2 = { trust: 70, affection: 20, attraction: 5, status: 'friend', memories: ['A private memory for player two.'] };
  state.players.p1.relationships[resident.id] = structuredClone(resident.relationships.p1);
  state.players.p2.relationships[resident.id] = structuredClone(resident.relationships.p2);
  state.messages = Array.from({ length: 210 }, (_, i) => ({ id: `public-${i}`, from: resident.id, to: '*', text: `Town message ${i}`, at: i, channel: 'system' }));
  state.messages.push(
    { id: 'mine-out', from: 'p1', to: resident.id, text: 'My greeting', at: 2220, channel: 'nearby', requestId: 'chat-1' },
    { id: 'mine-in', from: resident.id, to: 'p1', text: 'My reply', at: 2221, channel: 'nearby', source: 'ai', requestId: 'chat-1' },
    { id: 'private-chat', from: resident.id, to: 'p2', text: 'Private conversation', at: 2222, channel: 'phone' },
  );
  state.workEmails = ['p1', 'p2'].map(playerId => ({ id: `mail-${playerId}`, playerId, subject: 'Your shift', body: 'Private manager email', at: 2200, kind: 'assignment', source: 'authored' }));
  const order = (id: string, customerId: string, status: FoodOrder['status']): FoodOrder => ({
    id, customerId, playerId: customerId, item: 'poha', quantity: 1, total: 35, status, createdAt: 2100, updatedAt: 2200,
    expiresAt: 2500, destination: { x: 15, y: 20 }, destinationZone: 'playerhome',
  });
  state.foodOrders = [order('mine', 'p1', 'preparing'), order('private-order', 'p2', 'delivered'), order('npc-order', resident.id, 'delivering')];
  state.incidents = [
    { id: 'unknown-suspect', kind: 'crime', x: 2, y: 3, zone: 'town', status: 'investigating', suspectId: 'p2', identified: false, progress: 0, at: 2100 },
    { id: 'known-suspect', kind: 'crime', x: 4, y: 5, zone: 'town', status: 'pursuit', suspectId: 'p3', identified: true, progress: 1, at: 2101 },
  ];
  Object.assign(state, { interiorLayoutVersion: 9, legacyExtension: { retained: true } });
  return { state, resident };
}

/** Freeze the previous wire behavior as a compatibility oracle. */
function previousSnapshot(source: WorldState, playerId: string) {
  const state = JSON.parse(JSON.stringify(source)) as WorldState;
  state.messages = state.messages.filter(message => message.from === playerId || message.to === playerId || message.to === '*').slice(-180);
  state.workEmails = state.workEmails?.filter(email => email.playerId === playerId);
  state.restaurantDeliverySummary = delivery.npcDeliverySummary(state);
  state.foodOrders = state.foodOrders?.filter(order => order.customerId === playerId);
  for (const npc of Object.values(state.npcs)) npc.relationships = npc.relationships[playerId] ? { [playerId]: npc.relationships[playerId] } : {};
  for (const player of Object.values(state.players)) if (player.id !== playerId) player.relationships = {};
  for (const incident of state.incidents) if (!incident.identified) delete incident.suspectId;
  return { type: 'snapshot', state, playerId, ai };
}

function freeze(value: unknown) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const child of Object.values(value)) freeze(child);
}

afterEach(() => vi.restoreAllMocks());

describe('player snapshot projection', () => {
  it('preserves the complete wire JSON for each of four players, including legacy extension fields', () => {
    const { state } = fixture();
    for (const playerId of Object.keys(state.players)) {
      expect(JSON.stringify(createSnapshot(state, playerId, ai))).toBe(JSON.stringify(previousSnapshot(state, playerId)));
    }
  });

  it('retains only the viewer’s private conversations, relationships, emails and deliveries', () => {
    const { state, resident } = fixture();
    const packet = createSnapshot(state, 'p1', ai), view = packet.state;
    expect(view.messages).toHaveLength(180);
    expect(view.messages.some(message => message.id === 'public-0')).toBe(false);
    expect(view.messages.slice(-2).map(message => message.id)).toEqual(['mine-out', 'mine-in']);
    expect(view.messages.at(-1)).toMatchObject({ requestId: 'chat-1', source: 'ai' });
    expect(view.messages.some(message => message.id === 'private-chat')).toBe(false);
    expect(view.workEmails?.map(email => email.id)).toEqual(['mail-p1']);
    expect(view.foodOrders?.map(order => order.id)).toEqual(['mine']);
    expect(view.npcs[resident.id].relationships).toEqual({ p1: state.npcs[resident.id].relationships.p1 });
    expect(view.players.p1.relationships).toEqual(state.players.p1.relationships);
    expect(view.players.p2.relationships).toEqual({});
    expect(view.incidents[0]).not.toHaveProperty('suspectId');
    expect(view.incidents[1].suspectId).toBe('p3');
    expect(view.restaurantDeliverySummary).toEqual({ day: 1, queued: 0, preparing: 0, delivering: 1, deliveredToday: 0, orderedToday: 1 });
  });

  it('projects frozen live state for multiple viewers without deleting private server data', () => {
    const { state, resident } = fixture(), before = JSON.stringify(state);
    freeze(state);
    for (const playerId of Object.keys(state.players)) createSnapshot(state, playerId, ai);
    expect(JSON.stringify(state)).toBe(before);
    expect(state.npcs[resident.id].relationships.p2.memories).toEqual(['A private memory for player two.']);
    expect(state.incidents[0].suspectId).toBe('p2');
  });

  it('keeps old saves with missing optional inbox/order fields wire-compatible', () => {
    const { state } = fixture();
    delete state.workEmails; delete state.foodOrders; delete state.restaurantDeliverySummary;
    expect(JSON.stringify(createSnapshot(state, 'p1', ai))).toBe(JSON.stringify(previousSnapshot(state, 'p1')));
  });

  it('reuses the room’s precomputed delivery summary when sending multiple player views', () => {
    const { state } = fixture(), summary = delivery.npcDeliverySummary(state);
    const derive = vi.spyOn(delivery, 'npcDeliverySummary');
    for (const playerId of ['p1', 'p2']) {
      const socket = { readyState: WebSocket.OPEN, bufferedAmount: 0, send: vi.fn() };
      expect(sendSnapshot(socket, state, playerId, ai, summary)).toBe(true);
      const packet = JSON.parse(socket.send.mock.calls[0][0]);
      expect(packet).toMatchObject({ type: 'snapshot', playerId, ai });
      expect(packet.state.restaurantDeliverySummary).toEqual(summary);
      expect(packet.state.foodOrders.every((order: FoodOrder) => order.customerId === playerId)).toBe(true);
    }
    expect(derive).not.toHaveBeenCalled();
  });

  it.each([
    ['connecting', WebSocket.CONNECTING, 0],
    ['closing', WebSocket.CLOSING, 0],
    ['closed', WebSocket.CLOSED, 0],
    ['backpressured', WebSocket.OPEN, 1024 * 1024],
  ] as const)('skips %s sockets before reading or encoding the world', (_, readyState, bufferedAmount) => {
    const state = new Proxy({} as WorldState, { get() { throw new Error('Snapshot construction must not run'); } });
    const socket = { readyState, bufferedAmount, send: vi.fn() };
    expect(canSendSnapshot(socket)).toBe(false);
    expect(sendSnapshot(socket, state, 'p1', ai)).toBe(false);
    expect(socket.send).not.toHaveBeenCalled();
  });
});
