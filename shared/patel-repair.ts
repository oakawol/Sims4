import type { Actor, PatelRepairJob, Point, Vehicle, WorldState } from './types';
import { building } from './world';
import { onShift, shiftAt } from './work';
import { callMechanicForFuel, PATEL_MOTORS_ID } from './vehicle-service';
import { createCommunityAid } from './community-aid';
import { LOAN_MIN, takeLoan } from './loans';
import { genderedTemplate, gf, siblingAddress } from './gender-grammar';
import { repairVehicleFully, syncVehicleDamage, vehicleRepairCost } from './vehicle-damage';

/** Full repair haath se hota hai: mechanic bahar aakar 20 game-minute lagata hai. */
export const PATEL_REPAIR_MINUTES = 20;
/** NPC apni gaadi tab repair karwane lata hai jab condition isse kam ho.
 *  Dented = 25-65%, wrecked = <25%, isliye trigger 66 hai: dent dikhte hi
 *  gaadi Patel Motors jayegi, 50% tak fati hui chalti nahi rahegi. */
export const NPC_REPAIR_TRIGGER = 66;
const MAX_QUEUE = 6;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const hashId = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
const ACTIVE: PatelRepairJob['status'][] = ['queued', 'mechanic-coming', 'repairing'];

export interface PatelRepairHooks {
  goal: (actor: Actor, zone: string, point: Point, activity: string) => void;
  stop: (actorId: string) => void;
  say: (actorId: string, text: string) => void;
}

export function patelRepairJobs(state: WorldState): PatelRepairJob[] {
  state.patelRepairs ??= [];
  return state.patelRepairs;
}
export function activePatelRepair(state: WorldState, vehicleId: string): PatelRepairJob | undefined {
  return patelRepairJobs(state).find(job => job.vehicleId === vehicleId && ACTIVE.includes(job.status));
}
export function customerPatelRepair(state: WorldState, customerId: string): PatelRepairJob | undefined {
  return patelRepairJobs(state).find(job => job.customerId === customerId && ACTIVE.includes(job.status));
}
export function patelRepairProgress(job: PatelRepairJob, minutes: number): number {
  if (job.status === 'done') return 100;
  if (job.status !== 'repairing' || job.startedAt === undefined) return 0;
  return Math.max(0, Math.min(100, (minutes - job.startedAt) / PATEL_REPAIR_MINUTES * 100));
}
/** Dented ₹150, wrecked ₹500-800, halki scratch pro-rata (vehicle-damage). */
export function fullRepairCost(vehicle: Vehicle): number {
  return vehicleRepairCost(vehicle);
}

/**
 * Patel Motors exterior repair service.
 *
 * Player ya NPC "Full Repair" dabata hai to gaadi bahar wali bay/queue me
 * khadi ho jati hai. Repair tabhi shuru hota hai jab duty par koi mechanic
 * free ho — wo andar se bahar aata hai, paana (spanner) aur hammer se
 * thak-thuk karke pure 20 game-minute me condition 100% karta hai.
 * Mechanic busy/absent ho to job queue me rehta hai, instant repair kabhi nahi.
 */
export class PatelRepairService {
  constructor(private state: WorldState, private hooks: PatelRepairHooks) {}

  private actor(id?: string): Actor | undefined {
    return id ? this.state.players[id] || this.state.npcs[id] : undefined;
  }
  private vehicle(id: string): Vehicle | undefined {
    return this.state.vehicles.find(v => v.id === id);
  }
  private door(): Point {
    return building(PATEL_MOTORS_ID)!.door;
  }

  /** Duty par, garage par maujud aur kisi job me na phansa mechanic. */
  availableMechanics(): Actor[] {
    const door = this.door();
    return Object.values(this.state.npcs).filter(a =>
      a.job === 'Mechanic' && a.workplace === PATEL_MOTORS_ID
      && onShift(a, this.state.minutes)
      && (a.zone === PATEL_MOTORS_ID || (a.zone === 'town' && distance(a, door) <= 18))
      && !a.vehicle && !a.urgentNeed && a.needs.health > 25
      && a.jailUntil <= this.state.minutes && a.hospitalUntil <= this.state.minutes
      && !patelRepairJobs(this.state).some(job => job.mechanicId === a.id && ACTIVE.includes(job.status)));
  }

