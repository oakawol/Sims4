import type { Actor, WorldState, Vehicle } from './types';
import { building } from './world';
import { chooseParkingSpot } from './parking';
import { electionPetrolPrice } from './elections';
import { syncVehicleDamage, vehicleRepairCost } from './vehicle-damage';

/** NPCs refuel before fuel falls below 30%. */
export const FUEL_LOW_PERCENT = 30;
export const FUEL_REFUEL_TRIGGER = 32;
/** Dented is 25-65% and wrecked is <25% (vehicle-damage thresholds):
 *  anything at or below 65% is visibly damaged and must go for repair. */
export const REPAIR_LOW_PERCENT = 66;
export const FUEL_PRICE_PER_PERCENT = 2;
export const REPAIR_PRICE_PER_PERCENT = 5;
export const MECHANIC_CALLOUT_FEE = 300;
export const MECHANIC_FUEL_PERCENT = 50;
export const PETROL_PUMP_ID = 'petrol';
/** Drive lanes under the forecourt canopy, south of the pump office. */
export const PETROL_FORECOURT_BAYS = [
  { x: 194, y: 126.6 }, { x: 197.5, y: 126.6 }, { x: 201, y: 126.6 },
];
export const PATEL_MOTORS_ID = 'garage';
export const MECHANIC_CONTACT_ID = 'rohan';

export function needsRefuel(vehicle: Vehicle): boolean { return vehicle.fuel <= FUEL_REFUEL_TRIGGER; }
export function needsRepair(vehicle: Vehicle): boolean { return vehicle.health < REPAIR_LOW_PERCENT; }
export function fuelWarning(vehicle: Vehicle): string | undefined { return vehicle.fuel <= FUEL_LOW_PERCENT ? `Low fuel: ${Math.round(vehicle.fuel)}% — refuel soon` : undefined; }

/** Own bike/car first for trips long enough to drive; short trips are walked. */
export function chooseOwnVehicle(actor: Actor, vehicles: Vehicle[], distance: number): Vehicle | undefined {
  if (distance < 8) return undefined;
  // Dented/wrecked (<=65%) gaadi aam trip ke liye nahi: wo Patel Motors
  // jayegi, NPC paidal/taxi lega. Repair trip alag se vehicle chunti hai.
  return vehicles.find(v => v.ownerId === actor.id && v.fuel > FUEL_LOW_PERCENT && v.health > 65 && !(v.occupants||[]).length);
}

function charge(actor: Actor, amount: number): number { const paid = Math.min(actor.cash, Math.round(amount)); actor.cash -= paid; return paid; }

export function petrolAttendant(state: WorldState): Actor | undefined { const door = building(PETROL_PUMP_ID)?.door; const minute = state.minutes % 1440; return Object.values(state.npcs).find(a => a.job === 'Petrol pump attendant' && a.workplace === PETROL_PUMP_ID && minute >= (a.shift?.[0] ?? 0) && minute < (a.shift?.[1] ?? 1440) && (a.zone === PETROL_PUMP_ID || (a.zone === 'town' && door && Math.hypot(a.x - door.x, a.y - door.y) < 14))); }
export function petrolPricePerPercent(state: WorldState): number { return electionPetrolPrice(state, FUEL_PRICE_PER_PERCENT); }
/** The pump is open-air: a vehicle counts as at the pump only in a forecourt lane. */
export function vehicleAtPetrolPump(vehicle: Vehicle): boolean {
  return vehicle.zone === PETROL_PUMP_ID
    || (vehicle.zone === 'town' && PETROL_FORECOURT_BAYS.some(bay => Math.hypot(vehicle.x - bay.x, vehicle.y - bay.y) <= 5.5));
}
export function refuelAtPump(state: WorldState, actor: Actor, vehicle: Vehicle): number {
  const fuelPrice = petrolPricePerPercent(state);
  const atPump = vehicleAtPetrolPump(vehicle) && (actor.zone === PETROL_PUMP_ID || Math.hypot(actor.x - vehicle.x, actor.y - vehicle.y) < 5); if (!atPump) return 0;
  const affordable = Math.min(100 - vehicle.fuel, (actor.cash + actor.bank) / fuelPrice); if (affordable <= 0) return 0; const cost = Math.round(affordable * fuelPrice); const cashPaid = charge(actor, cost); if (cashPaid < cost) actor.bank -= cost - cashPaid;
  vehicle.fuel = Math.min(100, vehicle.fuel + affordable); const attendant = petrolAttendant(state); actor.activity = attendant ? 'Refuelled by petrol pump attendant ' + attendant.name : 'Refuelled at petrol pump (self-service)'; const day = Math.floor(state.minutes / 1440); const key = day + ':' + PETROL_PUMP_ID; state.businessRevenue ??= {}; state.businessRevenue[key] = (state.businessRevenue[key] || 0) + cost; const stock = state.stock?.[PETROL_PUMP_ID]; if (stock) stock.cash = (stock.cash || 0) + cost; state.ledger.push({ at: state.minutes, actor: actor.id, amount: -cost, reason: 'Petrol refuel' }); return cost;
}

