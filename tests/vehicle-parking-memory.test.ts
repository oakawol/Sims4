import { describe, expect, it } from 'vitest';
import { migrateParking, rememberParkedVehicle, vehicleInMarkedBay, chooseParkingSpot } from '../shared/parking';
import { isRoadPoint } from '../shared/pathfinding';
import { createState } from '../shared/world';
import { Simulation } from '../shared/sim';
import type { Vehicle } from '../shared/types';

function ownedCar(state: ReturnType<typeof createState>, id: string, x: number, y: number): Vehicle {
  const car: Vehicle = { id, kind: 'sedan', name: id, color: 0x446688, x, y, zone: 'town',
    facing: 'up', fuel: 80, health: 90, ownerId: 'rahul' };
  state.vehicles.push(car);
  return car;
}

describe('NPC parked-vehicle memory', () => {
  it('migrates idle vehicles left in the road centre or on grass into marked bays near home/work', () => {
    const state = createState();
    // Screenshot case: one car in the middle of the Rajwada road, one scooter
    // abandoned on the lawn in front of Rajwada Courtyard.
    const roadCar = ownedCar(state, 'test-road-car', 59, 27);
    const grassScooter = ownedCar(state, 'test-grass-scooter', 66, 21);
    grassScooter.kind = 'scooter';
    expect(isRoadPoint(roadCar)).toBe(true);
    expect(vehicleInMarkedBay(grassScooter)).toBe(false);

    expect(migrateParking(state)).toBeGreaterThanOrEqual(2);
    for (const vehicle of [roadCar, grassScooter]) {
      expect(vehicleInMarkedBay(vehicle), vehicle.id).toBe(true);
      expect(isRoadPoint(vehicle), vehicle.id).toBe(false);
      expect(vehicle.parking).toMatchObject({ x: vehicle.x, y: vehicle.y, facing: vehicle.facing, ownerId: 'rahul' });
      expect(vehicle.parking!.buildingId).toBeTruthy();
    }
    // Owner memory points at the last parked vehicle, exact spot + heading.
    expect(state.npcs.rahul.parkedVehicle).toMatchObject({
      vehicleId: grassScooter.id, x: grassScooter.x, y: grassScooter.y, facing: grassScooter.facing,
    });

    // Migration is one-time: a second pass moves nothing.
    const positions = state.vehicles.map(v => [v.id, v.x, v.y, v.facing]);
    expect(migrateParking(state)).toBe(0);
    expect(state.vehicles.map(v => [v.id, v.x, v.y, v.facing])).toEqual(positions);
  });

  it('backfills parked record and owner memory for old saves already in a bay', () => {
    const state = createState();
    const spot = chooseParkingSpot(state, state.npcs.rahul.home, 'test-old-car')!;
    const car = ownedCar(state, 'test-old-car', spot.x, spot.y);
    car.facing = spot.facing;
    expect(car.parking).toBeUndefined();
    migrateParking(state);
    expect(car).toMatchObject({ x: spot.x, y: spot.y, facing: spot.facing });
    expect(car.parking).toMatchObject({ x: spot.x, y: spot.y, ownerId: 'rahul' });
    expect(state.npcs.rahul.parkedVehicle).toMatchObject({ vehicleId: car.id, x: spot.x, y: spot.y });
  });

  it('does not move driven vehicles or the player\'s own parked vehicle', () => {
    const state = createState();
    state.players.p = { ...structuredClone(state.npcs.rahul), id: 'p' };
    const driven = ownedCar(state, 'test-driven', 59, 27);
    driven.driver = 'rahul';
    const playerCar = ownedCar(state, 'test-player-car', 63, 27);
    playerCar.ownerId = 'p';
    migrateParking(state);
    expect(driven).toMatchObject({ x: 59, y: 27, driver: 'rahul' });
    expect(vehicleInMarkedBay(playerCar)).toBe(true);expect(playerCar.y).not.toBe(27);
    expect(state.vehicles.some(v=>v.kind==='bus')).toBe(false);
  });

  it('remembers the parked spot across save/reload without moving the vehicle', () => {
    const sim = new Simulation();
    const car = sim.state.vehicles.find(v => v.id === 'commute-rahul')!;
    expect(vehicleInMarkedBay(car)).toBe(true);
    expect(sim.state.npcs.rahul.parkedVehicle).toMatchObject({
      vehicleId: car.id, x: car.x, y: car.y, facing: car.facing,
    });
    const saved = JSON.parse(JSON.stringify(sim.state));
    const reloaded = new Simulation(saved);
    const restored = reloaded.state.vehicles.find(v => v.id === car.id)!;
    expect(restored).toMatchObject({ x: car.x, y: car.y, facing: car.facing });
    expect(restored.parking).toMatchObject({ x: car.x, y: car.y, ownerId: 'rahul' });
    expect(reloaded.state.npcs.rahul.parkedVehicle).toMatchObject({
      vehicleId: car.id, x: car.x, y: car.y, facing: car.facing,
    });
    // Every idle NPC/company/fleet vehicle in a fresh town sits in a bay.
    for (const vehicle of reloaded.state.vehicles) {
      if (vehicle.zone !== 'town' || vehicle.driver) continue;
      if (vehicle.ownerId && reloaded.state.players[vehicle.ownerId]) continue;
      const dispatchBay = !!vehicle.companyId && vehicle.parking?.buildingId === vehicle.companyId
        && !isRoadPoint(vehicle);
      expect(vehicleInMarkedBay(vehicle) || dispatchBay, `${vehicle.id} at ${vehicle.x},${vehicle.y}`).toBe(true);
      expect(vehicle.parking, vehicle.id).toMatchObject({ x: vehicle.x, y: vehicle.y });
    }
  });

  it('owner walks back to the exact abandoned vehicle and drives it into a bay', { timeout: 60000 }, () => {
    const sim = new Simulation();
    sim.addPlayer('p', 'Tester', 'male');
    sim.state.minutes = 600;
    sim.state.eventsEnabled = false;
    for (const resident of Object.values(sim.state.npcs)) {
      resident.following = 'parking-fixture';
      resident.lastMeal = 999;
      for (const need of Object.keys(resident.needs) as (keyof typeof resident.needs)[]) resident.needs[need] = 100;
    }
    const rahul = sim.state.npcs.rahul;
    delete rahul.following;
    const car = sim.state.vehicles.find(v => v.id === 'commute-rahul')!;
    // Interrupted journey left the car in the middle of the road; the owner
    // is standing on the Rajwada lawn and remembers exactly where it is.
    Object.assign(car, { x: 59, y: 27, facing: 'right' });
    delete car.driver; delete car.parkingTarget;
    rememberParkedVehicle(sim.state, car);
    Object.assign(rahul, { zone: 'town', x: 59, y: 22 });
    delete rahul.vehicle;
    expect(rahul.parkedVehicle).toMatchObject({ vehicleId: car.id, x: 59, y: 27, facing: 'right' });

    let boardedAtRoadSpot = false;
    for (let i = 0; i < 3000 && !(vehicleInMarkedBay(car) && !car.driver && rahul.zone !== 'town'); i++) {
      sim.tick(.1);
      if (rahul.vehicle === car.id && Math.hypot(car.x - 59, car.y - 27) < 1.5) boardedAtRoadSpot = true;
    }
    expect(boardedAtRoadSpot).toBe(true);
    expect(car.driver).toBeUndefined();
    expect(vehicleInMarkedBay(car)).toBe(true);
    expect(isRoadPoint(car)).toBe(false);
    expect(car.parking).toMatchObject({ x: car.x, y: car.y, facing: car.facing, ownerId: 'rahul' });
    expect(rahul.parkedVehicle).toMatchObject({ vehicleId: car.id, x: car.x, y: car.y, facing: car.facing });
  });
});