  request(customer: Actor, vehicle: Vehicle): string {
    const existing = activePatelRepair(this.state, vehicle.id) || customerPatelRepair(this.state, customer.id);
    if (existing) return this.statusText(existing);
    if (vehicle.health >= 99.5) return `${vehicle.name} ki condition already perfect hai.`;
    const door = this.door();
    if (vehicle.zone !== 'town' || distance(vehicle, door) > 9)
      return 'Gaadi Patel Motors ke bahar wali repair bay me lao, phir Full Repair dabao.';
    if (customer.zone !== 'town' || (customer.vehicle !== vehicle.id && distance(customer, vehicle) > 4.5))
      return 'Gaadi ke paas khade hokar Full Repair dabao.';
    if (vehicle.driver && vehicle.driver !== customer.id) return genderedTemplate('Ye gaadi abhi koi aur chala raha/rahi hai.', this.actor(vehicle.driver)?.gender);
    const cost = fullRepairCost(vehicle);
    if (customer.cash + customer.bank < cost)
      return `Full repair ke ₹${cost.toLocaleString('en-IN')} lagenge — paise kam hain.`;
    const jobs = patelRepairJobs(this.state);
    if (jobs.filter(job => ACTIVE.includes(job.status)).length >= MAX_QUEUE)
      return 'Patel Motors par abhi queue full hai, thodi der baad aao.';
    // Paisa pehle reserve: queue cancel ho to pura refund, repair ke beech
    // customer paise kharch karke bill nahi taal sakta.
    const paidCash = Math.min(Math.max(0, customer.cash), cost);
    const paidBank = cost - paidCash;
    customer.cash -= paidCash; customer.bank -= paidBank;
    const job: PatelRepairJob = {
      id: `patel-repair-${Math.floor(this.state.minutes)}-${vehicle.id}`,
      customerId: customer.id, vehicleId: vehicle.id, status: 'queued',
      createdAt: this.state.minutes, cost, paidCash, paidBank,
      startHealth: vehicle.health, bay: { x: vehicle.x, y: vehicle.y },
    };
    jobs.push(job);
    // Gaadi bay me park, customer bahar khada wait karega.
    if (customer.vehicle === vehicle.id) {
      delete customer.vehicle; delete vehicle.driver; delete vehicle.parkingTarget;
      customer.x = vehicle.x + 1.7; customer.y = vehicle.y + .6; customer.facing = 'left';
    }
    customer.activity = 'Waiting at Patel Motors for repair';
    this.assign();
    return this.statusText(job);
  }

  statusText(job: PatelRepairJob): string {
    const vehicle = this.vehicle(job.vehicleId);
    const name = vehicle?.name || 'Gaadi';
    if (job.status === 'queued') {
      const ahead = patelRepairJobs(this.state)
        .filter(other => ACTIVE.includes(other.status) && other.createdAt < job.createdAt).length;
      return this.availableMechanics().length
        ? genderedTemplate(`${name} Patel Motors queue me hai${ahead ? ` (${ahead} gaadi aage)` : ''}. Mechanic bahar aayega/aayegi, repair me ${PATEL_REPAIR_MINUTES} minute lagenge.`, this.availableMechanics()[0]?.gender)
        : `${name} Patel Motors queue me hai — abhi koi mechanic available nahi hai. Mechanic free hote hi bahar aakar repair shuru hogi (${PATEL_REPAIR_MINUTES} minute). E dabakar cancel kar ${gf(this.actor(job.customerId)?.gender,'sakte','sakti')} ho.`;
    }
    if (job.status === 'mechanic-coming') {
      const mechanic = this.actor(job.mechanicId);
      return genderedTemplate(`${mechanic?.name || 'Mechanic'} paana-hammer lekar bahar aa raha/rahi hai. ${name} ki full repair me ${PATEL_REPAIR_MINUTES} minute lagenge.`, mechanic?.gender);
    }
    if (job.status === 'repairing') {
      const left = Math.max(0, Math.ceil((job.completesAt ?? this.state.minutes) - this.state.minutes));
      return `Thak-thuk… ${name} repair ho rahi hai (${Math.round(patelRepairProgress(job, this.state.minutes))}%). ${left} minute bache hain.`;
    }
    if (job.status === 'done') return `${name} full repair ho gayi — condition 100%.`;
    return `${name} ki repair cancel ho gayi, paisa wapas mil gaya.`;
  }

