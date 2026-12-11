import { describe, expect, it } from 'vitest';
import { DELIVERY_BATCH_MAX, DELIVERY_CLUB_MINUTES, DELIVERY_MAX_MINUTES, estimateDeliveryMinutes, filterFoodMenu, foodCartTotals, getActiveOrderTracking, RestaurantService, shouldDispatchDelivery } from '../shared/restaurant';
import { DELIVERY_SCOOTER_MULTIPLIER, movementSpeed } from '../shared/movement';
import { building, createState } from '../shared/world';
import { createSnapshot } from '../server/snapshot';
import { followMapPlayer, indoreMapsState, isMapDrag, panMapByDrag, resetIndoreMapsState, zoomMapAt } from '../client/indore-maps-ui';
import type { FoodOrder } from '../shared/types';

function fixture(status: FoodOrder['status'] = 'delivering') {
  const state = createState(); state.minutes = 720;
  const rider = Object.values(state.npcs).find(a => a.job === 'Food delivery rider')!;
  Object.assign(rider, { zone: 'town', x: 100, y: 80 });
  state.players.p = { ...structuredClone(state.npcs.rahul), id: 'p', name: 'Customer', home: 'playerhome', zone: 'town', x: 130, y: 80, inventory: {}, cash: 2000, online: true };
  const order: FoodOrder = { id: 'o1', customerId: 'p', playerId: 'p', item: 'poha', quantity: 1, total: 60, status,
    createdAt: 714, updatedAt: 720, expiresAt: 1080, courierId: rider.id, deliveryDistance: 58, deliveryFee: 28 };
  state.foodOrders = [order];
  return { state, rider, player: state.players.p, order };
}