export function repairAtPatelMotors(state: WorldState, actor: Actor, vehicle: Vehicle): number {
  const door = building(PATEL_MOTORS_ID)?.door; const atGarage = actor.zone === PATEL_MOTORS_ID || vehicle.zone === PATEL_MOTORS_ID || (vehicle.zone === 'town' && door && Math.hypot(vehicle.x - door.x, vehicle.y - door.y) < 14); if (!atGarage) return 0;
  const fullCost = vehicleRepairCost(vehicle); const affordable = Math.min(100 - vehicle.health, (actor.cash + actor.bank) / REPAIR_PRICE_PER_PERCENT); if (affordable <= 0 || fullCost <= 0) return 0; const cost = actor.cash + actor.bank >= fullCost ? fullCost : Math.round(affordable * REPAIR_PRICE_PER_PERCENT); const repaired = actor.cash + actor.bank >= fullCost ? 100 - vehicle.health : affordable; const cashPaid = charge(actor, cost); if (cashPaid < cost) actor.bank -= cost - cashPaid;
  vehicle.health = Math.min(100, vehicle.health + repaired); syncVehicleDamage(vehicle); actor.activity = 'Repairing vehicle at Patel Motors'; const day = Math.floor(state.minutes / 1440); const key = day + ':' + PATEL_MOTORS_ID; state.businessRevenue ??= {}; state.businessRevenue[key] = (state.businessRevenue[key] || 0) + cost; const stock = state.stock?.[PATEL_MOTORS_ID]; if (stock) stock.cash = (stock.cash || 0) + cost; state.ledger.push({ at: state.minutes, actor: actor.id, amount: -cost, reason: 'Garage repair' }); return cost;
}

/** Stranded owner calls the Patel Motors mechanic from phone contacts; mechanic fills fuel on the spot. */
export function callMechanicForFuel(state: WorldState, actor: Actor, vehicle: Vehicle): number {
  if (!actor.contacts.includes(MECHANIC_CONTACT_ID)) actor.contacts.push(MECHANIC_CONTACT_ID);
  const target = Math.max(vehicle.fuel, MECHANIC_FUEL_PERCENT);
  const cost = Math.round(MECHANIC_CALLOUT_FEE + (target - vehicle.fuel) * petrolPricePerPercent(state));
  // Emergency fuel is never partly free: cash first, then bank, and any
  // shortfall becomes the driver's debt. Patel Motors' till is credited
  // the full amount regardless of the till's current balance (a low till
  // used to mean the garage silently absorbed / minted the difference).
  const cashPaid = charge(actor, cost);
  const bankPaid = Math.min(Math.max(0, actor.bank), cost - cashPaid); actor.bank -= bankPaid;
  const shortfall = cost - cashPaid - bankPaid;
  if (shortfall > 0) actor.debt = (actor.debt || 0) + shortfall;
  const day = Math.floor(state.minutes / 1440); const key = day + ':' + PATEL_MOTORS_ID;
  state.businessRevenue ??= {}; state.businessRevenue[key] = (state.businessRevenue[key] || 0) + cost;
  const stock = state.stock?.[PATEL_MOTORS_ID]; if (stock) stock.cash = (stock.cash || 0) + cost;
  state.ledger.push({ at: state.minutes, actor: actor.id, amount: -cost, reason: shortfall > 0 ? 'Mechanic emergency fuel (part on debt)' : 'Mechanic emergency fuel' });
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
  const spot = state ? chooseParkingSpot(state, actor.home, 'dealership', 70) : undefined;
  if (state && !spot) return undefined; // no marked bay: never spawn on the road
  actor.cash -= price;
  const home = building(actor.home)?.door ?? { x: actor.x, y: actor.y }; const vehicle: Vehicle = { id: `owned-${actor.id}-${kind}`, kind, name: `${actor.name} ${kind}`, x: spot?.x ?? home.x, y: spot?.y ?? home.y, zone: 'town', color: 0x3366cc, facing: spot?.facing ?? 'down', fuel: 100, health: 100, ownerId: actor.id, occupants: [] };
  vehicles.push(vehicle); return vehicle;
}

export const DEALERSHIP_CARS=[{id:'hatch',name:'City Hatch',price:60000,speed:90,fuelUse:1},{id:'sedan',name:'Family Sedan',price:120000,speed:120,fuelUse:1.3},{id:'suv',name:'Road SUV',price:250000,speed:140,fuelUse:1.8},{id:'sports',name:'Sports Coupe',price:600000,speed:200,fuelUse:2.6},{id:'luxury',name:'Luxury GT',price:1200000,speed:240,fuelUse:3.2}];
