import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import { TaxiService, type TaxiHooks } from '../shared/taxis';
import { building, createState, freshNeeds } from '../shared/world';
import { journeyVehicle } from '../shared/vehicle-economy';
import { chooseParkingSpot } from '../shared/parking';
import { Simulation } from '../shared/sim';

function fixture() {
  const state = createState(); state.minutes = 720; state.eventsEnabled = false;
  const driver: Actor = { ...structuredClone(state.npcs.rahul), id: 'taxi-duty-driver', name: 'Sanjay Test',
    job: 'Taxi driver', workplace: 'garage', zone: 'garage', ...building('garage')!.interior.spawn,
    needs: freshNeeds(), shift: [360, 1320], workdays: 7, npcRoster: undefined, cash: 5000, bank: 5000 };
  const passenger: Actor = { ...structuredClone(state.npcs.ananya), id: 'passenger', name: 'Passenger',
    job: 'Unemployed', workplace: '', zone: 'playerhome', home: 'playerhome', ...building('playerhome')!.interior.spawn,
    needs: freshNeeds(), cash: 1000, bank: 1000, online: true };
  state.npcs = { [driver.id]: driver }; state.players = { [passenger.id]: passenger };
  const hooks: TaxiHooks = { goal: () => {}, stop: () => {}, say: () => {},
    transaction: (actor, amount, reason) => { actor.cash += amount; state.ledger.push({ at: state.minutes, actor: actor.id, amount, reason }); },
    props: zone => state.furniture[zone] || building(zone)?.interior.props || [] };
  const service = new TaxiService(state, hooks);
  return { state, service, driver, passenger };
}

describe('taxi driver stays with the cab', () => {
  it('journey vehicle is the city cab on duty, never off duty', () => {
    const { state, driver } = fixture();
    const cab = journeyVehicle(state, driver, 'Waiting for taxi fares at Patel Motors');
    expect(cab?.companyId).toBe('taxi');
    expect(journeyVehicle(state, driver, 'Returning taxi to Patel Motors')?.companyId).toBe('taxi');
    cab!.health = 20;
    expect(journeyVehicle(state, driver, 'Repairing taxi at Patel Motors')?.companyId).toBe('taxi');
    // Going home / relaxing must not steal a city cab.
    expect(journeyVehicle(state, driver, 'Relaxing at home')?.companyId).not.toBe('taxi');
    expect(journeyVehicle(state, driver, 'Sleeping')?.companyId).not.toBe('taxi');
  });

  it('dispatches the nearest pair at once instead of leaving the player queued', () => {
    const { state, service, driver, passenger } = fixture();
    // Driver on the west side: the staged fleet has a Mini sedan at the
    // Rajwada stand, so the player ride dispatches immediately with a
    // bounded ETA instead of sitting queued (QA2 88-minute pickup).
    Object.assign(driver, { zone: 'town', x: 18, y: 92 });
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'office' })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    expect(ride.driverId).toBe(driver.id);
    expect(ride.stage).toBe('collecting_driver');
    expect(state.vehicles.find(v => v.id === ride.vehicleId)?.kind).toBe('sedan');
    expect(ride.etaMinutes).toBeLessThan(35);
  });

  it('driver remains in the cab after drop-off instead of abandoning it', () => {
    const { state, service, driver, passenger } = fixture();
    expect(service.command(passenger, { type: 'bookTaxi', destinationId: 'office' })).toContain('Taxi booked');
    const ride = state.taxiRides![0];
    Object.assign(passenger, { zone: 'town', x: ride.pickup.x, y: ride.pickup.y });
    for (let i = 0; i < 2000 && ride.stage !== 'waiting_pickup'; i++) { state.minutes += .25; service.tick(.25); }
    expect(ride.stage).toBe('waiting_pickup');
    expect(service.command(passenger, { type: 'taxiBoard', otp: ride.otp })).toContain('On board');
    for (let i = 0; i < 2000 && ride.stage !== 'completed'; i++) { state.minutes += .25; service.tick(.25); }
    expect(ride.stage).toBe('completed');
    const cab = state.vehicles.find(v => v.id === ride.vehicleId)!;
    // Still seated in the cab at the drop-off bay, ready to drive it back.
    expect(driver.vehicle).toBe(cab.id);
    expect(cab.driver).toBe(driver.id);
    expect(driver.zone).toBe('town');
    expect(Math.hypot(driver.x - cab.x, driver.y - cab.y)).toBeLessThan(.1);
    expect(driver.activity).toBe('Returning taxi to Patel Motors');
    expect(cab.parking).toMatchObject(ride.dropoff);
  });

  it('drives a worn cab to Patel Motors for repair instead of walking', { timeout: 60000 }, () => {
    const sim = new Simulation();
    sim.state.eventsEnabled = false; sim.state.speed = 1; sim.addPlayer('p', 'Tester', 'male');
    // Daytime: Ganesh More (taxi_day1, 360-840) is on duty and a Patel
    // Motors mechanic is on shift too. Repair is mechanic-done (20 min
    // thak-thuk), never instant — at night the cab would queue until a
    // mechanic's shift starts, which is the patel-repair queue behaviour.
    sim.state.minutes = 720;
    for (const resident of Object.values(sim.state.npcs)) {
      resident.following = 'taxi-fixture';
      for (const need of Object.keys(resident.needs) as (keyof typeof resident.needs)[]) resident.needs[need] = 100;
    }
    const driver = sim.state.npcs.taxi_day1;
    delete driver.following;
    const mechanic = sim.state.npcs.manoj;
    delete mechanic.following;
    Object.assign(mechanic, { zone: 'garage', x: 12, y: 9, activity: 'Repairing a vehicle' });
    delete mechanic.vehicle;
    driver.cash = 5000; driver.bank = 5000; driver.lastMeal = 999;
    const cab = sim.state.vehicles.find(v => v.companyId === 'taxi')!;
    cab.health = 20; cab.fuel = 100;
    const bay = chooseParkingSpot(sim.state, 'office', cab.id)!;
    Object.assign(cab, { x: bay.x, y: bay.y, facing: bay.facing, parking: bay });
    // Driver seated in the worn cab, away from the garage.
    Object.assign(driver, { zone: 'town', x: cab.x, y: cab.y, vehicle: cab.id, activity: 'Returning taxi to Patel Motors' });
    cab.driver = driver.id;
    let drove = false;
    for (let i = 0; i < 3000 && cab.health <= 35; i++) {
      sim.tick(.1);
      // Pulling out of the bay is the first driving phase of the repair trip.
      if (driver.vehicle === cab.id && /^(Driving|Pulling out)/.test(driver.activity)) drove = true;
      // The cab is never left behind while the driver walks away.
      if (driver.zone === 'town' && !driver.vehicle) {
        expect(Math.hypot(driver.x - cab.x, driver.y - cab.y)).toBeLessThan(30);
      }
    }
    expect(drove).toBe(true);
    expect(cab.health).toBeGreaterThan(35);
  });
});
