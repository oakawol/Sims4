import type { Actor, Command, FoodOrder, GigOffer, Vehicle, WorldState } from './types';
import { building, TOWN } from './world';
import { onShift } from './work';
import { activeTaxiRide, generateTaxiOtp, TAXI_TIERS, type TaxiRide, type TaxiTierId } from './taxis';

export type GigMode = 'off' | 'taxi' | 'food';
const TWO_WHEELER = new Set(['bike', 'scooter', 'motorcycle']);
const CAR = new Set(['car', 'suv', 'hatchback', 'sedan', 'sports', 'muscle', 'supercar']);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
let seq = 0;

export interface GigEligibility { taxi: boolean; food: boolean; tiers: TaxiTierId[]; vehicle?: Vehicle; reason: string }
export function gigEligibility(state: WorldState, player: Actor): GigEligibility {
  const owned = state.vehicles.filter(v => v.ownerId === player.id && !v.companyId && v.zone === 'town' && v.fuel > 0 && v.health >= 5);
  const two = owned.find(v => TWO_WHEELER.has(v.kind));
  const car = owned.find(v => CAR.has(v.kind));
  const vehicle = car || two;
  if (!vehicle) return { taxi: false, food: false, tiers: [], reason: 'Pehle apni bike/scooter/car kharido — Patel Motors / Car app se starter scooter lo.' };
  return { taxi: true, food: true, vehicle, tiers: car ? ['mini', 'premier'] : ['bike'], reason: '' };
}
export const gigOnMainShift = (state: WorldState, player: Actor) =>
  player.job !== 'Unemployed' && !!player.workplace && onShift(player, state.minutes);

export interface GigHooks {
  transaction(actor: Actor, amount: number, reason: string, kind?: string): number | void;
  say(id: string, text: string): void;
  stop(id: string): void;
}