  cancel(customer: Actor): string {
    const job = customerPatelRepair(this.state, customer.id);
    if (!job) return 'Patel Motors par tumhari koi repair queue me nahi hai.';
    if (job.status === 'repairing')
      return `Repair shuru ho chuki hai, thak-thuk chal rahi hai — ${Math.max(0, Math.ceil((job.completesAt ?? 0) - this.state.minutes))} minute me ho jayegi, cancel nahi hogi.`;
    job.status = 'cancelled'; job.finishedAt = this.state.minutes;
    customer.cash += job.paidCash; customer.bank += job.paidBank;
    const mechanic = this.actor(job.mechanicId);
    if (mechanic) { this.hooks.stop(mechanic.id); this.returnInside(mechanic); }
    delete job.mechanicId;
    customer.activity = 'Standing';
    return this.statusText(job);
  }

  /** Mechanic/customer is service ke kaam me hai — routine use kheench na le. */
  busy(actor: Actor): boolean {
    return patelRepairJobs(this.state).some(job => ACTIVE.includes(job.status)
      && (job.mechanicId === actor.id || job.customerId === actor.id));
  }

  private standPoint(job: PatelRepairJob): Point {
    return { x: job.bay.x - 1.5, y: job.bay.y + .4 };
  }
  /** Spread waiting customers along the footpath by queue position, so
   * they never pile onto one tile outside Patel Motors (crowd + label
   * overlap in the screenshot). */
  waitSpot(job: PatelRepairJob): Point {
    const door = this.door();
    const index = Math.max(0, patelRepairJobs(this.state)
      .filter(j => ACTIVE.includes(j.status)).findIndex(j => j.id === job.id));
    return { x: door.x - 6 + (index % 7) * 2, y: door.y + 2.6 + Math.floor(index / 7) * 1.6 };
  }

  private assign() {
    for (const job of patelRepairJobs(this.state)) {
      if (job.status !== 'queued') continue;
      const mechanic = this.availableMechanics()
        .sort((a, b) => distance(a, job.bay) - distance(b, job.bay))[0];
      if (!mechanic) return;
      job.mechanicId = mechanic.id;
      job.status = 'mechanic-coming';
      const vehicle = this.vehicle(job.vehicleId);
      this.hooks.goal(mechanic, 'town', this.standPoint(job),
        `Coming out to repair ${vehicle?.name || 'vehicle'} at Patel Motors`);
      const customer = this.actor(job.customerId);
      if (customer && this.state.players[customer.id]) this.hooks.say(customer.id, this.statusText(job));
    }
  }

  private returnInside(mechanic: Actor) {
    mechanic.activity = 'Returning inside Patel Motors';
    this.hooks.goal(mechanic, PATEL_MOTORS_ID, { x: 12, y: 9 }, 'Returning inside Patel Motors');
  }

  private start(job: PatelRepairJob, mechanic: Actor) {
    this.hooks.stop(mechanic.id);
    job.status = 'repairing';
    job.startedAt = this.state.minutes;
    job.completesAt = this.state.minutes + PATEL_REPAIR_MINUTES;
    job.lastSoundAt = this.state.minutes;
    const vehicle = this.vehicle(job.vehicleId);
    mechanic.zone = 'town';
    Object.assign(mechanic, this.standPoint(job));
    mechanic.facing = 'right';
    mechanic.activity = `Repairing ${vehicle?.name || 'vehicle'} · paana-hammer thak-thuk`;
    mechanic.speech = { text: 'Thak-thuk! 🔧', until: this.state.minutes + 3 };
    const customer = this.actor(job.customerId);
    if (customer) {
      customer.activity = 'Watching Patel Motors repair';
      if (this.state.players[customer.id]) this.hooks.say(customer.id, this.statusText(job));
    }
  }