describe('food delivery ETA + live tracking', () => {
  it('intentional batched ETA lands 30-45 mins, never over 90', () => {
    expect(estimateDeliveryMinutes(10)).toBe(30);
    expect(estimateDeliveryMinutes(58)).toBeGreaterThanOrEqual(30);
    expect(estimateDeliveryMinutes(58)).toBeLessThanOrEqual(45);
    expect(estimateDeliveryMinutes(150)).toBeLessThanOrEqual(45);
    expect(estimateDeliveryMinutes(400)).toBeGreaterThan(45);
    expect(estimateDeliveryMinutes(400)).toBeLessThanOrEqual(DELIVERY_MAX_MINUTES);
    expect(estimateDeliveryMinutes(900)).toBe(DELIVERY_MAX_MINUTES);
    expect(estimateDeliveryMinutes(58, 3)).toBeGreaterThan(estimateDeliveryMinutes(58));
    expect(estimateDeliveryMinutes(58, 99)).toBeLessThanOrEqual(DELIVERY_MAX_MINUTES);
    // normal street speed, no sprint multiplier
    expect(DELIVERY_SCOOTER_MULTIPLIER).toBeGreaterThanOrEqual(1.5);
    expect(DELIVERY_SCOOTER_MULTIPLIER).toBeLessThanOrEqual(2.5);
    // clubbing: dispatch once 3-4 orders club together or the window closes
    expect(DELIVERY_BATCH_MAX).toBe(4);
    expect(shouldDispatchDelivery(2, DELIVERY_CLUB_MINUTES - 1)).toBe(false);
    expect(shouldDispatchDelivery(3, 0)).toBe(true);
    expect(shouldDispatchDelivery(1, DELIVERY_CLUB_MINUTES)).toBe(true);
  });
  it('delivery scooter rides at normal speed and 2 idle riders stage at cafe bay', () => {
    const { state, rider } = fixture();
    const scooter = { id: 's1', kind: 'scooter', zone: 'town', x: 0, y: 0, facing: 'down', fuel: 100, health: 100 } as any;
    rider.activity = 'Delivering a restaurant meal'; rider.zone = 'town';
    const fast = movementSpeed(rider, scooter);
    rider.activity = 'Walking';
    expect(fast / movementSpeed(rider, scooter)).toBeCloseTo(DELIVERY_SCOOTER_MULTIPLIER, 1);
    state.foodOrders = []; state.minutes = 720;
    const goals: string[] = [];
    const service = new RestaurantService(state, { goal: (a, _z, _p, act) => { a.activity = act; goals.push(`${a.id}:${act}`); },
      stop: () => {}, activeShift: () => true, transaction: (a, amt) => { a.cash += amt; }, eat: () => '', say: () => {}, props: z => state.furniture[z] });
    service.tick(0.1);
    const staged = Object.values(state.npcs).filter(a => a.activity === 'Waiting at Aangan delivery bay');
    expect(staged.length).toBeGreaterThanOrEqual(1);
    expect(goals.filter(g => g.includes('delivery bay')).length + staged.length).toBeGreaterThanOrEqual(2);
  });
  it('reports rider coords, steps and stage transitions', () => {
    const { state, player, rider, order } = fixture('queued');
    expect(getActiveOrderTracking(state, player)).toMatchObject({ stage: 'queued', riderId: rider.id, riderX: 100, riderY: 80, stepsRemaining: 58 });
    order.status = 'preparing';
    const prep = getActiveOrderTracking(state, player)!;
    expect(prep.stage).toBe('preparing'); expect(prep.headline).toContain('preparing');
    expect(prep.restaurantX).toBe(building('cafe')!.door.x);
    order.status = 'delivering';
    expect(getActiveOrderTracking(state, player)).toMatchObject({ stage: 'out_for_delivery', stepsRemaining: 30 });
    expect(getActiveOrderTracking(state, player)!.etaMinutes).toBe(12); // real: 30 steps at honest door-to-door pace (5/min) + handoff
    expect(getActiveOrderTracking(state, player)!.etaMinutes).toBeLessThanOrEqual(DELIVERY_MAX_MINUTES);
    rider.x = 124;
    const arriving = getActiveOrderTracking(state, player)!;
    expect(arriving.stage).toBe('arriving'); expect(arriving.headline).toContain('arriving');
    order.status = 'delivered';
    expect(getActiveOrderTracking(state, player)).toMatchObject({ stage: 'delivered', stepsRemaining: 0, etaMinutes: 0 });
  });
  it('snapshot preserves rider telemetry for the ordering player only', () => {
    const { state, rider } = fixture();
    state.players.q = { ...structuredClone(state.players.p), id: 'q', name: 'Other' };
    const mine = createSnapshot(state, 'p', undefined).state;
    expect(mine.foodOrderTracking).toMatchObject({ orderId: 'o1', riderId: rider.id, riderX: 100, stepsRemaining: 30 });
    expect(JSON.stringify(mine.foodOrderTracking).length).toBeLessThan(600);
    const other = createSnapshot(state, 'q', undefined).state;
    expect(other.foodOrderTracking).toBeUndefined();
    expect(other.foodOrders).toEqual([]);
  });
  it('rider clubs 4 queued orders into one batch and departs after the clubbing window', () => {
    const { state } = fixture('queued');
    state.minutes = 720;
    const cafe = building('cafe')!;
    const customers = Object.values(state.npcs).filter(a => a.job !== 'Food delivery rider').slice(0, 4);
    state.foodOrders = customers.map((c, i) => {
      Object.assign(c, { zone: c.home, needs: { ...c.needs, hunger: 60, health: 100, energy: 80 } });
      return { id: `club-${i}`, customerId: c.id, playerId: c.id, item: 'poha', quantity: 1, total: 60,
        status: 'queued' as const, createdAt: 720, updatedAt: 720, expiresAt: 1200,
        deliveryDistance: 40 + i * 10, deliveryFee: 28,
        address: { kind: 'home' as const, zone: c.home, point: building(c.home)!.interior.spawn, availableUntil: 1200 } };
    });
    const service = new RestaurantService(state, { goal: (a, z, pt, act) => { a.activity = act; a.targetZone = z; a.target = pt; },
      stop: () => {}, activeShift: () => true, transaction: (a, amt) => { a.cash += amt; }, eat: () => '', say: () => {}, props: z => state.furniture[z] });
    service.tick(0.1);
    const couriers = new Set(state.foodOrders.map(o => o.courierId));
    expect(couriers.size).toBe(1); // all 4 clubbed onto one rider
    expect(state.foodOrders.every(o => o.status === 'preparing')).toBe(true);
    const rider = state.npcs[[...couriers][0]!];
    Object.assign(rider, { zone: 'cafe', x: 6, y: 7.8 }); // cafe pickup counter
    const chef = Object.values(state.npcs).find(a => /chef|barista/i.test(a.job))!;
    Object.assign(chef, { zone: 'cafe', x: 6, y: 6 });
    state.foodOrders[3].status = 'cancelled'; // 3-order batch: window still applies
    state.foodOrders = state.foodOrders.slice(0, 3);
    // inside the clubbing window the batch must not depart yet
    state.minutes = 720 + DELIVERY_CLUB_MINUTES - 1;
    service.tick(0.1);
    expect(state.foodOrders.every(o => o.status === 'preparing')).toBe(true);
    // window closed + prep done -> one route, sequential ETAs within 60
    state.minutes = 720 + DELIVERY_CLUB_MINUTES;
    service.tick(0.1); service.tick(0.1); // begin trip, then depart
    expect(state.foodOrders.every(o => o.status === 'delivering')).toBe(true);
    for (const o of state.foodOrders) {
      expect(o.eta!).toBeGreaterThan(state.minutes);
      expect(o.eta! - o.createdAt).toBeLessThanOrEqual(DELIVERY_MAX_MINUTES);
    }
  });
  it('menu search/category filtering and cart add/decrement totals', () => {
    expect(filterFoodMenu('poha').map(i => i.id)).toEqual(['poha']);
    expect(filterFoodMenu('', 'South Indian').map(i => i.id)).toEqual(['dosa', 'idli']);
    expect(filterFoodMenu('', 'Pure Veg').some(i => i.id === 'biryani')).toBe(false);
    expect(filterFoodMenu('chai', 'Drinks').map(i => i.id)).toEqual(['chai']);
    const cart = new Map([['poha', 2], ['chai', 1]]);
    const price = (id: string) => id === 'poha' ? 25 : 15;
    expect(foodCartTotals(cart, price, 28, 10)).toEqual({ portions: 3, foodTotal: 65, deliveryFee: 28, tip: 10, total: 103 });
    cart.set('poha', 1); cart.delete('chai');
    expect(foodCartTotals(cart, price, 28, 0).total).toBe(53);
    expect(foodCartTotals(new Map(), price, 28, 10).total).toBe(0);
  });
});

