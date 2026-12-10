import type { Actor, Command, Incident, Point, WorldState } from './types';
import type { GangId } from './gang-world';
import type { RangdariController, RangdariOutcome, RangdariState, RangdariTargetState } from './gang-types';
import { building } from './world';
import { ensureGangState } from './gangs';

/**
 * Rangdari / hafta extortion.
 *
 * Static spots (chaat cart, poha, cafe, grocer, bar, garage, Sarafa vendors)
 * plus wealthy lone NPCs. A paid target is protected for 24 game hours and
 * refuses a second demand from anyone; a refusal starts a shorter cooldown.
 * Money is never created: the business till and/or the vendor/victim pays,
 * the collector keeps a cut and the rest lands in the gang fund (ledgered).
 * Outcomes are deterministic: seeded target courage vs. intimidation built
 * from rank, territory (Malwa vs Sarafa), weapon, allies and police nearby.
 */

export const RANGDARI_MIN = 300;
export const RANGDARI_MAX = 1500;
export const RANGDARI_PROTECTION_MINUTES = 1440; // 24h
export const RANGDARI_REFUSAL_COOLDOWN = 360;
export const RANGDARI_LIVE_MINUTES = 45;

export interface RangdariTargetDef {
  id: string; name: string; kind: 'business' | 'vendor';
  buildingId: string; zone: string; point: Point;
  territory: GangId | 'contested'; baseAmount: number;
}

const door = (id: string): Point => building(id)?.door ?? { x: 50, y: 50 };