  private finish(job: PatelRepairJob) {
    const vehicle = this.vehicle(job.vehicleId);
    const customer = this.actor(job.customerId);
    const mechanic = this.actor(job.mechanicId);
    job.status = 'done'; job.finishedAt = this.state.minutes;
    if (vehicle) repairVehicleFully(vehicle);
    // Revenue/tax hisaab completion par: business revenue me jata hai,
    // jahan se roz ka business tax Community Aid ko katata hai.
    const day = Math.floor(this.state.minutes / 1440);
    const key = `${day}:${PATEL_MOTORS_ID}`;
    this.state.businessRevenue ??= {};
    this.state.businessRevenue[key] = (this.state.businessRevenue[key] || 0) + job.cost;
    const stock = this.state.stock?.[PATEL_MOTORS_ID];
    if (stock) stock.cash = (stock.cash || 0) + job.cost;
    this.state.ledger.push({ at: this.state.minutes, actor: job.customerId, amount: -job.cost, reason: 'Patel Motors full repair' });
    if (customer) {
      customer.activity = 'Vehicle repaired at Patel Motors';
      if (this.state.players[customer.id])
        this.hooks.say(customer.id, `${vehicle?.name || 'Gaadi'} full repair ho gayi — condition 100%, ₹${job.cost.toLocaleString('en-IN')} lage.`);
    }
    if (mechanic) {
      mechanic.speech = { text: `Ho gaya ${siblingAddress(customer?.gender)}! 👍`, until: this.state.minutes + 3 };
      this.returnInside(mechanic);
    }
  }

  tick(_gm: number) {
    const jobs = patelRepairJobs(this.state);
    // Purane done/cancelled jobs saaf, state halka rahe.
    this.state.patelRepairs = jobs.filter(job =>
      ACTIVE.includes(job.status) || this.state.minutes - (job.finishedAt ?? job.createdAt) < 1440);
    this.assign();
    for (const job of [...this.state.patelRepairs]) {
      const vehicle = this.vehicle(job.vehicleId);
      const customer = this.actor(job.customerId);
      if (!vehicle || !customer) { job.status = 'cancelled'; job.finishedAt = this.state.minutes; continue; }
      // Gaadi bay me locked rahegi jab tak job active hai.
      vehicle.x = job.bay.x; vehicle.y = job.bay.y; vehicle.zone = 'town';
      if (vehicle.driver && vehicle.driver !== job.mechanicId) delete vehicle.driver;
      if (job.status === 'queued') {
        if (this.state.npcs[customer.id]) {
          customer.activity = 'Waiting at Patel Motors for repair';
          const spot = this.waitSpot(job);
          if (!customer.target && distance(customer, spot) > 1.2)
            this.hooks.goal(customer, 'town', spot, 'Waiting at Patel Motors for repair');
        }
        continue;
      }
      const mechanic = this.actor(job.mechanicId);
      if (!mechanic) { job.status = 'queued'; delete job.mechanicId; continue; }
      if (job.status === 'mechanic-coming') {
        // Shift khatam / mechanic gayab: job wapas queue me, dusra mechanic lega.
        if (!onShift(mechanic, this.state.minutes) || mechanic.jailUntil > this.state.minutes
          || mechanic.hospitalUntil > this.state.minutes) {
          job.status = 'queued'; delete job.mechanicId; this.hooks.stop(mechanic.id); continue;
        }
        if (mechanic.zone === 'town' && distance(mechanic, this.standPoint(job)) <= 1.7) this.start(job, mechanic);
        else if (!mechanic.target) this.hooks.goal(mechanic, 'town', this.standPoint(job),
          `Coming out to repair ${vehicle.name} at Patel Motors`);
        continue;
      }
      if (job.status === 'repairing') {
        // Mechanic gaadi ke paas khada paana-hammer chalata rahega.
        mechanic.zone = 'town';
        Object.assign(mechanic, this.standPoint(job));
        mechanic.facing = 'right';
        mechanic.activity = `Repairing ${vehicle.name} · paana-hammer thak-thuk`;
        const progress = patelRepairProgress(job, this.state.minutes) / 100;
        vehicle.health = Math.min(100, job.startHealth + (100 - job.startHealth) * progress); syncVehicleDamage(vehicle);
        if (this.state.minutes - (job.lastSoundAt ?? 0) >= 4) {
          job.lastSoundAt = this.state.minutes;
          mechanic.speech = { text: 'Thak-thuk! 🔧', until: this.state.minutes + 3 };
        }
        if (this.state.npcs[customer.id]) customer.activity = 'Watching Patel Motors repair';
        if (this.state.minutes >= (job.completesAt ?? Infinity)) this.finish(job);
      }
    }
    this.assign();
  }