export class GigEconomyService {
  constructor(private state: WorldState, private hooks: GigHooks) {
    state.gigOffers ||= [];
    for (const p of Object.values(state.players)) {
      p.playerGigMode ??= 'off'; p.gigEarningsToday ??= 0;
    }
  }
  private actor(id: string) { return this.state.players[id] || this.state.npcs[id]; }
  private credit(player: Actor, amount: number, reason: string) {
    const day = Math.floor(this.state.minutes / 1440);
    if (player.gigEarningsDay !== day) { player.gigEarningsDay = day; player.gigEarningsToday = 0; }
    // Gig income is taxed like salary (kind 'gig' in sim.transaction);
    // earnings shown are the net actually credited.
    const net = this.hooks.transaction(player, amount, reason, 'gig');
    player.gigEarningsToday = (player.gigEarningsToday || 0) + (typeof net === 'number' ? net : amount);
  }
  command(player: Actor, c: Command): string | undefined {
    if (!['gigOnline', 'gigOffline', 'gigAccept', 'gigSkip', 'gigVerifyOtp'].includes(c.type)) return undefined;
    const now = this.state.minutes;
    if (c.type === 'gigOffline') {
      if (this.activeGig(player)) return 'Pehle active gig complete karo, phir offline jao.';
      player.playerGigMode = 'off';
      this.state.gigOffers = (this.state.gigOffers || []).filter(o => o.playerId !== player.id);
      return 'Earn Mode OFF. Ab koi gig request nahi aayegi.';
    }
    if (c.type === 'gigOnline') {
      const mode = c.mode === 'food' ? 'food' : 'taxi';
      const elig = gigEligibility(this.state, player);
      if (!elig.vehicle) return elig.reason;
      if (gigOnMainShift(this.state, player)) return 'Main job ki shift chal rahi hai — Earn Mode shift ke baad hi chalega.';
      player.playerGigMode = mode;
      this.offerTick(player);
      return `🟢 Earn Mode ON (${mode === 'taxi' ? 'Taxi Captain' : 'Food Rider'}) — ${elig.vehicle.name} se requests aayengi. Aaj ki gig kamai ₹${player.gigEarningsToday || 0}.`;
    }
    if (c.type === 'gigSkip') {
      const offer = (this.state.gigOffers || []).find(o => o.id === c.offerId && o.playerId === player.id);
      if (offer) offer.status = 'skipped';
      return 'Request skip kar di. Agli request jald aayegi.';
    }
    if (c.type === 'gigVerifyOtp') return this.verifyOtp(player, String(c.otp || ''));
    return this.accept(player, String(c.offerId || ''));
  }
  private activeGig(player: Actor): boolean {
    return (this.state.taxiRides || []).some(r => r.driverId === player.id && activeTaxiRide(r))
      || (this.state.foodOrders || []).some(o => o.courierId === player.id && !['delivered', 'cancelled'].includes(o.status));
  }
  private accept(player: Actor, offerId: string): string {
    const now = this.state.minutes;
    const offer = (this.state.gigOffers || []).find(o => o.id === offerId && o.playerId === player.id && o.status === 'pending');
    if (!offer) return 'Ye request expire ho gayi.';
    if (now > offer.expiresAt) { offer.status = 'expired'; return 'Request expire ho gayi — 15 second me Accept karna hota hai.'; }
    const elig = gigEligibility(this.state, player);
    if (!elig.vehicle) return elig.reason;
    offer.status = 'accepted';
    if (offer.kind === 'food') {
      const mine = (this.state.foodOrders || []).filter(o => o.courierId === player.id && !['delivered', 'cancelled'].includes(o.status));
      if (mine.length >= 3) { offer.status = 'pending'; return 'Ek saath max 3 batched orders le sakte ho.'; }
      const order = (this.state.foodOrders || []).find(o => o.id === offer.orderId && !['delivered', 'cancelled'].includes(o.status));
      if (!order) return 'Order ab available nahi hai.';
      order.courierId = player.id; order.status = 'preparing'; order.updatedAt = now;
      player.activePlayerGigId = order.id;
      return `Order accept! Aangan Family Restaurant se parcel uthao (${mine.length + 1}/3 batched), phir ${this.actor(order.customerId)?.name || 'customer'} ko do.`;
    }
    if (this.activeGig(player)) { offer.status = 'pending'; return 'Pehle wali ride complete karo.'; }
    const passenger = this.actor(offer.passengerId || '');
    if (!passenger) return 'Passenger ab available nahi hai.';
    const fare = offer.fare || 60;
    const paidCash = Math.min(Math.max(0, passenger.cash), fare);
    const paidBank = Math.min(Math.max(0, passenger.bank), fare - paidCash);
    passenger.cash -= paidCash; passenger.bank -= paidBank;
    const bay = (p: { x: number; y: number }) => ({ x: p.x, y: p.y, road: { x: p.x, y: p.y }, facing: 'south' });
    const ride: TaxiRide = {
      id: `gig-taxi-${player.id}-${++seq}-${Math.floor(now)}`, passengerId: passenger.id, driverId: player.id,
      vehicleId: elig.vehicle.id, destinationId: offer.destinationId || passenger.home,
      pickup: bay(offer.pickup!), dropoff: bay(offer.drop!), fare, paidCash, paidBank,
      distance: Math.round(dist(offer.pickup!, offer.drop!)), stage: 'to_pickup',
      bookedAt: now, stageAt: now, deadline: now + 180, tier: offer.tier, otp: offer.otp,
    };
    (this.state.taxiRides ||= []).push(ride);
    passenger.taxiRideId = ride.id; passenger.activity = 'Waiting for a taxi';
    this.hooks.stop(passenger.id);
    player.activePlayerGigId = ride.id;
    return `Ride accept! ${passenger.name} ko pickup karo, OTP verify karke ${building(ride.destinationId)?.name || 'destination'} le jao. Fare ₹${fare}.`;
  }
  private verifyOtp(player: Actor, otp: string): string {
    const ride = (this.state.taxiRides || []).find(r => r.driverId === player.id && activeTaxiRide(r));
    if (!ride) return 'Koi active gig ride nahi hai.';
    const passenger = this.actor(ride.passengerId);
    const vehicle = this.state.vehicles.find(v => v.id === ride.vehicleId);
    if (!passenger || !vehicle) return 'Ride available nahi hai.';
    if (dist(vehicle, passenger) > 3.5 && dist(player, passenger) > 3.5)
      return `Passenger ke paas pahuncho (3.5 tile ke andar), phir OTP verify karo.`;
    if (otp !== ride.otp) { ride.otpAttempts = (ride.otpAttempts || 0) + 1; return '❌ Wrong OTP — passenger se sahi 4-digit PIN dobara poochho.'; }
    ride.boardedAt = this.state.minutes; ride.stage = 'to_destination'; ride.stageAt = this.state.minutes;
    passenger.ridingVehicleId = vehicle.id;
    vehicle.occupants = [...new Set([...(vehicle.occupants || []), passenger.id])];
    Object.assign(passenger, { zone: 'town', x: vehicle.x, y: vehicle.y, activity: 'Riding in a taxi' });
    return `✅ OTP sahi! ${passenger.name} baith gaya/gayi — ab ${building(ride.destinationId)?.name || 'destination'} drop karo.`;
  }
  /** Generate a pending offer for an online player with capacity. */
  offerTick(player: Actor): void {
    const now = this.state.minutes, mode = player.playerGigMode;
    if (!mode || mode === 'off' || gigOnMainShift(this.state, player)) return;
    this.state.gigOffers = (this.state.gigOffers || []).filter(o => o.status === 'pending' && now <= o.expiresAt);
    if ((this.state.gigOffers || []).some(o => o.playerId === player.id)) return;
    const elig = gigEligibility(this.state, player);
    if (!elig.vehicle) return;
    if (mode === 'food') {
      const mine = (this.state.foodOrders || []).filter(o => o.courierId === player.id && !['delivered', 'cancelled'].includes(o.status));
      if (mine.length >= 3) return;
      const order = (this.state.foodOrders || []).find(o => ['queued', 'preparing'].includes(o.status)
        && o.courierId !== player.id && this.state.npcs[o.customerId]
        && !(this.state.gigOffers || []).some(x => x.orderId === o.id));
      if (!order) return;
      const customer = this.actor(order.customerId)!;
      this.state.gigOffers!.push({
        id: `gig-food-${order.id}`, kind: 'food', playerId: player.id, orderId: order.id,
        passengerId: customer.id, fare: (order.deliveryFee || 30) + Math.round((order.tipAmount ?? order.tip ?? 0) * .95),
        pickup: { ...building('cafe')!.door }, drop: { x: customer.x, y: customer.y },
        createdAt: now, expiresAt: now + 2, status: 'pending',
      });
      this.hooks.say(player.id, `🛵 Food order request: ${customer.name} · ₹${(order.deliveryFee || 30)} delivery fee — 15 second me Accept/Skip karo!`);
      return;
    }
    if (this.activeGig(player)) return;
    const passenger = Object.values(this.state.npcs).find(a => a.zone === 'town' && !a.vehicle && !a.ridingVehicleId
      && !a.taxiRideId && a.needs.health >= 30 && a.jailUntil <= now && a.hospitalUntil <= now
      && (a.age === undefined || a.age >= 18) && dist(a, player) <= 90);
    if (!passenger) return;
    const dest = TOWN.buildings.find(b => b.id === passenger.home) || TOWN.buildings[0];
    const tier = elig.tiers[0];
    const distance = Math.max(10, Math.round(dist(passenger, dest.door)));
    const fare = Math.max(40, Math.round((30 + distance * 1.6) * TAXI_TIERS[tier].multiplier));
    this.state.gigOffers!.push({
      id: `gig-offer-${player.id}-${++seq}-${Math.floor(now)}`, kind: 'taxi', playerId: player.id,
      passengerId: passenger.id, destinationId: dest.id, fare, tier, otp: generateTaxiOtp(),
      pickup: { x: passenger.x, y: passenger.y }, drop: { ...dest.door },
      createdAt: now, expiresAt: now + 2, status: 'pending',
    });
    this.hooks.say(player.id, `🚕 Ride request: ${passenger.name} → ${dest.name} · ₹${fare} (${TAXI_TIERS[tier].label}) — 15 second me Accept/Skip karo!`);
  }
  tick(): void {
    const now = this.state.minutes;
    for (const player of Object.values(this.state.players)) {
      if (!player.online) continue;
      this.offerTick(player);
      // Taxi gig progress
      const ride = (this.state.taxiRides || []).find(r => r.driverId === player.id && activeTaxiRide(r));
      if (ride) {
        const passenger = this.actor(ride.passengerId);
        const vehicle = this.state.vehicles.find(v => v.id === ride.vehicleId);
        if (passenger && vehicle) {
          if (ride.boardedAt === undefined) {
            if (dist(vehicle, passenger) <= 3.5 && ride.stage === 'to_pickup') {
              ride.stage = 'waiting_pickup'; ride.stageAt = now;
              this.hooks.say(player.id, `${passenger.name} paas hai — Taxi app me passenger ka 4-digit OTP verify karo.`);
            }
          } else {
            Object.assign(passenger, { zone: 'town', x: vehicle.x, y: vehicle.y, facing: vehicle.facing, activity: 'Riding in a taxi' });
            if (dist(vehicle, ride.dropoff) <= 4) {
              const tip = 10 + (Math.abs([...ride.id].reduce((s, ch) => s + ch.charCodeAt(0), 0)) % 31);
              ride.stage = 'completed'; ride.stageAt = now; ride.settledAt = now;
              ride.driverShare = ride.fare + tip; ride.companyShare = 0;
              delete passenger.ridingVehicleId; delete passenger.taxiRideId;
              vehicle.occupants = (vehicle.occupants || []).filter(id => id !== passenger.id);
              passenger.activity = 'Arrived by taxi';
              (this.state.taxiStats ||= []).push({
                rideId: ride.id, day: Math.floor(now / 1440), at: now, passengerId: passenger.id,
                driverId: player.id, outcome: 'completed', fare: ride.fare + tip,
                waitMinutes: Math.max(0, Math.round((ride.boardedAt || now) - ride.bookedAt)),
              });
              delete player.activePlayerGigId;
              this.credit(player, ride.fare + tip, `Gig taxi ride fare + tip (${passenger.name})`);
              this.hooks.say(player.id, `✅ Ride complete! ₹${ride.fare} fare + ₹${tip} tip mila. Leaderboard update ho gaya.`);
            }
          }
        }
      }
      // Food gig progress
      const orders = (this.state.foodOrders || []).filter(o => o.courierId === player.id && !['delivered', 'cancelled'].includes(o.status));
      const cafeDoor = building('cafe')!.door;
      for (const order of orders) {
        if (order.status === 'preparing' && dist(player, cafeDoor) <= 3) {
          order.status = 'delivering'; order.updatedAt = now; order.gigCollectedAt = now;
          this.hooks.say(player.id, '📦 Parcel uth gaya — ab customer ko deliver karo.');
        } else if (order.status === 'delivering' && order.gigCollectedAt !== undefined) {
          const customer = this.actor(order.customerId);
          if (!customer) continue;
          const door = customer.zone !== 'town' ? building(customer.zone)?.door : undefined;
          if (dist(player, customer) <= 4 || (door && dist(player, door) <= 4)) {
            order.status = 'delivered'; order.updatedAt = now; order.eta = now;
            for (const line of order.items?.length ? order.items : [{ item: order.item, quantity: order.quantity }])
              customer.inventory[line.item] = (customer.inventory[line.item] || 0) + line.quantity;
            const pay = (order.deliveryFee || 30) + Math.round((order.tipAmount ?? order.tip ?? 0) * .95);
            this.credit(player, pay, 'Gig food delivery fee + 95% tip share');
            this.hooks.say(player.id, `✅ Delivery complete! ₹${pay} mila (100% delivery fee + 95% tip).`);
            this.hooks.say(customer.id, 'Tumhara khana deliver ho gaya! Bag me dekho.');
            if (!(this.state.foodOrders || []).some(o => o.courierId === player.id && !['delivered', 'cancelled'].includes(o.status)))
              delete player.activePlayerGigId;
          }
        }
      }
    }
  }
}