describe('phone Indore Maps drag pan', () => {
  it('drag threshold separates tap from drag', () => {
    expect(isMapDrag(3, 3)).toBe(false);
    expect(isMapDrag(10, 0)).toBe(true);
  });
  it('drag pans content with the finger and turns followPlayer off', () => {
    resetIndoreMapsState();
    Object.assign(indoreMapsState, { zoom: 2, panX: 120, panY: 90, followPlayer: true });
    panMapByDrag(indoreMapsState, { x: 120, y: 90 }, 60, 30, { width: 300, height: 400 });
    expect(indoreMapsState.panX).toBeLessThan(120);
    expect(indoreMapsState.panY).toBeLessThan(90);
    expect(indoreMapsState.followPlayer).toBe(false);
    // followPlayer no longer recentres after a manual drag
    followMapPlayer(indoreMapsState, { x: 20, y: 20 });
    expect(indoreMapsState.panX).not.toBe(20);
    indoreMapsState.followPlayer = true;
    followMapPlayer(indoreMapsState, { x: 120, y: 90 });
    expect(indoreMapsState).toMatchObject({ panX: 120, panY: 90 });
  });
  it('wheel zoom anchors at cursor and clamps', () => {
    resetIndoreMapsState();
    Object.assign(indoreMapsState, { zoom: 1, panX: 120, panY: 90 });
    zoomMapAt(indoreMapsState, 2, { x: .5, y: .5 });
    expect(indoreMapsState.zoom).toBe(2);
    expect(indoreMapsState.panX).toBe(120);
    zoomMapAt(indoreMapsState, 100);
    expect(indoreMapsState.zoom).toBe(3.5);
    zoomMapAt(indoreMapsState, 0.001);
    expect(indoreMapsState.zoom).toBe(1);
    resetIndoreMapsState();
  });
});

describe('tipAmount persist + duplicate tip guard (95/5)', () => {
  it('instant tip persists tipAmount, splits 95/5, second tip refused', () => {
    const { state, rider, player, order } = fixture();
    const svc = new RestaurantService(state, {
      actor: (id: string) => state.players[id] || state.npcs[id],
      transaction: (a: any, amt: number, reason: string) => { a.cash += amt; state.ledger.push({ at: state.minutes, actor: a.id, amount: amt, reason }); },
      say: () => {},
    } as any);
    const riderBefore = rider.cash, cashBefore = player.cash;
    expect(svc.tipRider(player, 20)).toContain('tip bhej diya');
    expect(order.tipAmount).toBe(20);
    expect(rider.cash - riderBefore).toBeCloseTo(19); // 95%
    expect(state.ledger.some(l => l.actor === 'cafe' && l.amount === 1)).toBe(true); // 5% treasury
    expect(getActiveOrderTracking(state, player)?.tipAmount).toBe(20);
    // duplicate tip: refused, no second charge
    expect(svc.tipRider(player, 15)).toContain('already');
    expect(player.cash).toBe(cashBefore - 20);
    expect(order.tipAmount).toBe(20);
  });
  it('checkout tipAmount hides duplicate tip in tracking', () => {
    const { state, player, order } = fixture();
    order.tip = 10; order.tipAmount = 10;
    expect(getActiveOrderTracking(state, player)?.tipAmount).toBe(10);
  });
});
