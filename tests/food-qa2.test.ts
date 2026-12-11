import { describe, expect, it } from 'vitest';
import { DELIVERY_MAX_MINUTES, RestaurantService, restaurantSeatPoint } from '../shared/restaurant';
import { Simulation } from '../shared/sim';
import { building, createState } from '../shared/world';

function fixture(activeShift: (a: any) => boolean = () => true) {
  const state = createState(); state.minutes = 720;
  state.players.p = { ...structuredClone(state.npcs.rahul), id: 'p', name: 'Customer', home: 'playerhome',
    zone: 'playerhome', ...building('playerhome')!.interior.spawn, inventory: {}, cash: 2000, bank: 5000, online: true };
  const service = new RestaurantService(state, {
    goal: (a: any, _z: string, _pt: any, act: string) => { a.activity = act; }, stop: () => {},
    activeShift, transaction: (a: any, amt: number, reason: string) => { a.cash += amt; state.ledger.push({ at: state.minutes, actor: a.id, amount: amt, reason }); },
    eat: () => '', say: () => {}, props: (z: string) => state.furniture[z],
  } as any);
  return { state, service, player: state.players.p };
}

describe('QA round 2 food bugs', () => {
  it('bank/UPI fallback: cash 0 + bank 5000 can order, refund returns to bank', () => {
    const { state, service, player } = fixture();
    player.cash = 0; player.bank = 5000;
    const response = service.order(player, 'poha', 1);
    expect(response).toContain('Order placed');
    expect(response).toContain('bank/UPI');
    const order = state.foodOrders![0];
    expect(player.cash).toBe(0);
    expect(player.bank).toBe(5000 - order.total);
    expect(order.paidCash).toBe(0);
    expect(order.paidBank).toBe(order.total);
    state.minutes = order.expiresAt + 1;
    service.tick(0.25);
    expect(order.status).toBe('cancelled');
    expect(player.bank).toBe(5000);
    expect(player.cash).toBe(0);
  });

  it('ping does not fake-reduce ETA', () => {
    const { state, service, player } = fixture();
    expect(service.order(player, 'poha', 1)).toContain('Order placed');
    const order = state.foodOrders![0];
    order.courierId = 'food_courier';
    const etaBefore = order.eta;
    const response = service.pingRider(player);
    expect(order.eta).toBe(etaBefore);
    expect(order.pingedAt).toBe(state.minutes);
    expect(response).toContain('ETA');
    expect(response).not.toContain('hustle');
  });

  it('infeasible player order is rejected honestly with no charge', () => {
    const { state, service, player } = fixture();
    for (const a of Object.values(state.npcs)) if (a.job === 'Food delivery rider') a.jailUntil = 1e9;
    const cash = player.cash, bank = player.bank, stock = state.stock.cafe.poha;
    const response = service.order(player, 'poha', 1);
    expect(response).toContain('90 minute');
    expect(response).toContain('koi charge nahi');
    expect(state.foodOrders).toHaveLength(0);
    expect(player.cash).toBe(cash);
    expect(player.bank).toBe(bank);
    expect(state.stock.cafe.poha).toBe(stock);
  });

  it('off-shift staged rider is released from the bay to head home', () => {
    const riderId = 'food_courier';
    const { state, service } = fixture(a => a.id !== riderId);
    const rider = state.npcs[riderId];
    Object.assign(rider, { zone: 'cafe', x: 6, y: 8, activity: 'Waiting at Aangan delivery bay' });
    service.tick(0.1);
    expect(rider.activity).toBe('Heading home');
    expect(service.manages(riderId)).toBe(false);
  });

  it('off-shift waiter hands a serving plate back instead of serving for hours', () => {
    const waiterId = 'restaurant_server_day';
    const { state, service } = fixture(a => a.id !== waiterId);
    state.minutes = 1000;
    const props = state.furniture.cafe;
    const chair = props.find(p => p.kind === 'chair')!;
    const seatPoint = restaurantSeatPoint(chair);
    const table = [...props.filter(p => p.kind === 'table')]
      .sort((a, b) => Math.hypot(restaurantSeatPoint(a).x - seatPoint.x, restaurantSeatPoint(a).y - seatPoint.y)
        - Math.hypot(restaurantSeatPoint(b).x - seatPoint.x, restaurantSeatPoint(b).y - seatPoint.y))[0];
    const diner = state.npcs.rahul;
    Object.assign(diner, { zone: 'cafe', x: seatPoint.x, y: seatPoint.y });
    const waiter = state.npcs[waiterId];
    Object.assign(waiter, { zone: 'cafe', x: 2, y: 2, activity: 'Serving Poha at the table' });
    state.dineInOrders = [{ id: 'serve-1', customerId: diner.id, seatId: chair.id, tableId: table.id, item: 'poha',
      price: 25, mealSlot: 2, status: 'serving', waiterId, createdAt: 990, updatedAt: 990 } as any];
    service.tick(0.1);
    const order = state.dineInOrders[0];
    expect(order.status).toBe('ready');
    expect(order.waiterId).toBeUndefined();
    expect(waiter.activity).toBe('Heading home');
  });

  it('fresh save at noon: 1 Poha to playerhome delivers within 90 game-minutes', () => {
    const sim = new Simulation();
    sim.addPlayer('p', 'QA', 'male');
    sim.state.eventsEnabled = false;
    sim.state.minutes = 720;
    const response = sim.command('p', { type: 'foodOrder', item: 'poha', quantity: 1 });
    expect(response).toContain('Order placed');
    const order = sim.state.foodOrders!.find(o => o.customerId === 'p')!;
    expect(order.eta!).toBeGreaterThan(order.createdAt);
    expect(order.eta! - order.createdAt).toBeLessThanOrEqual(DELIVERY_MAX_MINUTES);
    for (let i = 0; i < 95 && !['delivered', 'cancelled'].includes(order.status); i++) sim.tick(1);
    expect(order.status).toBe('delivered');
    expect(sim.state.minutes - order.createdAt).toBeLessThanOrEqual(DELIVERY_MAX_MINUTES);
    expect(sim.state.players.p.inventory.poha).toBeGreaterThanOrEqual(2);
  }, 180000);
});
