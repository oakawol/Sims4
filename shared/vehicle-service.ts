import type { Actor, WorldState, Vehicle } from './types';
import { building } from './world';
import { chooseParkingSpot, chooseRoadsideStop } from './parking';

/** NPCs refuel before fuel falls below 30%. */
export const FUEL_LOW_PERCENT = 30;
export const FUEL_REFUEL_TRIGGER = 32;
export const REPAIR_LOW_PERCENT = 35;
export const FUEL_PRICE_PER_PERCENT = 2;
export const REPAIR_PRICE_PER_PERCENT = 5;
export const MECHANIC_CALLOUT_FEE = 300;
export const MECHANIC_FUEL_PERCENT = 50;
export const PETROL_PUMP_ID = 'petrol';
export const PATEL_MOTORS_ID = 'garage';
export const MECHANIC_CONTACT_ID = 'rohan';

export function needsRefuel(vehicle: Vehicle): boolean { return vehicle.fuel <= FUEL_REFUEL_TRIGGER; }
export function needsRepair(vehicle: Vehicle): boolean { return vehicle.health <= REPAIR_LOW_PERCENT; }
export function fuelWarning(vehicle: Vehicle): string | undefined { return vehicle.fuel <= FUEL_LOW_PERCENT ? `Low fuel: ${Math.round(vehicle.fuel)}% — refuel soon` : undefined; }

/** Own bike/car first for trips long enough to drive; short trips are walked. */
export function chooseOwnVehicle(actor: Actor, vehicles: Vehicle[], distance: number): Vehicle | undefined {
  if (distance < 8) return undefined;
  return vehicles.find(v => v.ownerId === actor.id && v.fuel > FUEL_LOW_PERCENT && v.health > 20 && !(v.occupants||[]).length);
}

function charge(actor: Actor, amount: number): number { const paid = Math.min(actor.cash, Math.round(amount)); actor.cash -= paid; return paid; }

export function refuelAtPump(_state: WorldState, actor: Actor, vehicle: Vehicle): number {
  if (actor.zone !== PETROL_PUMP_ID && vehicle.zone !== PETROL_PUMP_ID) return 0;
  const cost = charge(actor, (100 - vehicle.fuel) * FUEL_PRICE_PER_PERCENT);
  vehicle.fuel = 100; actor.activity = 'Refuelling at petrol pump'; return cost;
}

export function repairAtPatelMotors(_state: WorldState, actor: Actor, vehicle: Vehicle): number {
  if (actor.zone !== PATEL_MOTORS_ID && vehicle.zone !== PATEL_MOTORS_ID) return 0;
  const cost = charge(actor, (100 - vehicle.health) * REPAIR_PRICE_PER_PERCENT);
  vehicle.health = 100; actor.activity = 'Repairing vehicle at Patel Motors'; return cost;
}

/** Stranded owner calls the Patel Motors mechanic from phone contacts; mechanic fills fuel on the spot. */
export function callMechanicForFuel(state: WorldState, actor: Actor, vehicle: Vehicle): number {
  if (!actor.contacts.includes(MECHANIC_CONTACT_ID)) actor.contacts.push(MECHANIC_CONTACT_ID);
  const target = Math.max(vehicle.fuel, MECHANIC_FUEL_PERCENT);
  const cost = charge(actor, MECHANIC_CALLOUT_FEE + (target - vehicle.fuel) * FUEL_PRICE_PER_PERCENT);
  vehicle.fuel = target; actor.activity = 'Mechanic filled fuel';
  const mechanic = state.npcs[MECHANIC_CONTACT_ID];
  if (mechanic) { mechanic.zone = actor.zone; mechanic.x = actor.x + 1; mechanic.y = actor.y; mechanic.activity = 'Filling fuel for stranded driver'; }
  return cost;
}

/** Decide the next vehicle-service trip for an NPC driver, if any. */
export function vehicleServiceGoal(vehicle: Vehicle): string | undefined {
  if (needsRefuel(vehicle)) return PETROL_PUMP_ID;
  if (needsRepair(vehicle)) return PATEL_MOTORS_ID;
  return undefined;
}

export const BIKE_PRICE = 8000;
export const CAR_PRICE = 60000;
/** Save from wages: no vehicle -> bike, bike -> car, keeping a living-cost buffer. */
export function maybeBuyVehicle(actor: Actor, vehicles: Vehicle[], state?: WorldState): Vehicle | undefined {
  const owned = vehicles.filter(v => v.ownerId === actor.id);
  const kind = owned.length === 0 ? 'bike' : owned.some(v => v.kind === 'bike') && !owned.some(v => v.kind === 'car') ? 'car' : undefined;
  if (!kind) return undefined;
  const price = kind === 'bike' ? BIKE_PRICE : CAR_PRICE;
  if (actor.cash < price + 2000) return undefined;
  actor.cash -= price;
  const home = building(actor.home)?.door ?? { x: actor.x, y: actor.y }; const spot = state ? (chooseParkingSpot(state, actor.home, 'dealership') ?? chooseRoadsideStop(state, actor.home, 'dealership')) : undefined; const vehicle: Vehicle = { id: `owned-${actor.id}-${kind}`, kind, name: `${actor.name} ${kind}`, x: spot?.x ?? home.x, y: spot?.y ?? home.y, zone: 'town', color: 0x3366cc, facing: spot?.facing ?? 'down', fuel: 100, health: 100, ownerId: actor.id, occupants: [] };
  vehicles.push(vehicle); return vehicle;
}

export const DEALERSHIP_CARS=[{id:'hatch',name:'City Hatch',price:60000,speed:90,fuelUse:1},{id:'sedan',name:'Family Sedan',price:120000,speed:120,fuelUse:1.3},{id:'suv',name:'Road SUV',price:250000,speed:140,fuelUse:1.8},{id:'sports',name:'Sports Coupe',price:600000,speed:200,fuelUse:2.6},{id:'luxury',name:'Luxury GT',price:1200000,speed:240,fuelUse:3.2}];
