import type { Actor, Incident, Point, Vehicle, WorldState } from './types';
import type { GangId } from './gang-world';
import { building } from './world';
import { isProtectedFromGangDeath, processNpcDeath, publishGangDeathNews } from './npc-death';
import { isMinor } from './education';

/** Rare fatality chance on a critical gang hit; ~88% are hospital rescues. */
export const GANG_FATALITY_CHANCE = 0.12;

export type GangCrimeKind = 'attempted_murder' | 'murder' | 'robbery' | 'theft' | 'vandalism';
export interface GangCrimeState { nextAt: number; lastKind?: GangCrimeKind; lastAt?: number; total: number }
export interface GangCrimeHooks {
  goal(actor: Actor, zone: string, point: Point, activity: string): void;
  stop(id: string): void;
  crime(actor: Actor, kind: string, targetId?: string): boolean;
  news(title: string, body: string, suspect?: string): void;
  heat(gang: GangId, amount: number): void;
  say?(id: string, text: string): void;
}
const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 9)}`;
const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const gangOf = (a?: Actor): GangId | undefined => a?.gangResident?.gang || a?.gangCareer?.gang;
const healthy = (a: Actor, at: number) => a.needs.health >= 40 && a.jailUntil <= at && a.hospitalUntil <= at && a.online !== false;
export function ensureGangCrimes(state: WorldState): GangCrimeState {
  state.gangCrimes ??= { nextAt: state.minutes + 45, total: 0 };
  return state.gangCrimes;
}
export function damageVehicle(vehicle: Vehicle, amount: number, side: 'front'|'rear'|'side' = 'side') {
  vehicle.health = clamp((vehicle.health ?? 100) - amount);
  vehicle.dentSide = side;
  vehicle.damageState = vehicle.health > 65 ? 'pristine' : vehicle.health >= 25 ? 'dented' : 'wrecked';
  return vehicle.damageState;
}
export class GangCrimeService {
  constructor(private state: WorldState, private hooks: GangCrimeHooks) { ensureGangCrimes(state); }
  private pick<T>(items: T[], rng: () => number): T | undefined { return items.length ? items[Math.min(items.length - 1, Math.floor(rng() * items.length))] : undefined; }
  private attackers() {
    const at = this.state.minutes;
    return Object.values(this.state.npcs).filter(a => gangOf(a) && !isMinor(a) && healthy(a, at) && !a.vehicle && !a.gangMission && a.zone === 'town');
  }
  private flee(attacker: Actor, label = 'Fleeing after gang crime') {
    const home = building(attacker.home);
    attacker.activity = label;
    if (home) this.hooks.goal(attacker, attacker.home, home.interior.spawn, label);
  }
  private incident(kind: Incident['kind'], crimeKind: GangCrimeKind, at: Point & { zone: string }, actorId?: string, suspectId?: string, vehicleId?: string): Incident {
    const incident: Incident = { id: uid('gangcrime'), kind, crimeKind, x: at.x, y: at.y, zone: at.zone, actorId, suspectId, vehicleId, identified: true, status: kind === 'injury' ? 'reported' : 'pursuit', progress: 0, at: this.state.minutes, hospitalTransport: kind === 'injury' || undefined };
    this.state.incidents.push(incident);
    return incident;
  }
  private emergency(incident: Incident, victim: Actor) {
    const calls = this.state.emergencyCalls ??= [];
    for (const service of ['ambulance', 'police'] as const) {
      if (!calls.some(c => c.incidentId === incident.id && c.service === service))
        calls.push({ id: uid('call'), callerId: victim.id, service, actorId: service === 'ambulance' ? victim.id : undefined, zone: victim.zone, point: { x: victim.x, y: victim.y }, at: this.state.minutes, status: 'queued', incidentId: incident.id, severity: 95 });
    }
  }
  /** Critical hit: usually a hospital rescue (health floored), but a rare
   *  ~12% fatal blow kills an unprotected adult NPC. Players, kids/teens,
   *  Mayor and Poojari are always routed to hospital recovery instead. */
  criticalAssault(attacker: Actor, victim: Actor, rng: () => number = Math.random): Incident | undefined {
    // Minors are never gang-crime targets: skip gracefully, never crash the tick.
    if (isMinor(victim) || isMinor(attacker)) return undefined;
    const gang = gangOf(attacker)!;
    if (!isProtectedFromGangDeath(this.state, victim) && rng() < GANG_FATALITY_CHANCE) {
      const incident = this.incident('crime', 'murder', victim, victim.id, attacker.id);
      incident.status = 'pursuit';
      this.hooks.stop(victim.id);
      const obituary = processNpcDeath(this.state, victim, 'gang_violence', { killerId: attacker.id, location: victim.zone === 'town' ? 'Indore streets' : building(victim.zone)?.name || victim.zone });
      attacker.wanted = 5;
      attacker.wantedState = { ...(attacker.wantedState || {}), lastSeenAt: this.state.minutes, lastKnown: { zone: attacker.zone, x: attacker.x, y: attacker.y, at: this.state.minutes }, radioAt: this.state.minutes, unseenMinutes: 0 };
      this.hooks.crime(attacker, 'murder', victim.id);
      attacker.wanted = 5;
      this.hooks.heat(gang, 15);
      if (obituary) publishGangDeathNews(this.state, obituary);
      const calls = this.state.emergencyCalls ??= [];
      calls.push({ id: uid('call'), callerId: attacker.id, service: 'police', zone: victim.zone, point: { x: victim.x, y: victim.y }, at: this.state.minutes, status: 'queued', incidentId: incident.id, severity: 100 });
      this.flee(attacker, 'Fleeing after gang murder — police manhunt');
      return incident;
    }
    victim.needs.health = Math.max(8, Math.min(victim.needs.health, 18));
    victim.activity = 'critical_injury';
    delete victim.vehicle; delete victim.target; delete victim.targetZone;
    this.hooks.stop(victim.id);
    const incident = this.incident('injury', 'attempted_murder', victim, victim.id, attacker.id);
    incident.rescueDeadlineAt = this.state.minutes + 45;
    this.emergency(incident, victim);
    attacker.wanted = Math.max(attacker.wanted, 4);
    attacker.wantedState = { ...(attacker.wantedState || {}), lastSeenAt: this.state.minutes, lastKnown: { zone: attacker.zone, x: attacker.x, y: attacker.y, at: this.state.minutes }, radioAt: this.state.minutes, unseenMinutes: 0 };
    this.hooks.crime(attacker, 'attempted murder', victim.id);
    attacker.wanted = Math.max(attacker.wanted, 4);
    this.hooks.heat(gang, 5);
    this.hooks.news('Critical gang attack — ambulance rushing', `${victim.name} was critically injured in a gang attack. An ambulance and police were dispatched; doctors are fighting to save ${victim.gender === 'female' ? 'her' : 'him'}.`, attacker.id);
    this.flee(attacker);
    return incident;
  }
  robbery(attacker: Actor, victim: Actor, kind: 'robbery'|'theft' = 'robbery'): Incident | undefined {
    // Minors are never gang-crime targets: skip gracefully, never crash the tick.
    if (isMinor(victim) || isMinor(attacker)) return undefined;
    const gang = gangOf(attacker)!;
    const amount = Math.max(0, Math.min(victim.cash, 300 + Math.floor(victim.cash * .4)));
    victim.cash -= amount; attacker.cash += amount;
    const item = Object.keys(victim.inventory).find(k => victim.inventory[k] > 0 && k !== 'gang_drugs');
    if (item) { victim.inventory[item]--; attacker.inventory[item] = (attacker.inventory[item] || 0) + 1; }
    victim.activity = kind === 'robbery' ? 'Robbed — calling police' : 'Bag snatched — calling police';
    victim.speech = { text: 'Chor! Police ko bulao!', until: this.state.minutes + 3 };
    const incident = this.incident('crime', kind, victim, victim.id, attacker.id);
    this.hooks.crime(attacker, kind, victim.id);
    attacker.wanted = Math.max(attacker.wanted, 2);
    this.hooks.heat(gang, 10);
    this.hooks.news(kind === 'robbery' ? 'Gang robbery reported' : 'Snatching reported', `${victim.name} was ${kind === 'robbery' ? 'robbed' : 'targeted by a snatcher'}; ₹${amount} and belongings were taken. Police are chasing the suspect.`, attacker.id);
    this.flee(attacker);
    return incident;
  }
  vandalism(attacker: Actor, vehicle: Vehicle): Incident | undefined {
    if (isMinor(attacker)) return undefined;
    const gang = gangOf(attacker)!;
    const before = vehicle.health ?? 100;
    damageVehicle(vehicle, 38 + Math.floor((attacker.id.length % 3) * 8), 'side');
    attacker.activity = 'Tod-fod — smashing vehicle';
    attacker.speech = { text: 'Tod-fod! Tod do!', until: this.state.minutes + 3 };
    const incident = this.incident('crime', 'vandalism', vehicle, vehicle.ownerId, attacker.id, vehicle.id);
    this.hooks.crime(attacker, 'vehicle vandalism', vehicle.ownerId);
    attacker.wanted = Math.max(attacker.wanted, 2);
    this.hooks.heat(gang, 5);
    this.hooks.news('Gang tod-fod: vehicle smashed', `A ${vehicle.name} was smashed in a gang rampage (condition ${Math.round(before)}% → ${Math.round(vehicle.health)}%, ${vehicle.damageState}). Police were alerted.`, attacker.id);
    this.flee(attacker, 'Tod-fod — fleeing after smashing vehicle');
    return incident;
  }
  trigger(kind?: Exclude<GangCrimeKind,'murder'>, rng: () => number = Math.random): Incident | undefined {
    const attackers = this.attackers();
    const attacker = this.pick(attackers, rng);
    if (!attacker) return undefined;
    const gang = gangOf(attacker)!;
    const hour = (this.state.minutes % 1440) / 60;
    const heat = this.state.gangs?.factions[gang]?.heat || 0;
    kind ??= (() => { const r = rng(); const nightBoost = hour >= 20 || hour < 5 ? .12 : 0; return r < .22 + nightBoost + heat / 500 ? 'attempted_murder' : r < .55 ? (rng() < .7 ? 'robbery' : 'theft') : 'vandalism'; })();
    let incident: Incident | undefined;
    if (kind === 'vandalism') {
      const vehicles = this.state.vehicles.filter(v => v.zone === 'town' && !v.driver && v.kind !== 'ambulance' && v.kind !== 'fireengine' && dist(v, attacker) < 45);
      const vehicle = this.pick(vehicles.sort((a, b) => dist(a, attacker) - dist(b, attacker)).slice(0, 8), rng);
      if (vehicle) incident = this.vandalism(attacker, vehicle);
    } else {
      const at = this.state.minutes;
      const rivals = Object.values(this.state.npcs).filter(a => a.id !== attacker.id && gangOf(a) && gangOf(a) !== gang && !isMinor(a) && healthy(a, at) && a.zone === 'town');
      const civilians = Object.values(this.state.npcs).filter(a => a.id !== attacker.id && !gangOf(a) && healthy(a, at) && a.zone === 'town' && a.job !== 'Police officer' && !isMinor(a) && (kind === 'attempted_murder' || a.cash > 150));
      const pool = kind === 'attempted_murder' && rivals.length ? rivals : civilians;
      const victim = this.pick(pool.sort((a, b) => dist(a, attacker) - dist(b, attacker)).slice(0, 10), rng);
      if (victim) incident = kind === 'attempted_murder' ? this.criticalAssault(attacker, victim, rng) : this.robbery(attacker, victim, kind);
    }
    if (incident) { const s = ensureGangCrimes(this.state); s.lastKind = kind; s.lastAt = this.state.minutes; s.total++; }
    return incident;
  }
  /** Rescue guarantee + saved headline. Existing ambulance flow admits the
   * patient; if it ever stalls past the deadline, admit directly so the
   * victim always survives in hospital. Zero permanent NPC death. */
  private rescueTick() {
    for (const incident of this.state.incidents) {
      if (incident.crimeKind !== 'attempted_murder' || incident.kind !== 'injury') continue;
      const victim = this.state.npcs[incident.actorId || ''];
      if (!victim) continue; // never delete; missing means already handled elsewhere
      victim.needs.health = Math.max(8, victim.needs.health);
      if (victim.hospitalUntil > this.state.minutes) {
        victim.hospitalUntil = Math.max(victim.hospitalUntil, incident.at + 240);
        if (!incident.savedNewsAt) {
          incident.savedNewsAt = this.state.minutes;
          victim.activity = 'Hospital recovery';
          this.hooks.news('Doctors save gang-attack victim', `Doctors at Indore Community Hospital saved ${victim.name}'s life after the critical gang attack. ${victim.gender === 'female' ? 'She' : 'He'} is recovering under police protection.`);
        }
        continue;
      }
      if (incident.rescueDeadlineAt && this.state.minutes >= incident.rescueDeadlineAt && !['treated', 'resolved'].includes(incident.status)) {
        const hospital = building('hospital');
        victim.zone = 'hospital';
        if (hospital) Object.assign(victim, hospital.interior.spawn);
        victim.hospitalUntil = this.state.minutes + 240;
        victim.needs.health = Math.max(35, victim.needs.health);
        victim.activity = 'Hospital recovery';
        delete victim.ridingVehicleId; delete victim.medicalIncidentId;
        incident.status = 'treated'; incident.zone = 'hospital';
        incident.savedNewsAt = this.state.minutes;
        this.hooks.news('Doctors save gang-attack victim', `Ambulance crews rushed ${victim.name} to Indore Community Hospital, where doctors saved ${victim.gender === 'female' ? 'her' : 'his'} life. Recovery will take a few hours.`);
      }
    }
  }
  tick(_gm: number, rng: () => number = Math.random) {
    this.rescueTick();
    if (!this.state.eventsEnabled) return;
    const s = ensureGangCrimes(this.state);
    if (this.state.minutes < s.nextAt) return;
    const hour = (this.state.minutes % 1440) / 60;
    const night = hour >= 20 || hour < 5;
    const maxHeat = Math.max(0, ...Object.values(this.state.gangs?.factions || {}).map(f => f.heat || 0));
    const chance = clamp(.12 + (night ? .18 : 0) + maxHeat / 300, 0, .75);
    if (rng() < chance) this.trigger(undefined, rng);
    s.nextAt = this.state.minutes + 100 + Math.floor(rng() * 61); // ~2-3 checks/day, not hourly
  }
}
