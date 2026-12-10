import type { Actor, AccidentScene, Point, Vehicle, WorldState } from './types';
import { building } from './world';
import { isOpen, isRoadPoint, standAt } from './pathfinding';
import { onShift } from './work';
import { PATEL_MOTORS_ID } from './vehicle-service';
import { damageStateFor, repairVehicleFully, syncVehicleDamage, vehicleRepairCost } from './vehicle-damage';
import { fixSelfGender } from './gender-grammar';

/** Accident ke baad Patel mechanic auto-call: driver footpath par behes,
 *  mechanic fatafat aakar on-spot thak-thuk repair, phir sab resume.
 *  Scene kabhi road hamesha block nahi karta — hard timeout par release. */
export const ACCIDENT_TIMEOUT_MINUTES = 90;
export const ACCIDENT_RESPONSIBLE_SHARE = 0.7; // baki 30% insurance
/** Raat ka collision (22:00-06:00): Patel Motors worker neend se uth kar
 *  repair/clear karne aata hai, aur dono involved driver normal repair
 *  charge ka 2x dete hain. Din me normal 70/30 insurance rule. */
export const NIGHT_ACCIDENT_MULTIPLIER = 2;
export function isNightAccident(minutes: number): boolean {
  const t = ((minutes % 1440) + 1440) % 1440;
  return t >= 1320 || t < 360;
}
const ARGUE_LINES: [string, string][] = [
  ['Oyee! Tune meri gaadi tod di!', 'Maine? Tum hi bina dekhe ghus gaye!'],
  ['Dekh ke chalana chahiye tha na!', 'Horn mara tha maine, suna nahi kya?'],
  ['Ab repair ka kharcha kaun dega?', 'Insurance hai mera, Patel wale ko bula liya hai.'],
  ['Meri gaadi ka dent dekh zara!', 'Thak-thuk me theek ho jayegi, chill karo.'],
  ['Police ko bulau kya?', 'Arre behes band karo, mechanic aa raha hai.'],
];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export interface AccidentHooks {
  goal: (actor: Actor, zone: string, point: Point, activity: string) => void;
  stop: (actorId: string) => void;
  say: (actorId: string, text: string) => void;
  /** Cash -> bank -> debt, ledger + Patel revenue. */
  charge: (actor: Actor, amount: number, reason: string) => void;
  /** Wanted/injury ho to police officer scene par bhejo. */
  police: (scene: AccidentScene) => string | undefined;
}

export function accidentScenes(state: WorldState): AccidentScene[] {
  state.accidents ??= [];
  return state.accidents;
}
export function activeAccidentForVehicle(state: WorldState, vehicleId: string): AccidentScene | undefined {
  return accidentScenes(state).find(s => s.phase !== 'done' && s.phase !== 'timeout' && s.vehicleIds.includes(vehicleId));
}

export class AccidentSceneService {
  constructor(private state: WorldState, private hooks: AccidentHooks) {}
  private actor(id?: string): Actor | undefined { return id ? this.state.players[id] || this.state.npcs[id] : undefined; }
  private vehicle(id: string): Vehicle | undefined { return this.state.vehicles.find(v => v.id === id); }

  busy(actor: Actor): boolean {
    return accidentScenes(this.state).some(s => s.phase !== 'done' && s.phase !== 'timeout'
      && (s.driverIds.includes(actor.id) || s.mechanicId === actor.id || s.policeId === actor.id));
  }