  /**
   * Repair ka paisa pakka karo, warna gareeb NPC fati gaadi chalata rahega.
   * Company/taxi gaadi ka bill employer deta hai. Apni gaadi par pehle bank
   * loan (salary ho to), warna Community Aid advance jo actor ke debt me
   * judta hai. Advance earmarked hai: ek vehicle ke liye ek hi baar milega.
   */
  private financeRepair(actor: Actor, vehicle: Vehicle): void {
    const cost = fullRepairCost(vehicle);
    if (cost <= 0 || actor.cash + actor.bank >= cost) return;
    if (actor.repairAdvance?.vehicleId === vehicle.id) return;
    const shortfall = cost - Math.max(0, actor.cash + actor.bank);
    const day = Math.floor(this.state.minutes / 1440);
    if (vehicle.companyId) {
      const stockId = vehicle.companyId === 'taxi' ? PATEL_MOTORS_ID : vehicle.companyId;
      const stock = this.state.stock?.[stockId];
      const fromStock = Math.min(shortfall, Math.max(0, stock?.cash ?? 0));
      if (stock) stock.cash = (stock.cash ?? 0) - fromStock;
      actor.bank += shortfall;
      actor.repairAdvance = { vehicleId: vehicle.id, amount: shortfall, at: this.state.minutes, source: stockId };
      this.state.ledger.push({ at: this.state.minutes, actor: actor.id, amount: shortfall, reason: `Employer repair advance (${stockId})` });
      if (fromStock < shortfall) {
        const aid = this.state.communityAid ??= createCommunityAid();
        aid.balance -= shortfall - fromStock;
        (aid.ledger ??= []).push({ day, source: 'community-aid', destination: actor.id, amount: shortfall - fromStock, reason: 'Vehicle repair advance (employer shortfall)' });
      }
      return;
    }
    // Salary wala NPC pehle asal bank loan lega (EMI/credit score ke saath).
    const before = actor.bank;
    takeLoan(this.state, actor, Math.max(LOAN_MIN, shortfall), 7,
      { transaction: () => {}, say: () => {} });
    if (actor.bank - before >= shortfall) {
      actor.repairAdvance = { vehicleId: vehicle.id, amount: shortfall, at: this.state.minutes, source: 'bank-loan' };
      return;
    }
    // Loan na mile (unemployed / bura score): Community Aid advance, debt me.
    const aid = this.state.communityAid ??= createCommunityAid();
    aid.balance -= shortfall;
    (aid.ledger ??= []).push({ day, source: 'community-aid', destination: actor.id, amount: shortfall, reason: 'Vehicle repair advance' });
    actor.bank += shortfall;
    actor.debt = (actor.debt ?? 0) + shortfall;
    actor.repairAdvance = { vehicleId: vehicle.id, amount: shortfall, at: this.state.minutes, source: 'community-aid' };
    this.state.ledger.push({ at: this.state.minutes, actor: actor.id, amount: shortfall, reason: 'Community Aid vehicle repair advance (debt)' });
  }

