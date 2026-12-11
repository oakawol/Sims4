import { describe, expect, it } from 'vitest';
import { dynamicIslandActivity, homeWidgetsHtml, iosStatusBarHtml, statusBarShape, statusBarText } from '../client/iphone-shell';
import { foodAppHtml, foodMarkupWithoutTracking, foodTrackingMarkup } from '../client/food-ui';
import { DELIVERY_MAX_MINUTES, estimateDeliveryMinutes, getActiveOrderTracking } from '../shared/restaurant';
import { createState } from '../shared/world';
import type { FoodOrder } from '../shared/types';

function fixture(status: FoodOrder['status'], createdAt = 680, minutes = 711) {
  const state = createState(); state.minutes = minutes;
  state.players.p = { ...structuredClone(state.npcs.rahul), id: 'p', name: 'Aviral', zone: 'town', x: 228, y: 126, inventory: {}, cash: 2000, online: true } as any;
  const order: FoodOrder = { id: 'o1', customerId: 'p', playerId: 'p', item: 'poha', quantity: 1, total: 77, status,
    createdAt, updatedAt: minutes, expiresAt: createdAt + DELIVERY_MAX_MINUTES, deliveryDistance: 133, deliveryFee: 52, eta: createdAt + 31 };
  state.foodOrders = [order];
  return { state, player: state.players.p, order };
}

describe('Dynamic Island + real food ETA (screenshot regression)', () => {
  it('queued 133-step order past its quote never shows fake ~1 min', () => {
    const { state, player } = fixture('queued'); // 31 min old, quote already passed
    const track = getActiveOrderTracking(state, player)!;
    expect(track.stage).toBe('queued');
    expect(track.etaMinutes).toBeGreaterThan(15); // travel alone is ~23 real min
    state.foodOrderTracking = track;
    const island = dynamicIslandActivity(state, player);
    expect(island.label).toContain('order placed');
    expect(island.label).not.toContain('~1 min');
  });
  it('quote for 133 steps is honest and within the 90 cap', () => {
    expect(estimateDeliveryMinutes(133)).toBeGreaterThanOrEqual(40);
    expect(estimateDeliveryMinutes(133)).toBeLessThanOrEqual(50);
    expect(estimateDeliveryMinutes(31)).toBeGreaterThanOrEqual(30);
    expect(estimateDeliveryMinutes(900)).toBe(DELIVERY_MAX_MINUTES);
    expect(DELIVERY_MAX_MINUTES).toBe(90);
  });
  it('island and wallet clear stale food after delivery', () => {
    const { state, player, order } = fixture('delivered');
    order.eta = state.minutes;
    state.foodOrderTracking = getActiveOrderTracking(state, player);
    expect(state.foodOrderTracking?.stage).toBe('delivered');
    expect(dynamicIslandActivity(state, player).kind).not.toBe('food');
    expect(homeWidgetsHtml(state, player)).not.toContain('Food aa raha');
    expect(homeWidgetsHtml(state, player)).not.toContain('Food order placed');
  });
  it('ETA/clock tick keeps same status-bar shape (no black-bar rebuild)', () => {
    const { state, player } = fixture('delivering', 700, 788); // 13:08 screenshot
    state.foodOrderTracking = { orderId: 'o1', stage: 'delivering', etaMinutes: 13 } as any;
    const before = iosStatusBarHtml(state, player);
    expect(before).toContain('Food aa raha hai · ~13 min');
    // Next ETA minute + clock minute: label AND aria-label both change.
    state.minutes = 789;
    state.foodOrderTracking = { orderId: 'o1', stage: 'delivering', etaMinutes: 12 } as any;
    const after = iosStatusBarHtml(state, player);
    expect(after).not.toBe(before);
    expect(statusBarShape(after)).toBe(statusBarShape(before)); // patch in place, no repaint
    expect(statusBarText(after)).toEqual({ clock: '13:09', label: 'Food aa raha hai · ~12 min' });
    // Stage change is also text-only; kind change (delivered -> idle) is not.
    state.foodOrderTracking = { orderId: 'o1', stage: 'preparing', etaMinutes: 12 } as any;
    expect(statusBarShape(iosStatusBarHtml(state, player))).toBe(statusBarShape(before));
    state.foodOrders = []; state.foodOrderTracking = undefined;
    expect(statusBarShape(iosStatusBarHtml(state, player))).not.toBe(statusBarShape(before));
  });
  it('ETA minute tick changes only the tracking card, not the whole Food app', () => {
    const { state, player } = fixture('delivering', 700, 788);
    const ctx = { quote: { distance: 133, fee: 52 }, problem: '', cart: new Map(), submitting: false, icon: () => '' };
    state.foodOrderTracking = { orderId: 'o1', stage: 'delivering', headline: 'Order on the way', riderName: 'Rider', riderX: 180, riderY: 126, restaurantX: 160, restaurantY: 120, playerX: 228, playerY: 126, stepsRemaining: 60, etaMinutes: 13 } as any;
    const before = foodAppHtml(state, player, ctx);
    expect(before).toContain('food-pulse'); // expandable section present
    state.foodOrderTracking = { ...(state.foodOrderTracking as any), riderX: 186, stepsRemaining: 52, etaMinutes: 12 };
    const after = foodAppHtml(state, player, ctx);
    expect(after).not.toBe(before);
    expect(foodTrackingMarkup(after)).toContain('~12 min');
    // Everything outside the tracking card is identical, so ui.ts patches
    // just that card and expanded sections/scroll/focus survive the tick.
    expect(foodMarkupWithoutTracking(after)).toBe(foodMarkupWithoutTracking(before));
  });
  it('delivering ETA follows remaining steps at real pace', () => {
    const { state, player, order } = fixture('delivering', 700, 711);
    const rider = Object.values(state.npcs).find(a => a.job === 'Food delivery rider')!;
    Object.assign(rider, { zone: 'town', x: 148, y: 126 }); order.courierId = rider.id;
    const track = getActiveOrderTracking(state, player)!;
    expect(track.stepsRemaining).toBe(80);
    expect(track.etaMinutes).toBeGreaterThanOrEqual(14); // 80/8 + handoff
  });
});
