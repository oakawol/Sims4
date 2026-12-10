import { describe, expect, it } from 'vitest';
import { createState, TOWN } from '../shared/world';
import { chooseParkingSpot, chooseRoadsideStop } from '../shared/parking';
import { taxiQuote } from '../shared/taxis';
import { Simulation } from '../shared/sim';
import { VEHICLE_CATALOGUE, purchaseVehicle } from '../shared/vehicle-economy';
import { movementSpeed } from '../shared/movement';

describe('coder5 transport fixes', () => {
  it('quotes a taxi from a roadside stop when parking bays are occupied', () => {
    const state: any = createState();
    const passenger: any = state.npcs.ananya;
    passenger.cash = 10000; passenger.bank = 10000;
    let n = 0;
    for (const target of [TOWN.buildings.find((b: any) => b.id === passenger.zone)?.door ?? passenger, TOWN.buildings.find((b: any) => b.id === 'office')!.door]) {
      let spot = chooseParkingSpot(state, target, 'quote');
      while (spot && n < 200) {
        state.vehicles.push({ id: 'blocker-' + n++, kind: 'car', zone: 'town', x: spot.x, y: spot.y, facing: spot.facing });
        spot = chooseParkingSpot(state, target, 'quote');
      }
    }
    expect(chooseRoadsideStop(state, 'office', 'quote')).toBeTruthy();
    expect(taxiQuote(state, passenger, 'office').ready).toBe(true);
  });

  it('faces parked vehicles along their road segment in every direction', () => {
    const state: any = createState();
    const facings = new Set<string>();
    for (const building of TOWN.buildings) {
      const spot = chooseParkingSpot(state, building.door, 'quote');
      if (spot) facings.add(spot.facing);
      const stop = chooseRoadsideStop(state, building.id, 'quote');
      if (stop) facings.add(stop.facing);
    }
    expect(facings.has('right')).toBe(true); expect(facings.has('down')).toBe(true);
  });

  it('lets a player leave a scooter even when registered indoors', () => {
    const sim = new Simulation();
    const player: any = sim.addPlayer('p', 'Resident', 'male');
    const scooter: any = sim.state.vehicles.find((v: any) => v.id === 'scooter');
    player.zone = 'playerhome'; player.x = 10; player.y = 9; player.vehicle = 'scooter';
    scooter.driver = player.id; scooter.parkingTarget = { x: scooter.x, y: scooter.y };
    expect(sim.command(player.id, { type: 'vehicle', vehicleId: 'scooter' })).toContain('parked');
    expect(player.vehicle).toBeUndefined();
    expect(scooter.driver).toBeUndefined();
    expect(player.zone).toBe('playerhome');
  });
  it('boards a player standing at the pickup bay', () => {
    const sim = new Simulation(); sim.state.minutes = 600;
    const player: any = sim.addPlayer('p', 'Resident', 'male'); player.cash = 5000; player.zone = 'playerhome';
    expect(sim.command(player.id, { type: 'bookTaxi', destinationId: 'office' })).toContain('booked');
    let ride: any; for (let i = 0; i < 200; i++) { (sim as any).step(1); ride = sim.state.taxiRides!.find((r: any) => r.passengerId === player.id); if (ride?.stage === 'waiting_pickup') break; }
    expect(ride.stage).toBe('waiting_pickup');
    player.zone = 'town'; player.x = ride.pickup.x + 5; player.y = ride.pickup.y; player.vehicle = 'scooter';
    const scooter: any = sim.state.vehicles.find((v: any) => v.id === 'scooter'); scooter.driver = player.id;
    (sim as any).step(1);
    expect(ride.stage).toBe('to_destination'); expect(player.vehicle).toBeUndefined(); expect(scooter.driver).toBeUndefined();
  });
  it('catalogue includes powerful cars that drive faster', () => {
    const powerful = VEHICLE_CATALOGUE.filter((m: any) => m.power >= 300);
    expect(powerful.map((m: any) => m.id)).toEqual(['performance-coupe', 'v8-muscle', 'apex-supercar']);
    const sim = new Simulation(); const player: any = sim.addPlayer('p2', 'Resident', 'male'); player.cash = 300000; player.bank = 0; player.zone = 'showroom'; (sim.state.furniture as any).showroom = [{ kind: 'counter', x: player.x, y: player.y, w: 1, h: 1 }];
    const result: any = purchaseVehicle(sim.state, player, 'apex-supercar');
    expect(result).toContain('Purchased'); const vehicle: any = sim.state.vehicles.find((v: any) => v.modelId === 'apex-supercar'); expect(vehicle.power).toBe(720); expect(vehicle.topSpeed).toBe(320);
    const sedan: any = { kind: 'sedan', fuel: 100, health: 100, power: 150 };
    expect(movementSpeed(player, vehicle)).toBeGreaterThan(movementSpeed(player, sedan) * 1.5);
  });
});