export const RANGDARI_TARGETS: readonly RangdariTargetDef[] = [
  { id: 'rajwada_chaat', name: 'Rajwada garden chaat cart', kind: 'vendor', buildingId: 'rajwada', zone: 'town', point: { x: 87, y: 74 }, territory: 'malwa', baseAmount: 400 },
  { id: 'poha', name: 'Joshi Jewellery & Craft Market', kind: 'vendor', buildingId: 'poha', zone: 'poha', point: door('poha'), territory: 'sarafa', baseAmount: 500 },
  { id: 'cafe', name: 'Aangan Family Restaurant', kind: 'business', buildingId: 'cafe', zone: 'cafe', point: door('cafe'), territory: 'contested', baseAmount: 1200 },
  { id: 'grocer', name: 'Gupta Kirana', kind: 'business', buildingId: 'grocer', zone: 'grocer', point: door('grocer'), territory: 'sarafa', baseAmount: 900 },
  { id: 'bar', name: 'Sarafa Social bar', kind: 'business', buildingId: 'bar', zone: 'bar', point: door('bar'), territory: 'sarafa', baseAmount: 1500 },
  { id: 'garage', name: 'Patel Motors garage', kind: 'business', buildingId: 'garage', zone: 'garage', point: door('garage'), territory: 'malwa', baseAmount: 1300 },
  { id: 'sarafa_vendors', name: 'Sarafa night vendors', kind: 'vendor', buildingId: 'sarafa', zone: 'town', point: { x: 119, y: 74 }, territory: 'sarafa', baseAmount: 1100 },
];

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export function rangdariHash(text: string): number {
  let h = 2166136261;
  for (const c of text) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const clampAmount = (v: number) => Math.max(RANGDARI_MIN, Math.min(RANGDARI_MAX, Math.round(v / 50) * 50));
let sequence = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(++sequence).toString(36)}`;

/** Migration-safe: old saves simply gain fresh target records. */
export function ensureRangdari(state: WorldState): RangdariState {
  const gangs = ensureGangState(state);
  const data: RangdariState = gangs.rangdari ||= { targets: {}, collections: [] };
  data.targets ||= {}; data.collections ||= [];
  for (const def of RANGDARI_TARGETS) {
    const saved = data.targets[def.id];
    if (!saved) {
      data.targets[def.id] = { ...def, point: { ...def.point }, rangdariPaidUntil: 0, amount: def.baseAmount, cooldownUntil: 0, collections: 0, totalCollected: 0 };
    } else {
      // Refresh static facts, preserve every saved collection field.
      Object.assign(saved, { name: def.name, kind: def.kind, buildingId: def.buildingId, zone: def.zone, point: { ...def.point }, territory: def.territory, baseAmount: def.baseAmount });
      saved.rangdariPaidUntil ??= 0; saved.cooldownUntil ??= 0; saved.collections ??= 0; saved.totalCollected ??= 0; saved.amount ??= def.baseAmount;
    }
  }
  return data;
}

export function rangdariGangOf(actor: Actor): GangId | undefined {
  return actor.gangCareer?.gang || actor.gangResident?.gang;
}
/** Gang member, or underworld unlocked (secret room / discovered gang / gang app / invitation). */
export function rangdariEligible(actor: Actor): boolean {
  if (rangdariGangOf(actor)) return true;
  const anyActor = actor as Actor & { gangApp?: { unlocked?: string[] } };
  return actor.underworldAccess === true
    || (actor.discoveredGangs?.length ?? 0) > 0
    || (anyActor.gangApp?.unlocked?.length ?? 0) > 0
    || Object.values(actor.gangRecruitment || {}).some(r => r?.status === 'invited');
}

function vendorFor(state: WorldState, def: RangdariTargetDef): Actor | undefined {
  return Object.values(state.npcs)
    .filter(n => n.workplace === def.buildingId && !n.gangResident && n.job !== 'Police officer'
      && n.needs.health > 25 && n.jailUntil <= state.minutes && n.hospitalUntil <= state.minutes)
    .sort((a, b) => b.cash - a.cash)[0];
}

/** Resolve a static spot or a wealthy NPC id into a live target record. */
export function resolveRangdariTarget(state: WorldState, targetId: string):
  { record: RangdariTargetState; def?: RangdariTargetDef; victim?: Actor } | undefined {
  const data = ensureRangdari(state);
  const def = RANGDARI_TARGETS.find(t => t.id === targetId || t.buildingId === targetId);
  if (def) return { record: data.targets[def.id], def, victim: vendorFor(state, def) };
  const npc = state.npcs[targetId];
  if (!npc || npc.gangResident || npc.job === 'Police officer') return undefined;
  let record = data.targets[npc.id];
  if (!record) {
    record = data.targets[npc.id] = {
      id: npc.id, name: npc.name, kind: 'npc', zone: npc.zone, point: { x: npc.x, y: npc.y },
      territory: 'contested', baseAmount: clampAmount(300 + (npc.cash + npc.bank) / 8),
      rangdariPaidUntil: npc.rangdariPaidUntil ?? 0, cooldownUntil: 0, collections: 0, totalCollected: 0,
    };
  }
  record.zone = npc.zone; record.point = { x: npc.x, y: npc.y }; record.name = npc.name;
  return { record, victim: npc };
}

/** ₹300–₹1,500 by business size / target wealth. Read-only (snapshot-safe). */
export function rangdariAmount(state: WorldState, targetId: string): number {
  const def = RANGDARI_TARGETS.find(t => t.id === targetId || t.buildingId === targetId);
  if (!def) {
    const victim = state.npcs[targetId];
    return victim ? clampAmount(300 + (victim.cash + victim.bank) / 8) : RANGDARI_MIN;
  }
  const till = Math.max(0, state.stock?.[def.buildingId]?.cash ?? 0);
  const victim = vendorFor(state, def);
  const wealthBonus = Math.min(300, Math.floor(till / 10)) + (victim ? Math.min(150, Math.floor(victim.cash / 20)) : 0);
  return clampAmount(def.baseAmount + wealthBonus - 150);
}

export function nearRangdariTarget(state: WorldState, actor: Actor, targetId: string): boolean {
  const def = RANGDARI_TARGETS.find(t => t.id === targetId || t.buildingId === targetId);
  if (def) {
    if (actor.zone === def.buildingId) return true; // inside the business
    if (actor.zone === 'town' && dist(actor, def.point) <= 4) return true;
    const victim = vendorFor(state, def);
    return !!victim && actor.zone === victim.zone && dist(actor, victim) <= 3.5;
  }
  const victim = state.npcs[targetId];
  return !!victim && actor.zone === victim.zone && dist(actor, victim) <= 3.5;
}

/** Nearest demandable spot/NPC for the HUD prompt (client + server share this). */
export function nearestRangdariTarget(state: WorldState, actor: Actor): { targetId: string; name: string; amount: number; protectedUntil: number } | undefined {
  if (!rangdariEligible(actor) || actor.vehicle) return undefined;
  for (const def of RANGDARI_TARGETS) {
    if (!nearRangdariTarget(state, actor, def.id)) continue;
    const summary = ((state as any).ownGang?.rangdari?.targets ?? (state as any).rangdari?.targets)?.find((t: any) => t.id === def.id);
    const record = state.gangs?.rangdari?.targets?.[def.id];
    return { targetId: def.id, name: def.name, amount: summary?.amount ?? rangdariAmount(state, def.id), protectedUntil: summary?.rangdariPaidUntil ?? record?.rangdariPaidUntil ?? 0 };
  }
  const npc = Object.values(state.npcs)
    .filter(n => n.id !== actor.id && !n.gangResident && n.job !== 'Police officer' && n.zone === actor.zone
      && dist(actor, n) <= 3.5 && n.cash + n.bank >= 1800 && n.needs.health > 25)
    .sort((a, b) => dist(actor, a) - dist(actor, b))[0];
  if (!npc) return undefined;
  // Wealthy *lone* NPC: a crowd around them is not a quiet shake-down.
  const crowd = Object.values(state.npcs).filter(n => n.id !== npc.id && n.zone === npc.zone && dist(n, npc) <= 6).length;
  if (crowd > 3) return undefined;
  return { targetId: npc.id, name: npc.name, amount: rangdariAmount(state, npc.id), protectedUntil: state.gangs?.rangdari?.targets?.[npc.id]?.rangdariPaidUntil ?? npc.rangdariPaidUntil ?? 0 };
}

export interface RangdariOdds { score: number; courage: number; intimidation: number; pays: boolean; reasons: string[] }

/** Deterministic outcome model, exported so UI/tests can explain a result. */
export function rangdariOdds(state: WorldState, collector: Actor, targetId: string): RangdariOdds {
  const resolved = resolveRangdariTarget(state, targetId);
  const record = resolved?.record;
  const gang = rangdariGangOf(collector);
  const reasons: string[] = [];
  let intimidation = 48;
  const duty = collector.gangResident?.duty;
  const rank = duty === 'leader' ? 15 : duty === 'enforcer' ? 12 : duty === 'runner' ? 8 : duty === 'lab' ? 5
    : gang ? Math.min(10, Math.floor((state.minutes - (collector.gangCareer?.joinedAt ?? state.minutes)) / 1440) * 2 + (collector.jobLevel ?? 0) * 2) : 3;
  intimidation += rank; reasons.push(`rank +${rank}`);
  const inv = collector.inventory || {};
  const heavy = (inv.shotgun || 0) + (inv.rifle || 0) + (inv.smg || 0);
  const light = (inv.pistol || 0) + (inv.revolver || 0);
  const weapon = heavy > 0 ? 18 : light > 0 ? ((inv.ammo || 0) > 0 ? 12 : 6) : (inv.crowbar || 0) > 0 ? 5 : 0;
  intimidation += weapon; if (weapon) reasons.push(`weapon +${weapon}`);
  const territory = record?.territory ?? 'contested';
  if (gang && territory === gang) { intimidation += 22; reasons.push(`${gang} territory +22`); }
  else if (gang && territory !== 'contested') { intimidation -= 22; reasons.push(`rival ${territory} territory -22`); }
  else if (!gang && territory !== 'contested') { intimidation -= 8; reasons.push('no gang backing -8'); }
  const allies = gang ? Object.values(state.npcs).filter(n => n.id !== collector.id && rangdariGangOf(n) === gang
    && n.zone === collector.zone && dist(n, collector) <= 8).length : 0;
  const allyBonus = Math.min(12, allies * 4);
  intimidation += allyBonus; if (allyBonus) reasons.push(`crew nearby +${allyBonus}`);
  const policeNear = Object.values(state.npcs).some(n => n.job === 'Police officer' && n.zone === collector.zone && dist(n, collector) <= 10);
  if (policeNear) { intimidation -= 18; reasons.push('police nearby -18'); }
  const crowd = Object.values(state.npcs).filter(n => n.id !== collector.id && n.zone === collector.zone && dist(n, collector) <= 6).length;
  const crowdPenalty = Math.min(10, Math.max(0, crowd - 2) * 2);
  intimidation -= crowdPenalty; if (crowdPenalty) reasons.push(`witnesses -${crowdPenalty}`);

  let courage = rangdariHash(`courage:${targetId}`) % 21; // seeded 0..20
  if (record?.kind === 'business') courage += 5;
  if (resolved?.victim && ((resolved.victim.inventory?.pistol || 0) > 0)) courage += 15;
  const score = intimidation - courage;
  return { score, courage, intimidation, pays: score >= 55, reasons };
}

export interface RangdariHooks {
  transaction(actor: Actor, amount: number, reason: string, incomeKind?: 'mission'): void;
  crime(actor: Actor, kind: string, targetId?: string): boolean;
  heat(gang: GangId, amount: number): void;
  say?(playerId: string, text: string): void;
  broadcast?(text: string): void;
  news?(title: string, body: string): void;
  injure?(actor: Actor, damage: number, reason: string): void;
  goal?(actor: Actor, zone: string, point: Point, activity: string): void;
}

export class RangdariService {
  constructor(private state: WorldState, private hooks: RangdariHooks) { ensureRangdari(state); }

  command(actor: Actor, command: Command): string | undefined {
    if (command.type === 'rangdari') {
      const action = typeof command.action === 'string' ? command.action : 'demand';
      if (action === 'demand' || action === 'collect') return this.demand(actor, String(command.targetId || ''));
      return this.respond(actor, String(command.incidentId || ''), action);
    }
    if (command.type === 'rangdariRespond') {
      return this.respond(actor, String(command.incidentId || ''), String(command.action || ''));
    }
    return undefined;
  }

  private addHeat(gang: RangdariController, amount: number, record?: RangdariTargetState) {
    if (record) record.lastHeat = amount;
    if (gang === 'malwa' || gang === 'sarafa') this.hooks.heat(gang, amount);
  }

  /** Take the money from till/victim; returns what was actually payable. */
  private collectMoney(record: RangdariTargetState, def: RangdariTargetDef | undefined, victim: Actor | undefined, amount: number): number {
    let remaining = amount;
    if (def) {
      const stock = this.state.stock?.[def.buildingId];
      if (stock && (stock.cash ?? 0) > 0) {
        const fromTill = Math.min(remaining, Math.floor(stock.cash));
        stock.cash -= fromTill; remaining -= fromTill;
        this.state.ledger.push({ at: this.state.minutes, actor: def.buildingId, amount: -fromTill, reason: `Rangdari loss: ${record.name}` });
      }
    }
    if (remaining > 0 && victim) {
      const fromCash = Math.min(remaining, Math.max(0, Math.floor(victim.cash)));
      if (fromCash > 0) { this.hooks.transaction(victim, -fromCash, `Rangdari paid: ${record.name}`); remaining -= fromCash; }
      if (remaining > 0 && !def && victim.bank > 0) {
        const fromBank = Math.min(remaining, Math.floor(victim.bank));
        victim.bank -= fromBank; remaining -= fromBank;
        this.state.ledger.push({ at: this.state.minutes, actor: victim.id, amount: -fromBank, reason: `Rangdari paid from bank: ${record.name}` });
      }
    }
    return amount - remaining;
  }

  /** Split a collection: collector cut + gang fund, both ledgered. */
  private settle(record: RangdariTargetState, gang: RangdariController, collector: Actor | undefined, paid: number, collectorSharePct: number, outcome: RangdariOutcome) {
    const now = this.state.minutes;
    const collectorCut = collector ? Math.round(paid * collectorSharePct / 100) : 0;
    const fundCut = paid - collectorCut;
    if (collector && collectorCut > 0) this.hooks.transaction(collector, collectorCut, `Rangdari collection: ${record.name}`, 'mission');
    if (fundCut > 0 && (gang === 'malwa' || gang === 'sarafa')) {
      ensureGangState(this.state).factions[gang].budget += fundCut;
      this.state.ledger.push({ at: now, actor: `gang:${gang}`, amount: fundCut, reason: `Rangdari hafta: ${record.name}` });
    } else if (collector && fundCut > 0) {
      this.hooks.transaction(collector, fundCut, `Rangdari collection: ${record.name}`, 'mission');
    }
    record.controllingGang = gang;
    record.amount = paid;
    record.rangdariPaidUntil = now + RANGDARI_PROTECTION_MINUTES;
    record.cooldownUntil = record.rangdariPaidUntil;
    record.lastCollectionAt = now;
    record.lastCollectorId = collector?.id;
    record.lastAttemptAt = now;
    record.lastOutcome = outcome;
    record.collections = (record.collections ?? 0) + 1;
    record.totalCollected = (record.totalCollected ?? 0) + paid;
    const data = ensureRangdari(this.state);
    data.collections = [...(data.collections ?? []), { at: now, targetId: record.id, gang, amount: paid, collectorId: collector?.id ?? '', outcome }].slice(-80);
    return { collectorCut, fundCut };
  }

  private ensureIncident(collector: Actor, record: RangdariTargetState, victim: Actor | undefined, gang: RangdariController, amount: number, identified: boolean): Incident {
    // recordCrime (sim hook) usually creates/merges the incident; reuse it.
    let incident = this.state.incidents.find(i => i.kind === 'crime' && i.crimeKind === 'rangdari'
      && i.suspectId === collector.id && !['resolved', 'treated'].includes(i.status) && this.state.minutes - i.at <= 5);
    if (!incident) {
      incident = {
        id: uid('rangdari'), kind: 'crime', x: collector.x, y: collector.y, zone: collector.zone,
        status: identified ? 'pursuit' : 'investigating', actorId: victim?.id, suspectId: collector.id,
        identified, crimeKind: 'rangdari', progress: 0, at: this.state.minutes,
      };
      this.state.incidents.push(incident);
    }
    incident.rangdariTargetId = record.id;
    incident.rangdariGang = gang;
    incident.rangdariAmount = amount;
    if (identified) incident.identified = true;
    return incident;
  }

  demand(actor: Actor, targetId: string): string {
    const state = this.state, now = state.minutes;
    if (state.speed <= 0) return 'The shared town is paused.';
    if (state.players[actor.id] && actor.online === false) return 'Reconnect before demanding rangdari.';
    if (actor.jailUntil > now || actor.hospitalUntil > now || actor.needs.health < 15) return 'Recover or finish your sentence first.';
    if (actor.vehicle) return 'Park and leave your vehicle first.';
    if (!rangdariEligible(actor)) return 'Rangdari needs a gang career or an unlocked underworld. Meet a recruiter after 20:00.';
    const resolved = resolveRangdariTarget(state, targetId);
    if (!resolved) return 'That rangdari target is unavailable (police and gang members do not pay hafta).';
    const { record, def, victim } = resolved;
    if (victim && victim.id === actor.id) return 'You cannot demand rangdari from yourself.';
    if ((record.rangdariPaidUntil ?? 0) > now) {
      const hours = Math.max(1, Math.ceil(((record.rangdariPaidUntil ?? 0) - now) / 60));
      return `${record.name} already paid hafta to ${record.controllingGang ?? 'another crew'} — protected for ${hours} more hour(s). No second demand.`;
    }
    if ((record.cooldownUntil ?? 0) > now) return `${record.name} is on alert after the last attempt. Wait for the cooldown to end.`;
    if (!nearRangdariTarget(state, actor, targetId)) return `Stand beside ${record.name} (or its vendor) to demand rangdari.`;
    if (!def && victim && victim.cash + victim.bank < RANGDARI_MIN) return `${victim.name} does not carry enough to be worth a shake-down.`;

    const gang: RangdariController = rangdariGangOf(actor) ?? 'independent';
    const amount = rangdariAmount(state, targetId);
    const odds = rangdariOdds(state, actor, targetId);
    record.lastAttemptAt = now;
    actor.activity = `Demanding rangdari at ${record.name}`;
    if (victim) victim.activity = 'Being shaken down for rangdari';

    if (odds.pays) {
      const paid = this.collectMoney(record, def, victim, amount);
      if (paid < RANGDARI_MIN) {
        record.cooldownUntil = now + 120; record.lastOutcome = 'refused';
        return `${record.name} has almost nothing in the till right now. Come back when business is better.`;
      }
      const { collectorCut, fundCut } = this.settle(record, gang, actor, paid, gang === 'independent' ? 100 : 40, 'paid');
      if (victim && !def) { victim.rangdariPaidUntil = record.rangdariPaidUntil; victim.rangdariGang = gang; }
      const heat = Math.max(8, Math.min(15, 8 + Math.floor(paid / 250)));
      this.addHeat(gang, heat, record);
      const identified = this.hooks.crime(actor, 'rangdari', victim?.id);
      this.ensureIncident(actor, record, victim, gang, paid, identified);
      this.hooks.news?.('Hafta whispers in the bazaar', `${record.name} quietly paid ₹${paid} rangdari. The spot is now under ${gang} protection for 24 hours.`);
      return `Rangdari collected: ₹${paid} from ${record.name}. You kept ₹${collectorCut}${fundCut && gang !== 'independent' ? `, ₹${fundCut} went to the ${gang} gang fund` : ''}. Protected for 24 hours. Heat +${heat}${identified ? ' — police witnessed it and are pursuing you' : ''}.`;
    }

    // Refusal: fight / call police / call rivals / plain refuse (seeded).
    const roll = rangdariHash(`refuse:${targetId}:${Math.floor(now / 1440)}:${actor.id}`) % 100;
    const policeNear = Object.values(state.npcs).some(n => n.job === 'Police officer' && n.zone === actor.zone && dist(n, actor) <= 10);
    const rivalTerritory = gang !== 'independent' && record.territory !== 'contested' && record.territory !== gang;
    let outcome: RangdariOutcome = 'refused';
    if (policeNear || roll < 30) outcome = 'police';
    else if (rivalTerritory && roll < 65) outcome = 'rivals';
    else if (odds.courage >= 14 || roll >= 80) outcome = 'fight';
    record.lastOutcome = outcome;
    record.cooldownUntil = now + (outcome === 'fight' ? RANGDARI_REFUSAL_COOLDOWN * 2 : RANGDARI_REFUSAL_COOLDOWN);
    const heat = outcome === 'fight' ? 15 : outcome === 'police' ? 12 : 10;
    this.addHeat(gang, heat, record);
    let identified = this.hooks.crime(actor, 'rangdari', victim?.id);
    if (outcome === 'fight') {
      const hurt = (a: Actor, dmg: number) => this.hooks.injure ? this.hooks.injure(a, dmg, 'rangdari brawl') : (a.needs.health = Math.max(5, a.needs.health - dmg));
      hurt(actor, 8); if (victim) hurt(victim, 6);
      actor.activity = 'Brawling over rangdari';
      if (victim) victim.activity = 'Fighting off a rangdari demand';
    }
    if (outcome === 'police') {
      identified = true;
      actor.wanted = Math.max(1, Math.min(5, (actor.wanted || 0) + 1));
      const officer = Object.values(state.npcs).filter(n => n.job === 'Police officer' && n.needs.health > 30)
        .sort((a, b) => dist(a, actor) - dist(b, actor))[0];
      const incident = this.ensureIncident(actor, record, victim, gang, amount, true);
      incident.status = 'pursuit'; if (officer) incident.responderId = officer.id;
      (state.emergencyCalls ||= []).push({
        id: uid('call'), callerId: victim?.id ?? record.id, service: 'police', actorId: actor.id,
        zone: actor.zone, point: { x: actor.x, y: actor.y }, at: now, status: 'queued', incidentId: incident.id, severity: 60,
      });
    } else {
      this.ensureIncident(actor, record, victim, gang, amount, identified);
    }
    if (outcome === 'rivals' && record.territory !== 'contested') {
      this.addHeat(record.territory, 5);
      this.hooks.news?.('Rangdari turf clash brewing', `A ${gang} collector was turned away from ${record.name} — ${record.territory} crew was called in.`);
    }
    const label = outcome === 'fight' ? 'fought back — a brawl broke out'
      : outcome === 'police' ? 'called the police — you are wanted and a patrol is responding'
      : outcome === 'rivals' ? `called in the rival ${record.territory} crew`
      : 'refused to pay';
    return `${record.name} ${label}. No hafta collected. Heat +${heat}. The spot stays on alert for ${Math.round((record.cooldownUntil - now) / 60)} hour(s).`;
  }

  /** Autonomous gang shake-down: live incident the player can answer. */
  startAutonomous(targetId: string, gang: GangId): Incident | undefined {
    const state = this.state, now = state.minutes;
    const resolved = resolveRangdariTarget(state, targetId);
    if (!resolved?.def) return undefined;
    const { record, def, victim } = resolved;
    if ((record.rangdariPaidUntil ?? 0) > now || (record.cooldownUntil ?? 0) > now) return undefined;
    if (state.incidents.some(i => i.crimeKind === 'rangdari' && i.status === 'rangdari-live' && i.rangdariTargetId === record.id)) return undefined;
    const collector = Object.values(state.npcs)
      .filter(n => n.gangResident?.gang === gang && n.needs.health > 40 && n.jailUntil <= now && n.hospitalUntil <= now)
      .sort((a, b) => (a.gangResident?.duty === 'runner' ? 0 : 1) - (b.gangResident?.duty === 'runner' ? 0 : 1))[0];
    if (!collector) return undefined;
    const amount = rangdariAmount(state, targetId);
    collector.zone = 'town'; collector.x = def.point.x + 1; collector.y = def.point.y + 1;
    collector.activity = `Demanding rangdari at ${record.name}`;
    delete collector.target; delete collector.targetZone;
    if (victim) victim.activity = 'Being shaken down for rangdari';
    const incident: Incident = {
      id: uid('rangdari-live'), kind: 'crime', x: def.point.x, y: def.point.y, zone: 'town',
      status: 'rangdari-live', actorId: victim?.id, suspectId: collector.id, identified: false,
      crimeKind: 'rangdari', progress: 0, at: now,
      rangdariTargetId: record.id, rangdariGang: gang, rangdariAmount: amount,
      rangdariExpiresAt: now + RANGDARI_LIVE_MINUTES,
    };
    state.incidents.push(incident);
    record.lastAttemptAt = now;
    ensureRangdari(state).lastAutonomousAt = now;
    this.hooks.broadcast?.(`Rangdari shake-down live at ${record.name}: a ${gang} collector is demanding ₹${amount}. Defend the victim, join the tax, or tip the police (gang app / HUD prompt).`);
    this.hooks.news?.('Rangdari shake-down reported', `A ${gang} collector is demanding ₹${amount} hafta at ${record.name}.`);
    return incident;
  }

  /** Player answers a live autonomous shake-down: defend / join / tip. */
  respond(actor: Actor, incidentId: string, action: string): string {
    const state = this.state, now = state.minutes;
    if (!['defend', 'join', 'tip'].includes(action)) return 'Choose defend, join or tip for the rangdari incident.';
    const incident = state.incidents.find(i => i.id === incidentId && i.crimeKind === 'rangdari' && i.status === 'rangdari-live')
      || state.incidents.find(i => i.crimeKind === 'rangdari' && i.status === 'rangdari-live');
    if (!incident || !incident.rangdariTargetId) return 'That rangdari shake-down is no longer live.';
    const resolved = resolveRangdariTarget(state, incident.rangdariTargetId);
    if (!resolved) return 'That rangdari target is unavailable.';
    const { record, def, victim } = resolved;
    const gang = (incident.rangdariGang === 'malwa' || incident.rangdariGang === 'sarafa' ? incident.rangdariGang : 'sarafa') as GangId;
    const collector = incident.suspectId ? state.npcs[incident.suspectId] : undefined;
    const amount = incident.rangdariAmount ?? rangdariAmount(state, record.id);
    const nearIncident = actor.zone === incident.zone && dist(actor, incident) <= 7;

    if (action === 'tip') {
      incident.status = 'investigating'; incident.identified = true; incident.rangdariOutcome = 'tipped';
      if (collector) collector.wanted = Math.max(1, Math.min(5, (collector.wanted || 0) + 1));
      const officer = Object.values(state.npcs).filter(n => n.job === 'Police officer' && n.needs.health > 30)
        .sort((a, b) => dist(a, incident) - dist(b, incident))[0];
      if (officer) incident.responderId = officer.id;
      (state.emergencyCalls ||= []).push({
        id: uid('call'), callerId: actor.id, service: 'police', actorId: collector?.id,
        zone: incident.zone, point: { x: incident.x, y: incident.y }, at: now, status: 'queued', incidentId: incident.id, severity: 60,
      });
      this.addHeat(gang, 5, record);
      record.lastOutcome = 'tipped'; record.cooldownUntil = now + RANGDARI_REFUSAL_COOLDOWN;
      actor.civicReputation = (actor.civicReputation ?? 0) + 2;
      if (collector) collector.activity = 'Fleeing a police tip-off';
      return `Anonymous tip sent. Police are responding to the rangdari shake-down at ${record.name}; the ${gang} collector is identified. Civic reputation +2.`;
    }
    if (!nearIncident) return `Get to ${record.name} first — you must be at the shake-down to ${action === 'defend' ? 'defend the victim' : 'join the tax'}.`;

    if (action === 'defend') {
      incident.status = 'resolved'; incident.rangdariOutcome = 'defended';
      if (collector) {
        if (this.hooks.injure) this.hooks.injure(collector, 8, 'rangdari defence');
        else collector.needs.health = Math.max(5, collector.needs.health - 8);
        collector.activity = 'Driven off from a rangdari shake-down';
        collector.gangFleeUntil = now + 60;
      }
      record.lastOutcome = 'defended';
      record.rangdariPaidUntil = now + RANGDARI_PROTECTION_MINUTES; // community protection
      record.cooldownUntil = record.rangdariPaidUntil;
      record.controllingGang = undefined;
      this.addHeat(gang, 10, record);
      actor.civicReputation = (actor.civicReputation ?? 0) + 5;
      const aid = (state as WorldState & { communityAid?: { balance?: number } }).communityAid;
      let reward = 250;
      if (aid && (aid.balance ?? 0) >= reward) aid.balance = (aid.balance ?? 0) - reward;
      else if (victim && victim.cash >= 100) { reward = Math.min(250, Math.floor(victim.cash)); this.hooks.transaction(victim, -reward, 'Gratitude for rangdari defence'); }
      else reward = 0;
      if (reward > 0) this.hooks.transaction(actor, reward, 'Community reward: defended rangdari victim', 'mission');
      if (victim) victim.activity = 'Thanking their defender';
      this.hooks.news?.('Resident stops a rangdari shake-down', `${actor.name} drove off a ${gang} collector at ${record.name}. The spot is protected for 24 hours.`);
      return `You defended ${record.name} and drove off the ${gang} collector. Civic reputation +5${reward ? `, reward ₹${reward}` : ''}. The spot is protected for 24 hours.`;
    }

    // join / tax the shake-down
    if (!rangdariEligible(actor)) return 'Joining a rangdari tax needs a gang career or an unlocked underworld. You can still defend the victim or tip the police.';
    const paid = this.collectMoney(record, def, victim, amount);
    if (paid < RANGDARI_MIN) { incident.status = 'resolved'; return `${record.name} had almost nothing to tax. The shake-down fizzled out.`; }
    const sameGang = rangdariGangOf(actor) === gang;
    const { collectorCut, fundCut } = this.settle(record, gang, actor, paid, sameGang ? 40 : 30, 'joined');
    incident.status = 'resolved'; incident.rangdariOutcome = 'joined';
    const heat = Math.max(8, Math.min(15, 8 + Math.floor(paid / 250)));
    this.addHeat(gang, heat, record);
    const identified = this.hooks.crime(actor, 'rangdari', victim?.id);
    if (identified) actor.wanted = Math.max(1, Math.min(5, actor.wanted || 1));
    if (collector) collector.activity = 'Sharing the rangdari tax';
    return `You joined the tax at ${record.name}: ₹${paid} collected, you kept ₹${collectorCut}, ₹${fundCut} to the ${gang} gang fund. Protected for 24 hours. Heat +${heat}.`;
  }

  tick(minutes: number): void {
    const state = this.state;
    if (minutes <= 0 || state.speed <= 0) return;
    const now = state.minutes, day = Math.floor(now / 1440), minute = ((now % 1440) + 1440) % 1440;
    const data = ensureRangdari(state);

    // Expire live shake-downs: unanswered, the collector gets paid.
    for (const incident of state.incidents) {
      if (incident.crimeKind !== 'rangdari' || incident.status !== 'rangdari-live') continue;
      if ((incident.rangdariExpiresAt ?? 0) > now) continue;
      const resolved = incident.rangdariTargetId ? resolveRangdariTarget(state, incident.rangdariTargetId) : undefined;
      const gang = (incident.rangdariGang === 'malwa' ? 'malwa' : 'sarafa') as GangId;
      const collector = incident.suspectId ? state.npcs[incident.suspectId] : undefined;
      incident.status = 'resolved'; incident.rangdariOutcome = 'collected';
      if (!resolved) continue;
      const paid = this.collectMoney(resolved.record, resolved.def, resolved.victim, incident.rangdariAmount ?? rangdariAmount(state, resolved.record.id));
      if (paid >= RANGDARI_MIN) {
        this.settle(resolved.record, gang, collector, paid, 20, 'collected');
        this.addHeat(gang, 8, resolved.record);
        if (collector) collector.activity = 'Collected rangdari hafta';
        this.hooks.news?.('Hafta collected', `${resolved.record.name} paid ₹${paid} rangdari to the ${gang} crew and is protected for 24 hours.`);
      } else {
        resolved.record.cooldownUntil = now + RANGDARI_REFUSAL_COOLDOWN;
        resolved.record.lastOutcome = 'refused';
      }
    }

    // Periodic autonomous shake-downs: busy Rajwada weekend, Sarafa night.
    const weekend = [5, 6].includes(((day % 7) + 7) % 7); // day 0 = Monday
    const slots: { slot: string; targetId: string; gang: GangId }[] = [];
    if (weekend && minute >= 17 * 60 && minute < 19 * 60 + 30) slots.push({ slot: `${day}:rajwada`, targetId: 'rajwada_chaat', gang: 'malwa' });
    if (day % 2 === 0 && minute >= 21 * 60 && minute < 23 * 60 + 30) slots.push({ slot: `${day}:sarafa`, targetId: 'sarafa_vendors', gang: 'sarafa' });
    for (const { slot, targetId, gang } of slots) {
      if (data.lastAutonomousSlot === slot) continue;
      data.lastAutonomousSlot = slot;
      this.startAutonomous(targetId, gang);
    }
  }
}

/** Gang-app / snapshot summary: controlled spots, dues, heat, live incidents. Read-only. */
export function rangdariSummary(state: WorldState, gang?: GangId) {
  const data = state.gangs?.rangdari;
  const now = state.minutes, day = Math.floor(now / 1440);
  const targets = RANGDARI_TARGETS.map(def => {
    const record = data?.targets?.[def.id];
    const protectedUntil = record?.rangdariPaidUntil ?? 0;
    return {
      id: def.id, name: def.name, buildingId: def.buildingId, zone: def.zone, point: def.point,
      territory: def.territory, amount: rangdariAmount(state, def.id),
      controllingGang: record?.controllingGang ?? null,
      rangdariPaidUntil: protectedUntil,
      protected: protectedUntil > now,
      overdue: protectedUntil <= now && (record?.cooldownUntil ?? 0) <= now,
      cooldownUntil: record?.cooldownUntil ?? 0,
      lastCollectionAt: record?.lastCollectionAt ?? null,
      lastOutcome: record?.lastOutcome ?? null,
      collections: record?.collections ?? 0,
      totalCollected: record?.totalCollected ?? 0,
      mine: gang ? record?.controllingGang === gang : false,
    };
  });
  const collections = (data?.collections ?? []).filter(c => !gang || c.gang === gang);
  return {
    targets,
    controlled: targets.filter(t => t.mine && t.protected),
    overdue: targets.filter(t => t.overdue),
    collectedToday: collections.filter(c => Math.floor(c.at / 1440) === day).reduce((sum, c) => sum + c.amount, 0),
    totalCollected: collections.reduce((sum, c) => sum + c.amount, 0),
    heat: gang ? state.gangs?.factions?.[gang]?.heat ?? 0 : 0,
    live: state.incidents
      .filter(i => i.crimeKind === 'rangdari' && i.status === 'rangdari-live')
      .map(i => ({
        id: i.id, targetId: i.rangdariTargetId, gang: i.rangdariGang, amount: i.rangdariAmount,
        zone: i.zone, x: i.x, y: i.y, expiresAt: i.rangdariExpiresAt,
        name: (i.rangdariTargetId && data?.targets?.[i.rangdariTargetId]?.name)
          || RANGDARI_TARGETS.find(t => t.id === i.rangdariTargetId)?.name || i.rangdariTargetId || 'Rangdari',
      })),
  };
}