  /** Footpath point: road ke bagal me open, non-road jagah. */
  private footpathPoint(centre: Point, slot: number): Point {
    const candidates: Point[] = [];
    for (const r of [2.6, 3.4, 4.2, 5.2]) for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + slot * 0.55;
      candidates.push({ x: centre.x + Math.cos(a) * r, y: centre.y + Math.sin(a) * r });
    }
    const good = candidates.filter(p => isOpen('town', p.x, p.y) && !isRoadPoint(p))
      .sort((a, b) => distance(a, centre) - distance(b, centre));
    return good[slot % Math.max(1, good.length)] || standAt('town', { x: centre.x + 2.5, y: centre.y + 1 }, undefined);
  }

  private pickMechanic(exclude: string[]): Actor | undefined {
    const door = building(PATEL_MOTORS_ID)?.door || { x: 0, y: 0 };
    const busyIds = new Set(accidentScenes(this.state).filter(s => s.phase !== 'done' && s.phase !== 'timeout').map(s => s.mechanicId));
    // Raat ko bhi mechanic milega: on-shift pehle, warna soya hua Patel
    // worker jagaya jayega (assignMechanic). Din me bhi yahi order hai.
    return Object.values(this.state.npcs)
      .filter(a => a.job === 'Mechanic' && a.workplace === PATEL_MOTORS_ID && !exclude.includes(a.id)
        && !busyIds.has(a.id) && a.needs.health > 25 && a.jailUntil <= this.state.minutes
        && a.hospitalUntil <= this.state.minutes && !a.urgentNeed)
      .sort((a, b) => (onShift(b, this.state.minutes) ? 1 : 0) - (onShift(a, this.state.minutes) ? 1 : 0)
        || (a.activity === 'Sleeping' ? 1 : 0) - (b.activity === 'Sleeping' ? 1 : 0)
        || distance(a, door) - distance(b, door))[0];
  }

  /**
   * Takkar ke baad scene shuru. Sirf dented/wrecked par; dono gaadi/driver
   * mile to behes, akeli gaadi (deewar) par bhi mechanic call.
   */
  start(responsible: Actor, vehicle: Vehicle, otherVehicle?: Vehicle): AccidentScene | undefined {
    if (vehicle.zone !== 'town') return undefined;
    const vehicles = [vehicle, ...(otherVehicle && otherVehicle.id !== vehicle.id ? [otherVehicle] : [])]
      .filter(v => damageStateFor(v.health) !== 'pristine' || v === otherVehicle);
    if (!vehicles.some(v => damageStateFor(v.health) !== 'pristine')) return undefined;
    if (vehicles.some(v => activeAccidentForVehicle(this.state, v.id))) return undefined;
    if (responsible.needs.health <= 25 || responsible.jailUntil > this.state.minutes || responsible.hospitalUntil > this.state.minutes) return undefined;
    const drivers: Actor[] = [];
    for (const v of vehicles) {
      const d = this.actor(v.driver) || (v === vehicle ? responsible : undefined);
      if (d && !drivers.includes(d) && d.needs.health > 25 && d.jailUntil <= this.state.minutes && d.hospitalUntil <= this.state.minutes) drivers.push(d);
    }
    if (!drivers.length) return undefined;
    const centre = { x: vehicles.reduce((s, v) => s + v.x, 0) / vehicles.length, y: vehicles.reduce((s, v) => s + v.y, 0) / vehicles.length };
    const costs: Record<string, number> = {};
    for (const v of vehicles) costs[v.id] = vehicleRepairCost(v);
    const scene: AccidentScene = {
      id: `accident-${Math.floor(this.state.minutes)}-${vehicle.id}`,
      vehicleIds: vehicles.map(v => v.id), driverIds: drivers.map(d => d.id),
      responsibleId: responsible.id, x: centre.x, y: centre.y,
      phase: 'arguing', createdAt: this.state.minutes,
      expiresAt: this.state.minutes + ACCIDENT_TIMEOUT_MINUTES,
      costs, standPoints: {}, argueStep: 0, nextArgueAt: this.state.minutes,
      nightCall: isNightAccident(this.state.minutes),
    };
    // Driver gaadi se bahar, footpath par khade hokar behes.
    drivers.forEach((d, i) => {
      const spot = this.footpathPoint(centre, i);
      scene.standPoints[d.id] = spot;
      const own = vehicles.find(v => v.driver === d.id);
      if (own) { delete own.driver; delete own.parkingTarget; }
      delete d.vehicle; delete d.ridingVehicleId;
      d.zone = 'town';
      d.activity = drivers.length > 1 ? 'Accident ke baad footpath par behes' : 'Accident ke baad mechanic ka intezaar';
      this.hooks.stop(d.id);
      if (this.state.npcs[d.id]) this.hooks.goal(d, 'town', spot, d.activity);
      else { d.x = spot.x; d.y = spot.y; }
    });
    for (const v of vehicles) { delete v.driver; delete v.parkingTarget; }
    accidentScenes(this.state).push(scene);
    // Patel Motors auto-call.
    const mechanic = this.pickMechanic(drivers.map(d => d.id));
    if (mechanic) this.assignMechanic(scene, mechanic);
    // Wanted/injury par police.
    const injured = drivers.some(d => d.needs.health < 60);
    if (responsible.wanted > 0 || injured) scene.policeId = this.hooks.police(scene);
    const total = Object.values(costs).reduce((s, c) => s + c, 0);
    for (const d of drivers) if (this.state.players[d.id])
      this.hooks.say(d.id, scene.nightCall
        ? `💥 Raat ka accident! Patel Motors worker neend se uth kar aa raha hai${mechanic ? ` (${mechanic.name})` : ''}. Night charge: normal repair ₹${total.toLocaleString('en-IN')} ka ${NIGHT_ACCIDENT_MULTIPLIER}x — dono driver apni gaadi ka 2x denge.`
        : `💥 Accident! Patel Motors ko auto-call lag gaya hai${mechanic ? ` — ${mechanic.name} fatafat aa raha/rahi hai` : ''}. Repair ~₹${total.toLocaleString('en-IN')}, zimmedaar ${Math.round(ACCIDENT_RESPONSIBLE_SHARE * 100)}% dega, baki insurance.`);
    this.argue(scene, true);
    return scene;
  }

  private assignMechanic(scene: AccidentScene, mechanic: Actor) {
    scene.mechanicId = mechanic.id;
    scene.phase = 'mechanic-coming';
    const wasSleeping = mechanic.activity === 'Sleeping';
    if (wasSleeping) {
      // Neend se jagaya gaya Patel worker: bed chhod kar spot par aayega.
      mechanic.activity = 'Awake · night accident call';
      mechanic.needs.energy = Math.max(10, mechanic.needs.energy - 5);
      delete mechanic.sleepBedId;
    }
    mechanic.speech = { text: wasSleeping && scene.nightCall
      ? 'Raat ko jaga diya! Patel Motors night call — aa raha hoon! 🔧'
      : 'Patel Motors call! Accident spot par aa raha hoon! 🔧', until: this.state.minutes + 3 };
    mechanic.speech.text = fixSelfGender(mechanic.speech.text, mechanic.gender);
    this.hooks.stop(mechanic.id);
    // 'Taking vehicle to Patel Motors' prefix journeyVehicle ko gaadi uthane
    // deta hai jab mechanic ke paas apni/company gaadi ho; warna paidal.
    this.hooks.goal(mechanic, 'town', { x: scene.x + 1.6, y: scene.y + .8 },
      'Taking vehicle to Patel Motors · accident call repair');
  }

  private argue(scene: AccidentScene, force = false) {
    if (this.state.minutes < scene.nextArgueAt && !force) return;
    scene.nextArgueAt = this.state.minutes + 2;
    const drivers = scene.driverIds.map(id => this.actor(id)).filter(Boolean) as Actor[];
    if (!drivers.length) return;
    const [a, b] = ARGUE_LINES[scene.argueStep % ARGUE_LINES.length];
    scene.argueStep++;
    if (drivers.length === 1) {
      drivers[0].speech = { text: scene.phase === 'repairing' ? 'Thak-thuk jaldi karo bhaiya!' : 'Arre meri gaadi! Patel wale kab aayenge?', until: this.state.minutes + 2 };
      return;
    }
    // Alternating bubbles: ek bolta hai, dusra jawab deta hai.
    const first = drivers[(scene.argueStep - 1) % 2], second = drivers[scene.argueStep % 2];
    first.speech = { text: a, until: this.state.minutes + 2 };
    second.speech = { text: b, until: this.state.minutes + 2 };
    for (const d of drivers) {
      const other = drivers.find(o => o.id !== d.id)!;
      d.facing = Math.abs(other.x - d.x) > Math.abs(other.y - d.y) ? (other.x > d.x ? 'right' : 'left') : (other.y > d.y ? 'down' : 'up');
      if (this.state.npcs[d.id]) d.activity = scene.phase === 'repairing' ? 'Mechanic ko repair karte dekh rahe hain' : 'Accident ke baad footpath par behes';
    }
  }

  private charge(scene: AccidentScene) {
    if (scene.paid) return;
    scene.paid = true;
    const total = Object.values(scene.costs).reduce((s, c) => s + c, 0);
    let collected = 0;
    scene.charges = {};
    if (scene.nightCall) {
      // Raat: dono involved driver apni gaadi ke normal repair ka 2x
      // dete hain (akela driver ho to poora 2x). Breakdown ledger + say.
      const drivers = scene.driverIds.map(id => this.actor(id)).filter(Boolean) as Actor[];
      const perDriver = new Map<string, number>();
      for (const vid of scene.vehicleIds) {
        const vehicle = this.vehicle(vid);
        const owner = drivers.find(d => scene.standPoints[d.id] && vehicle && (vehicle.ownerId === d.id))
          || drivers[scene.vehicleIds.indexOf(vid)] || drivers[0];
        if (owner) perDriver.set(owner.id, (perDriver.get(owner.id) || 0) + (scene.costs[vid] || 0));
      }
      if (!perDriver.size && drivers.length) perDriver.set(drivers[0].id, total);
      const lines: string[] = [];
      for (const [driverId, normal] of perDriver) {
        const driver = this.actor(driverId)!;
        const amount = Math.round(normal * NIGHT_ACCIDENT_MULTIPLIER);
        scene.charges[driverId] = amount;
        collected += amount;
        lines.push(`${driver.name}: normal ₹${normal.toLocaleString('en-IN')} × ${NIGHT_ACCIDENT_MULTIPLIER} night = ₹${amount.toLocaleString('en-IN')}`);
        if (amount > 0) this.hooks.charge(driver, amount,
          `Night accident repair 2x (Patel Motors night call: normal ₹${normal.toLocaleString('en-IN')} × ${NIGHT_ACCIDENT_MULTIPLIER} = ₹${amount.toLocaleString('en-IN')})`);
      }
      scene.chargeBreakdown = `🌙 Night charge breakdown — ${lines.join(' · ')} · Patel Motors total ₹${collected.toLocaleString('en-IN')}`;
      for (const d of drivers) this.hooks.say(d.id, scene.chargeBreakdown);
    } else {
      const responsible = this.actor(scene.responsibleId);
      const share = Math.round(total * ACCIDENT_RESPONSIBLE_SHARE);
      if (responsible && share > 0) {
        scene.charges[responsible.id] = share;
        this.hooks.charge(responsible, share,
          `Accident repair (Patel Motors on-spot, insurance ne ₹${(total - share).toLocaleString('en-IN')} diye)`);
      }
      scene.chargeBreakdown = `Repair ₹${total.toLocaleString('en-IN')} · zimmedaar 70% ₹${share.toLocaleString('en-IN')} · insurance 30% ₹${(total - share).toLocaleString('en-IN')}`;
      collected = total;
    }
    // Patel ko pura paisa milta hai.
    const stock = this.state.stock?.[PATEL_MOTORS_ID];
    if (stock) stock.cash = (stock.cash || 0) + collected;
    const day = Math.floor(this.state.minutes / 1440);
    this.state.businessRevenue ??= {};
    const key = `${day}:${PATEL_MOTORS_ID}`;
    this.state.businessRevenue[key] = (this.state.businessRevenue[key] || 0) + collected;
  }

  private finish(scene: AccidentScene, timedOut = false) {
    scene.phase = timedOut ? 'timeout' : 'done';
    scene.finishedAt = this.state.minutes;
    for (const id of [...scene.driverIds, scene.mechanicId, scene.policeId]) {
      if (!id) continue;
      const a = this.actor(id);
      this.hooks.stop(id);
      if (a && this.state.npcs[id]) a.activity = 'Standing';
      if (a && this.state.players[id]) this.hooks.say(id, timedOut
        ? 'Accident scene khatm — gaadi le ja sakte ho, Patel Motors se repair karwa lena.'
        : '✅ Gaadi on-spot repair ho gayi! Ab ja sakte ho.');
    }
    const mechanic = this.actor(scene.mechanicId);
    if (mechanic && !timedOut) mechanic.speech = { text: 'Ho gaya! Gaadi ekdum first-class! 👍', until: this.state.minutes + 3 };
  }

  tick(_gm: number) {
    const scenes = accidentScenes(this.state);
    this.state.accidents = scenes.filter(s => (s.phase !== 'done' && s.phase !== 'timeout')
      || this.state.minutes - (s.finishedAt ?? s.createdAt) < 720);
    for (const scene of [...this.state.accidents]) {
      if (scene.phase === 'done' || scene.phase === 'timeout') continue;
      if (this.state.minutes >= scene.expiresAt) { this.finish(scene, true); continue; }
      const drivers = scene.driverIds.map(id => this.actor(id)).filter(Boolean) as Actor[];
      // Driver hospital/jail chala gaya to scene band, road block nahi.
      if (!drivers.length || drivers.every(d => d.hospitalUntil > this.state.minutes || d.jailUntil > this.state.minutes)) { this.finish(scene, true); continue; }
      // Gaadiyan scene par ruki rahengi jab tak repair/timeout na ho.
      for (const vid of scene.vehicleIds) { const v = this.vehicle(vid); if (v && v.driver && !scene.driverIds.includes(v.driver)) delete v.driver; }
      // NPC driver footpath par hi rahe (routine kheench na le: busy() guard).
      for (const d of drivers) if (this.state.npcs[d.id] && !d.vehicle) {
        const spot = scene.standPoints[d.id];
        if (spot && distance(d, spot) > 1.2 && !d.target) this.hooks.goal(d, 'town', spot, d.activity);
      }
      this.argue(scene);
      let mechanic = this.actor(scene.mechanicId);
      if (!mechanic || mechanic.jailUntil > this.state.minutes || mechanic.hospitalUntil > this.state.minutes) {
        delete scene.mechanicId; mechanic = undefined;
        const next = this.pickMechanic(scene.driverIds);
        if (next) { this.assignMechanic(scene, next); mechanic = next; }
        else scene.phase = 'arguing';
      }
      if (!mechanic) continue;
      if (scene.phase === 'arguing') scene.phase = 'mechanic-coming';
      if (scene.phase === 'mechanic-coming') {
        if (mechanic.zone === 'town' && distance(mechanic, scene) <= 2.6) {
          if (mechanic.vehicle) { const mv = this.vehicle(mechanic.vehicle); if (mv?.driver === mechanic.id) delete mv.driver; delete mechanic.vehicle; }
          this.hooks.stop(mechanic.id);
          this.charge(scene);
          scene.phase = 'repairing';
          mechanic.speech = { text: 'Aa gaya! Thak-thuk shuru! 🔧', until: this.state.minutes + 3 };
          mechanic.speech.text = fixSelfGender(mechanic.speech.text, mechanic.gender);
        } else if (!mechanic.target) {
          this.hooks.goal(mechanic, 'town', { x: scene.x + 1.6, y: scene.y + .8 },
            'Taking vehicle to Patel Motors · accident call repair');
        }
        continue;
      }
      if (scene.phase === 'repairing') {
        // Ek-ek gaadi sequential repair.
        if (!scene.repairVehicleId) {
          const next = scene.vehicleIds.map(id => this.vehicle(id)).find(v => v && v.health < 99.5);
          if (!next) { this.finish(scene); continue; }
          scene.repairVehicleId = next.id;
          scene.repairStartHealth = next.health;
          scene.repairStartedAt = this.state.minutes;
          scene.repairUntil = this.state.minutes + (damageStateFor(next.health) === 'wrecked' ? 15 : 8);
        }
        const v = this.vehicle(scene.repairVehicleId)!;
        mechanic.zone = 'town';
        const spot = standAt('town', { x: v.x - 1.5, y: v.y + .4 });
        mechanic.x = spot.x; mechanic.y = spot.y; mechanic.facing = 'right';
        mechanic.activity = `Accident repair · ${v.name} thak-thuk`;
        const span = Math.max(1, (scene.repairUntil ?? this.state.minutes) - (scene.repairStartedAt ?? this.state.minutes));
        const progress = Math.max(0, Math.min(1, (this.state.minutes - (scene.repairStartedAt ?? this.state.minutes)) / span));
        v.health = Math.min(100, (scene.repairStartHealth ?? v.health) + (100 - (scene.repairStartHealth ?? v.health)) * progress);
        syncVehicleDamage(v);
        if (this.state.minutes - (scene.lastSoundAt ?? 0) >= 2) {
          scene.lastSoundAt = this.state.minutes;
          mechanic.speech = { text: 'Thak-thuk! 🔧', until: this.state.minutes + 2 };
          v.lastImpactAt = this.state.minutes; // client sparks
        }
        if (this.state.minutes >= (scene.repairUntil ?? Infinity)) {
          repairVehicleFully(v);
          delete scene.repairVehicleId; delete scene.repairUntil; delete scene.repairStartedAt;
        }
      }
    }
  }
}
