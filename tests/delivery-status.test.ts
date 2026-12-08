import { describe, expect, it } from 'vitest';
import type { FoodOrder } from '../shared/types';
import { npcDeliverySummary } from '../shared/delivery-status';
import { createState } from '../shared/world';

function order(customerId: string, status: FoodOrder['status'], createdAt = 1600, updatedAt = 1700): FoodOrder {
  return { id: `test-${customerId}-${status}`, customerId, playerId: customerId, item: 'poha', quantity: 1, total: 35,
    status, createdAt, updatedAt, expiresAt: 2100, destination: { x: 12, y: 34 }, destinationZone: 'private-home' };
}

describe('public NPC delivery activity', () => {
  it('counts real NPC orders and excludes player and unknown-customer orders', () => {
    const state = createState(); state.minutes = 1800;
    state.foodOrders = [order('rahul', 'queued'), order('ananya', 'preparing'), order('vikram', 'delivering'),
      order('isha', 'delivered'), order('amit', 'cancelled'), order('player-one', 'delivering'), order('player-two', 'delivered')];
    const summary = npcDeliverySummary(state);
    expect(summary).toEqual({ day: 1, queued: 1, preparing: 1, delivering: 1, deliveredToday: 1, orderedToday: 5 });
    expect(Object.keys(summary)).toEqual(['day', 'queued', 'preparing', 'delivering', 'deliveredToday', 'orderedToday']);
    expect(JSON.stringify(summary)).not.toMatch(/customer|destination|private-home|price|total|poha/);
  });

  it('retains active overnight work but resets daily placement and completion counts', () => {
    const state = createState(); state.minutes = 1800;
    state.foodOrders = [order('rahul', 'queued', 1400, 1400), order('ananya', 'delivered', 1400, 1700),
      order('vikram', 'delivered', 1200, 1300), order('isha', 'cancelled', 1500, 1600)];
    expect(npcDeliverySummary(state)).toEqual({ day: 1, queued: 1, preparing: 0, delivering: 0, deliveredToday: 1, orderedToday: 1 });
    state.minutes = 2880;
    expect(npcDeliverySummary(state)).toEqual({ day: 2, queued: 1, preparing: 0, delivering: 0, deliveredToday: 0, orderedToday: 0 });
  });

  it('follows real status transitions without mutating orders or inventing activity', () => {
    const state = createState(); state.minutes = 1800;
    expect(npcDeliverySummary(state).orderedToday).toBe(0);
    state.foodOrders = [order('rahul', 'preparing')];
    const original = structuredClone(state.foodOrders);
    expect(npcDeliverySummary(state).preparing).toBe(1);
    expect(state.foodOrders).toEqual(original);
    state.foodOrders[0].status = 'delivering';
    expect(npcDeliverySummary(state)).toMatchObject({ preparing: 0, delivering: 1, deliveredToday: 0 });
    state.foodOrders[0].status = 'delivered'; state.foodOrders[0].updatedAt = state.minutes;
    expect(npcDeliverySummary(state)).toMatchObject({ delivering: 0, deliveredToday: 1 });
  });
});
