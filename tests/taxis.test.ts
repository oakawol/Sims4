import { describe, expect, it } from 'vitest';
import type { Actor, WorldState } from '../shared/types';
import { TAXI_FLEET_SIZE, TaxiService, activeTaxiRide, taxiQuote, type TaxiHooks, type TaxiRide } from '../shared/taxis';
import { building, createState, freshNeeds } from '../shared/world';
import { isOpen } from '../shared/pathfinding';
import { renderTaxi } from '../client/taxi-ui';

function fixture() {
  let state = createState(); state.minutes = 720; state.eventsEnabled = false;
  const driver: Actor = { ...structuredClone(state.npcs.rahul), id: 'taxi-test-driver', name: 'Taxi test driver',
    job: 'Taxi driver', workplace: 'garage', zone: 'garage', ...building('garage')!.interior.spawn,
    needs: freshNeeds(), shift: [360, 1320], workdays: 7, npcRoster: undefined };
  const passenger: Actor = { ...structuredClone(state.npcs.ananya), id: 'passenger', name: 'Passenger',
    job: 'Unemployed', workplace: '', zone: 'playerhome', home: 'playerhome', ...building('playerhome')!.interior.spawn,
    needs: freshNeeds(), cash: 10, bank: 1000, online: true };
  state.npcs = { [driver.id]: driver }; state.players = { [passenger.id]: passenger };
  const hooks = (): TaxiHooks => ({
    goal: () => {}, stop: () => {}, say: () => {},
    transaction: (actor, amount, reason) => { actor.cash += amount; state.ledger.push({ at: state.minutes, actor: actor.id, amount, reason }); },
    props: zone => state.furniture[zone] || building(zone)?.interior.props || [],
  });
  let service = new TaxiService(state, hooks());
  const tick = () => { state.minutes += .25; service.tick(.25); };
  const wait = (until: () => boolean) => {
    for (let count = 0; count < 1000 && !until(); count++) {
      const before = new Map(state.vehicles.map(car => [car.id, { x: car.x, y: car.y }])); tick();
      for (const car of state.vehicles.filter(car => car.companyId === 'taxi')) {
        expect(isOpen('town', car.x, car.y)).toBe(true);
        expect(Math.hypot(car.x - before.get(car.id)!.x, car.y - before.get(car.id)!.y)).toBeLessThanOrEqual(2.01);
      }
    }
    expect(until()).toBe(true);
  };
  return {
    get state() { return state; }, get service() { return service; }, tick, wait,
    reload() { state = JSON.parse(JSON.stringify(state)) as WorldState; service = new TaxiService(state, hooks()); },
  };
}

