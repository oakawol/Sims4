import type { Actor, PatelRepairJob, Vehicle, WorldState } from '../shared/types';
import { building } from '../shared/world';
import {
  FUEL_LOW_PERCENT, PATEL_MOTORS_ID, PETROL_FORECOURT_BAYS, PETROL_PUMP_ID,
  REPAIR_LOW_PERCENT, petrolPricePerPercent,
} from '../shared/vehicle-service';
import { damageStateFor, vehicleRepairCost } from '../shared/vehicle-damage';
import { customerPatelRepair, patelRepairProgress } from '../shared/patel-repair';
import { genderedTemplate } from '../shared/gender-grammar';

export interface VehicleHudState {
  vehicle: Vehicle;
  fuel: number;
  condition: number;
  lowFuel: boolean;
  lowCondition: boolean;
  atPump: boolean;
  atGarage: boolean;
  /** Cost to fill the tank completely at today's petrol price. */
  fullTankCost: number;
  /** Cost to repair to 100% condition. */
  fullRepairCost: number;
  damageState: 'pristine' | 'dented' | 'wrecked';
  canRefuel: boolean;
  canRepair: boolean;
  /** Context prompt while stopped at the pump/garage, if any. */
  prompt?: string;
  promptAction?: 'refuel' | 'repair' | 'repairCancel';
  /** Active Patel Motors job for this player, if any. */
  repairJob?: PatelRepairJob;
  /** 0-100 while the mechanic is working, else 0. */
  repairProgress: number;
}

const clamp = (value: number) => Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
const rupees = (value: number) => `₹${value.toLocaleString('en-IN')}`;

/** True when the vehicle is in a forecourt lane (or the pump interior). */
export function vehicleAtPump(vehicle: Vehicle): boolean {
  if (vehicle.zone === PETROL_PUMP_ID) return true;
  if (vehicle.zone !== 'town') return false;
  return PETROL_FORECOURT_BAYS.some(bay => Math.hypot(vehicle.x - bay.x, vehicle.y - bay.y) <= 5.5);
}

/** True when the vehicle is beside the Patel Motors garage. */
export function vehicleAtGarage(vehicle: Vehicle): boolean {
  if (vehicle.zone === PATEL_MOTORS_ID) return true;
  if (vehicle.zone !== 'town') return false;
  const door = building(PATEL_MOTORS_ID)?.door;
  return !!door && Math.hypot(vehicle.x - door.x, vehicle.y - door.y) <= 7;
}

/**
 * Driving HUD data for the vehicle the player is currently driving.
 * Returns undefined on foot / as a taxi passenger, so the bars only
 * appear while driving.
 */
export function vehicleHud(state: WorldState, player: Actor): VehicleHudState | undefined {
  const repairJob = customerPatelRepair(state, player.id);
  if (!player.vehicle && !repairJob) return undefined;
  const vehicle = state.vehicles.find(v => v.id === (player.vehicle || repairJob?.vehicleId));
  if (!vehicle) return undefined;
  const fuel = clamp(vehicle.fuel);
  const condition = clamp(vehicle.health);
  const money = Math.max(0, player.cash) + Math.max(0, player.bank);
  const fullTankCost = Math.ceil((100 - fuel) * petrolPricePerPercent(state));
  const fullRepairCost = vehicleRepairCost(vehicle);
  const damageState = damageStateFor(condition);
  const atPump = vehicleAtPump(vehicle);
  const atGarage = vehicleAtGarage(vehicle);
  const canRefuel = atPump && fuel < 99.5 && money > 0;
  const canRepair = !repairJob && atGarage && condition < 99.5 && money >= fullRepairCost;
  let prompt: string | undefined;
  let promptAction: VehicleHudState['promptAction'];
  if (atPump) {
    if (fuel >= 99.5) prompt = `Tank full · ${vehicle.name}`;
    else if (money <= 0) prompt = `Refuel needs money · full tank ${rupees(fullTankCost)}`;
    else { prompt = `E · Refuel ${vehicle.name} · full tank ${rupees(fullTankCost)}`; promptAction = 'refuel'; }
  } else if (repairJob) {
    const mechanic = repairJob.mechanicId ? state.npcs[repairJob.mechanicId] : undefined;
    if (repairJob.status === 'queued') {
      prompt = mechanic || state.npcs && Object.values(state.npcs).some(n => n.job === 'Mechanic' && n.workplace === PATEL_MOTORS_ID)
        ? genderedTemplate(`Patel Motors queue · mechanic free hote hi bahar aayega/aayegi · E · Cancel`, mechanic?.gender || Object.values(state.npcs).find(n => n.job === 'Mechanic' && n.workplace === PATEL_MOTORS_ID)?.gender)
        : `Patel Motors queue · abhi mechanic available nahi · E · Cancel`;
      promptAction = 'repairCancel';
    } else if (repairJob.status === 'mechanic-coming') {
      prompt = genderedTemplate(`${mechanic?.name || 'Mechanic'} paana-hammer lekar bahar aa raha/rahi hai · E · Cancel`, mechanic?.gender);
      promptAction = 'repairCancel';
    } else if (repairJob.status === 'repairing') {
      const left = Math.max(0, Math.ceil((repairJob.completesAt ?? state.minutes) - state.minutes));
      prompt = `Thak-thuk 🔧 Repairing ${vehicle.name} · ${Math.round(patelRepairProgress(repairJob, state.minutes))}% · ${left} min bache`;
    }
  } else if (atGarage) {
    if (condition >= 99.5) prompt = `Condition perfect · ${vehicle.name}`;
    else if (money < fullRepairCost) prompt = `Full repair ${rupees(fullRepairCost)} · paise kam hain`;
    else { prompt = genderedTemplate(`E · Full Repair ${vehicle.name} (${damageState}, condition ${Math.round(condition)}%) · ${rupees(fullRepairCost)} · mechanic 20 min lega/legi`, Object.values(state.npcs).find(n => n.job === 'Mechanic' && n.workplace === PATEL_MOTORS_ID)?.gender); promptAction = 'repair'; }
  }
  return {
    vehicle, fuel, condition,
    lowFuel: fuel <= FUEL_LOW_PERCENT,
    lowCondition: condition <= REPAIR_LOW_PERCENT,
    atPump, atGarage, fullTankCost, fullRepairCost, damageState, canRefuel, canRepair,
    prompt, promptAction, repairJob, repairProgress: repairJob ? patelRepairProgress(repairJob, state.minutes) : 0,
  };
}