  /**
   * NPC dented (<=65%) ya wrecked (<25%) gaadi turant Patel Motors lata hai:
   * apni, taxi, assigned company (police/ambulance/delivery) — jo bhi wo
   * chala raha/rahi hai. Wrecked duty/neend se upar hai; dented gaadi chala
   * raha ho to trip beech me chhod kar garage jayega. Paisa na ho to
   * loan/Community Aid/employer advance (financeRepair) — gaadi kabhi
   * hamesha ke liye fati hui nahi chalegi.
   */
  initiate(actor: Actor, opts: { activeShift: boolean; restWindow: boolean }): boolean {
    if (this.busy(actor) || actor.vehicle && activePatelRepair(this.state, actor.vehicle)) return true;
    const vehicle = this.state.vehicles
      .filter(v => v.zone === 'town' && v.health < NPC_REPAIR_TRIGGER && !v.theftCaseId
        && (!v.driver || v.driver === actor.id)
        && ((v.ownerId === actor.id && !v.companyId)
          || v.assignedTo === actor.id
          || (actor.job === 'Taxi driver' && v.companyId === 'taxi')
          || v.driver === actor.id))
      .sort((a, b) => (b.driver === actor.id ? 1 : 0) - (a.driver === actor.id ? 1 : 0)
        || a.health - b.health)[0];
    if (!vehicle) return false;
    if (actor.jailUntil > this.state.minutes || actor.hospitalUntil > this.state.minutes
      || actor.needs.health <= 25 || actor.urgentNeed) return false;
    const wrecked = vehicle.health < 25;
    const driving = vehicle.driver === actor.id && actor.vehicle === vehicle.id;
    // Duty/neend sirf parked dented gaadi ko taal sakti hai; wrecked ya
    // chalti hui dented gaadi turant garage jayegi.
    if (!wrecked && !driving) {
      if (opts.restWindow) return false;
      if (opts.activeShift && actor.job !== 'Taxi driver') return false;
      const shift = shiftAt(actor, this.state.minutes);
      if (!opts.activeShift && shift && shift.start - this.state.minutes < 75) return false;
    }
    this.financeRepair(actor, vehicle);
    // Petrol khatam + damage: pehle mechanic se fuel, phir khud drive karke.
    if (vehicle.fuel <= 0) {
      if (actor.zone === 'town' && distance(actor, vehicle) <= 4.5) {
        callMechanicForFuel(this.state, actor, vehicle);
      } else if (actor.zone === 'town' || actor.zone === actor.home || actor.zone === actor.workplace) {
        this.hooks.goal(actor, 'town', { x: vehicle.x, y: vehicle.y },
          'Taking vehicle to Patel Motors for repair');
        return true;
      } else return false;
    }
    // Gaadi pehle se garage ke bahar hai: seedha queue me lag jao. Queue
    // full ho to bhi wahi ruko — dusri trip par fati gaadi nahi jayegi.
    // Garage lot bays sit up to ~15 tiles from the door; a vehicle parked
    // in the lot is already at Patel Motors and queues directly.
    if (distance(vehicle, this.door()) <= 16) {
      if (actor.zone === 'town' && (actor.vehicle === vehicle.id || distance(actor, vehicle) <= 4.5)) {
        const active = patelRepairJobs(this.state).filter(job => ACTIVE.includes(job.status)).length;
        if (active >= MAX_QUEUE) {
          actor.activity = 'Waiting for Patel Motors repair queue';
          return true;
        }
        this.request(actor, vehicle);
        return true;
      }
      if (actor.zone === 'town' || actor.zone === actor.home || actor.zone === actor.workplace) {
        this.hooks.goal(actor, 'town', { x: vehicle.x, y: vehicle.y },
          'Taking vehicle to Patel Motors for repair');
        return true;
      }
      return false;
    }
    if (actor.zone !== 'town' && actor.zone !== actor.home && actor.zone !== actor.workplace) return false;
    this.hooks.goal(actor, 'town', { x: this.door().x - 6 + (hashId(actor.id) % 7) * 2, y: this.door().y + 1.5 }, 'Taking vehicle to Patel Motors for repair');
    return true;
  }
}
