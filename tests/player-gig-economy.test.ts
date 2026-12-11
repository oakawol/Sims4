import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import { building, createState, freshNeeds } from '../shared/world';
import { GigEconomyService, gigEligibility } from '../shared/gig-economy';
import { gigPanelHtml } from '../client/gig-ui';
import { taxiStats } from '../shared/taxi-stats';

function fixture(kind = 'scooter') {
  const state = createState(); state.minutes = 720; state.eventsEnabled = false;
  const base = Object.values(state.npcs)[0];
  const player: Actor = { ...structuredClone(base), id: 'gig-player', name: 'Gig Player', job: 'Unemployed', workplace: '',
    zone: 'town', x: 60, y: 60, needs: freshNeeds(), cash: 1000, bank: 1000, online: true };
  const passenger: Actor = { ...structuredClone(base), id: 'gig-passenger', name: 'Meera Passenger', job: 'Unemployed', workplace: '',
    zone: 'town', x: 62, y: 60, home: 'playerhome', needs: freshNeeds(), cash: 5000, bank: 5000 };
  state.players = { [player.id]: player }; state.npcs = { [passenger.id]: passenger };
  state.vehicles = [{ id: 'gig-vehicle', kind, name: 'My Scooter', color: 1, facing: 'south', zone: 'town',
    x: 60, y: 60, fuel: 80, health: 100, ownerId: player.id }];
  state.taxiRides = []; state.taxiStats = []; state.foodOrders = [];
  const service = new GigEconomyService(state, {
    transaction: (a, amount, reason) => { a.cash += amount; state.ledger.push({ at: state.minutes, actor: a.id, amount, reason }); },
    say: () => {}, stop: () => {},
  });
  return { state, player, passenger, service };
}

describe('player gig economy', () => {
  it('eligibility: scooter = bike taxi + food, car = mini/premier, none = Patel prompt', () => {
    const { state, player } = fixture('scooter');
    expect(gigEligibility(state, player)).toMatchObject({ taxi: true, food: true, tiers: ['bike'] });
    state.vehicles[0].kind = 'sedan';
    expect(gigEligibility(state, player).tiers).toEqual(['mini', 'premier']);
    state.vehicles = [];
    expect(gigEligibility(state, player).reason).toContain('Patel Motors');
    expect(gigPanelHtml(state, player, 'taxi')).toContain('gig-buy-vehicle');
    expect(serviceOnlineBlocked(state, player)).toContain('Patel Motors');
  });

  it('taxi: accept, OTP boarding, drop pays fare+tip and ranks on leaderboard', () => {
    const { state, player, passenger, service } = fixture();
    expect(service.command(player, { type: 'gigOnline', mode: 'taxi' })).toContain('Earn Mode ON');
    const offer = state.gigOffers!.find(o => o.status === 'pending')!;
    expect(offer).toBeTruthy(); expect(offer.otp).toMatch(/^\d{4}$/);
    expect(gigPanelHtml(state, player, 'taxi')).toContain('Accept');
    expect(service.command(player, { type: 'gigAccept', offerId: offer.id })).toContain('Ride accept');
    const ride = state.taxiRides![0];
    service.tick(); expect(ride.stage).toBe('waiting_pickup');
    expect(service.command(player, { type: 'gigVerifyOtp', otp: '0000' === ride.otp ? '1111' : '0000' })).toContain('Wrong OTP');
    expect(passenger.ridingVehicleId).toBeUndefined();
    expect(service.command(player, { type: 'gigVerifyOtp', otp: ride.otp })).toContain('OTP sahi');
    expect(passenger.ridingVehicleId).toBe('gig-vehicle');
    const before = player.cash;
    Object.assign(state.vehicles[0], { x: ride.dropoff.x, y: ride.dropoff.y });
    Object.assign(player, { x: ride.dropoff.x, y: ride.dropoff.y });
    service.tick();
    expect(ride.stage).toBe('completed');
    expect(player.cash - before).toBeGreaterThanOrEqual(ride.fare + 10);
    expect(player.cash - before).toBeLessThanOrEqual(ride.fare + 40);
    expect(player.gigEarningsToday).toBe(player.cash - before);
    expect(taxiStats(state).drivers[0]).toMatchObject({ id: player.id, rides: 1 });
  });

  it('food: batched orders, Aangan pickup, delivery pays fee + 95% tip', () => {
    const { state, player, passenger, service } = fixture();
    const cafe = building('cafe')!.door;
    for (let i = 0; i < 2; i++) state.foodOrders!.push({
      id: `gig-order-${i}`, customerId: passenger.id, playerId: passenger.id, item: 'poha', quantity: 1,
      total: 200, deliveryFee: 40, tip: 20, tipAmount: 20, status: 'preparing',
      createdAt: state.minutes, updatedAt: state.minutes, expiresAt: state.minutes + 90, courierId: 'npc-rider',
    });
    expect(service.command(player, { type: 'gigOnline', mode: 'food' })).toContain('Earn Mode ON');
    for (let i = 0; i < 2; i++) {
      const offer = state.gigOffers!.find(o => o.status === 'pending')!;
      expect(service.command(player, { type: 'gigAccept', offerId: offer.id })).toContain('batched');
      service.tick();
    }
    expect(state.foodOrders!.every(o => o.courierId === player.id)).toBe(true);
    Object.assign(player, { x: cafe.x, y: cafe.y }); service.tick();
    expect(state.foodOrders!.every(o => o.status === 'delivering')).toBe(true);
    const before = player.cash;
    Object.assign(player, { x: passenger.x, y: passenger.y }); service.tick();
    expect(state.foodOrders!.every(o => o.status === 'delivered')).toBe(true);
    expect(player.cash - before).toBe(2 * (40 + 19));
    expect(passenger.inventory.poha).toBe(2);
  });
});
function serviceOnlineBlocked(state: ReturnType<typeof createState>, player: Actor) {
  return new GigEconomyService(state, { transaction: () => {}, say: () => {}, stop: () => {} })
    .command(player, { type: 'gigOnline', mode: 'taxi' }) || '';
}