describe('physical town taxis', () => {
  it('refuses a taxi to the current location',()=>{const town=fixture();const q=taxiQuote(town.state,town.state.players.passenger,'playerhome');expect(q.ready).toBe(false);expect(q.reason).toContain('already here');});
  it('physically collects and drives players and NPCs, resumes a saved passenger journey, and refunds a missed pickup once', () => {
    const town = fixture();
    let passenger = town.state.players.passenger;
    passenger.needs.health=29;
    expect(taxiQuote(town.state,passenger,'office').ready).toBe(false);
    expect(town.service.command(passenger,{type:'bookTaxi',destinationId:'office'})).not.toContain('Taxi booked');
    expect(town.state.taxiRides||[]).toHaveLength(0);expect(passenger.bank).toBe(1000);
    passenger.needs.health=100;
    const quote = taxiQuote(town.state, passenger, 'office');
    expect(quote.ready).toBe(true); expect(quote.fare).toBeGreaterThanOrEqual(25);
    expect(town.service.command(passenger, { type: 'bookTaxi', destinationId: 'office' })).toContain('Taxi booked');
    let ride = town.state.taxiRides![0];
    expect(passenger.cash).toBe(0); expect(passenger.bank).toBe(1000 - quote.fare + 10);
    expect(town.service.command(passenger, { type: 'bookTaxi', destinationId: 'office' })).toContain('active taxi');
    expect(town.state.taxiRides).toHaveLength(1);
    const driver = town.state.npcs[ride.driverId!];
    expect(driver.zone).toBe('garage'); expect(driver.vehicle).toBeUndefined();
    expect(town.service.command(passenger, { type: 'taxiBoard' })).toContain('not reached');
    Object.assign(passenger, { zone: 'town', x: ride.pickup.x, y: ride.pickup.y });
    town.wait(() => ride.stage === 'waiting_pickup');
    const car = town.state.vehicles.find(car => car.id === ride.vehicleId)!;
    expect(car.parking).toMatchObject({ x: ride.pickup.x, y: ride.pickup.y });
    expect(driver.vehicle).toBe(car.id); expect(car.driver).toBe(driver.id);
    expect(town.service.command(passenger, { type: 'taxiBoard', otp: ride.otp })).toContain('On board');
    expect(passenger.vehicle).toBeUndefined(); expect(passenger.ridingVehicleId).toBe(car.id);
    town.tick(); town.tick();
    const position = { x: car.x, y: car.y }, paidBank = passenger.bank;
    town.reload();
    passenger = town.state.players.passenger; ride = town.state.taxiRides![0];
    const restoredCar = town.state.vehicles.find(car => car.id === ride.vehicleId)!;
    expect(restoredCar).toMatchObject(position); expect(passenger.ridingVehicleId).toBe(restoredCar.id);
    expect(passenger.bank).toBe(paidBank); expect(town.state.vehicles.filter(car => car.companyId === 'taxi')).toHaveLength(TAXI_FLEET_SIZE);
    town.wait(() => ride.stage === 'completed');
    expect(restoredCar.parking).toMatchObject(ride.dropoff);
    expect(passenger.zone).toBe('town'); expect(passenger.ridingVehicleId).toBeUndefined(); expect(passenger.taxiRideId).toBeUndefined();
    expect(restoredCar.driver).toBe(driver.id); expect(town.state.npcs[driver.id].vehicle).toBe(restoredCar.id); expect(town.state.npcs[driver.id].activity).toBe('Returning taxi to Patel Motors'); expect(ride.settledAt).toBeDefined(); expect(ride.refundedAt).toBeUndefined();
    expect(passenger.bank).toBe(paidBank);

    // A missed pickup refunds precisely the reserved cash/bank, including on reload.
    const balances = { cash: passenger.cash, bank: passenger.bank };
    expect(town.service.command(passenger, { type: 'bookTaxi', destinationId: 'playerhome' })).toContain('Taxi booked');
    let missed = town.state.taxiRides!.at(-1)!;
    passenger.zone = 'office'; Object.assign(passenger, building('office')!.interior.spawn);
    town.wait(() => missed.stage === 'waiting_pickup');
    town.reload(); passenger = town.state.players.passenger; missed = town.state.taxiRides!.at(-1)!;
    town.wait(() => !activeTaxiRide(missed));
    expect(missed.stage).toBe('failed'); expect(missed.refundedAt).toBeDefined(); expect(passenger).toMatchObject(balances);
    const refundEntries = town.state.ledger.filter(entry => entry.reason.includes('Taxi fare refund')).length;
    town.reload(); town.tick(); passenger = town.state.players.passenger;
    expect(passenger).toMatchObject(balances);
    expect(town.state.ledger.filter(entry => entry.reason.includes('Taxi fare refund'))).toHaveLength(refundEntries);

    // A resident walks out to the same physical pickup and boards without player controls.
    const npc: Actor = { ...structuredClone(passenger), id: 'npc-passenger', name: 'Resident passenger', online: undefined,
      zone: 'office', ...building('office')!.interior.spawn, cash: 200, bank: 0 };
    town.state.npcs[npc.id] = npc;
    expect(town.service.command(npc, { type: 'bookTaxi', destinationId: 'playerhome' })).toContain('Taxi booked');
    const npcRide: TaxiRide = town.state.taxiRides!.at(-1)!;
    town.wait(() => npcRide.stage === 'completed');
    expect(npcRide.boardedAt).toBeDefined(); expect(npc.zone).toBe('town');
    expect(npc.ridingVehicleId).toBeUndefined(); expect(npc.vehicle).toBeUndefined();
  });
  it('records why a taxi ended so Taxi can show it after the toast', () => {
    const town = fixture();
    const passenger = town.state.players.passenger;
    expect(town.service.command(passenger, { type: 'bookTaxi', destinationId: 'office' })).toContain('Taxi booked');
    const ride = town.state.taxiRides![0];
    // Queued/en-route rides no longer expire; only a missed pickup ends one.
    town.state.minutes = ride.deadline + 1;
    town.service.tick(.25);
    expect(activeTaxiRide(ride)).toBe(true);
    ride.stage = 'waiting_pickup'; ride.deadline = town.state.minutes - 1;
    passenger.zone = 'office'; Object.assign(passenger, building('office')!.interior.spawn);
    town.service.tick(.25);
    expect(ride.stage).toBe('failed');
    expect(ride.failure).toContain('Missed pickup');
    expect(ride.refundedAt).toBeDefined();
    expect(renderTaxi(town.state, passenger)).toContain('data-taxi-outcome');
    expect(renderTaxi(town.state, passenger)).toContain('refunded');
  });
});
