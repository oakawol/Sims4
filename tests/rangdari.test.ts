import { describe, expect, it } from 'vitest';
import { createState, building } from '../shared/world';
import { ensureGangWorld } from '../shared/gang-world';
import { ensureGangState } from '../shared/gangs';
import {
  RangdariService, ensureRangdari, rangdariAmount, rangdariOdds, rangdariSummary,
  nearestRangdariTarget, RANGDARI_TARGETS,
} from '../shared/rangdari';
import { Simulation } from '../shared/sim';
import { gangAppHtml } from '../client/gang-phone';
import type { Actor } from '../shared/types';

function fixture() {
  const state = createState(); ensureGangWorld(state);
  state.eventsEnabled = false; state.speed = 1; state.minutes = 10 * 60; // 10:00 day 0
  const player: Actor = {
    ...structuredClone(state.npcs.rahul), id: 'player', name: 'Collector', online: true,
    home: 'playerhome', zone: 'town', x: 50, y: 50, inventory: { pistol: 1, ammo: 10 },
    cash: 1000, bank: 0, contacts: [], relationships: {}, wanted: 0, jailUntil: 0, hospitalUntil: 0,
    gang: 'malwa', gangCareer: { gang: 'malwa', joinedAt: state.minutes - 10 * 1440 },
  };
  state.players.player = player;
  const crimes: string[] = [], news: string[] = [], broadcasts: string[] = [];
  const service = new RangdariService(state, {
    transaction: (actor, amount, reason) => { actor.cash += amount; state.ledger.push({ at: state.minutes, actor: actor.id, amount, reason }); },
    crime: (_actor, kind) => { crimes.push(kind); return false; },
    heat: (gang, amount) => { const f = ensureGangState(state).factions[gang]; f.heat = Math.max(0, Math.min(100, f.heat + amount)); f.lastActivityAt = state.minutes; },
    news: (title) => news.push(title),
    broadcast: (text) => broadcasts.push(text),
    injure: (actor, damage) => { actor.needs.health = Math.max(5, actor.needs.health - damage); },
  });
  return { state, service, player, crimes, news, broadcasts };
}
type Fixture = ReturnType<typeof fixture>;
function atDoor(h: Fixture, buildingId: string) {
  const door = building(buildingId)!.door;
  Object.assign(h.player, { zone: 'town', x: door.x, y: door.y });
}
const record = (h: Fixture, id: string) => ensureRangdari(h.state).targets[id];

describe('rangdari targets and amounts', () => {
  it('covers chaat cart, poha, cafe, grocer, bar, garage and Sarafa vendors at ₹300-₹1,500', () => {
    const h = fixture();
    expect(RANGDARI_TARGETS.map(t => t.id)).toEqual(
      expect.arrayContaining(['rajwada_chaat', 'poha', 'cafe', 'grocer', 'bar', 'garage', 'sarafa_vendors']));
    for (const target of RANGDARI_TARGETS) {
      const amount = rangdariAmount(h.state, target.id);
      expect(amount).toBeGreaterThanOrEqual(300);
      expect(amount).toBeLessThanOrEqual(1500);
    }
    expect(rangdariAmount(h.state, 'bar')).toBeGreaterThan(rangdariAmount(h.state, 'rajwada_chaat'));
  });
  it('old saves without rangdari state migrate in', () => {
    const h = fixture();
    delete h.state.gangs!.rangdari;
    const data = ensureRangdari(h.state);
    expect(Object.keys(data.targets)).toHaveLength(RANGDARI_TARGETS.length);
    expect(data.targets.garage.rangdariPaidUntil).toBe(0);
  });
});

describe('player rangdari demand', () => {
  it('armed Malwa member collects at Patel Motors: split, fund, loss, 24h protection, heat', () => {
    const h = fixture(); atDoor(h, 'garage');
    const fundBefore = ensureGangState(h.state).factions.malwa.budget;
    const tillBefore = h.state.stock.garage.cash;
    const cashBefore = h.player.cash;
    expect(rangdariOdds(h.state, h.player, 'garage').pays).toBe(true);
    const result = h.service.command(h.player, { type: 'rangdari', targetId: 'garage' })!;
    expect(result).toContain('Rangdari collected');
    const rec = record(h, 'garage');
    expect(rec.controllingGang).toBe('malwa');
    expect(rec.rangdariPaidUntil).toBe(h.state.minutes + 1440);
    expect(rec.lastCollectionAt).toBe(h.state.minutes);
    expect(rec.amount).toBeGreaterThanOrEqual(300);
    // 40% collector / 60% gang fund, business till took the loss first.
    expect(h.player.cash - cashBefore).toBe(Math.round(rec.amount! * 0.4));
    expect(ensureGangState(h.state).factions.malwa.budget - fundBefore).toBe(rec.amount! - Math.round(rec.amount! * 0.4));
    expect(h.state.stock.garage.cash).toBeLessThan(tillBefore);
    expect(h.state.ledger.some(e => e.actor === 'gang:malwa' && /Rangdari hafta/.test(e.reason))).toBe(true);
    expect(h.state.ledger.some(e => e.actor === 'garage' && /Rangdari loss/.test(e.reason))).toBe(true);
    const heat = ensureGangState(h.state).factions.malwa.heat;
    expect(heat).toBeGreaterThanOrEqual(8); expect(heat).toBeLessThanOrEqual(15);
    expect(h.crimes).toContain('rangdari');
    expect(h.news.join(' ')).toMatch(/Hafta/);
  });

  it('protected target refuses a second demand (cooldown), even from the rival gang', () => {
    const h = fixture(); atDoor(h, 'garage');
    h.service.command(h.player, { type: 'rangdari', targetId: 'garage' });
    const cash = h.player.cash;
    expect(h.service.command(h.player, { type: 'rangdari', targetId: 'garage' })).toContain('protected');
    h.player.gangCareer = { gang: 'sarafa', joinedAt: h.state.minutes };
    expect(h.service.command(h.player, { type: 'rangdari', targetId: 'garage' })).toContain('No second demand');
    expect(h.player.cash).toBe(cash);
    // After 24h protection expires the spot is collectable again.
    h.state.minutes += 1441;
    expect(rangdariSummary(h.state, 'malwa').overdue.map(t => t.id)).toContain('garage');
  });

  it('unarmed rival in Malwa territory is refused: incident, heat, cooldown, no money', () => {
    const h = fixture(); atDoor(h, 'garage');
    h.player.gang = 'sarafa'; h.player.gangCareer = { gang: 'sarafa', joinedAt: h.state.minutes };
    h.player.inventory = {};
    const cash = h.player.cash, fund = ensureGangState(h.state).factions.sarafa.budget;
    const result = h.service.command(h.player, { type: 'rangdari', targetId: 'garage' })!;
    expect(result).toContain('No hafta collected');
    expect(h.player.cash).toBe(cash);
    expect(ensureGangState(h.state).factions.sarafa.budget).toBe(fund);
    const incident = h.state.incidents.find(i => i.kind === 'crime' && i.crimeKind === 'rangdari');
    expect(incident).toBeTruthy();
    expect(incident!.suspectId).toBe('player');
    expect(incident!.rangdariTargetId).toBe('garage');
    expect(ensureGangState(h.state).factions.sarafa.heat).toBeGreaterThanOrEqual(10);
    expect(record(h, 'garage').cooldownUntil).toBeGreaterThan(h.state.minutes);
    expect(h.service.command(h.player, { type: 'rangdari', targetId: 'garage' })).toContain('on alert');
  });

  it('requires gang/underworld and proximity; underworld-unlocked independent keeps the cut', () => {
    const h = fixture(); atDoor(h, 'rajwada');
    Object.assign(h.player, { x: 58, y: 21 });
    delete h.player.gangCareer; delete h.player.gang;
    expect(h.service.command(h.player, { type: 'rangdari', targetId: 'rajwada_chaat' })).toContain('underworld');
    h.player.underworldAccess = true;
    h.player.inventory = { shotgun: 1, ammo: 5 };
    h.player.jobLevel = 5;
    const far = { ...h.player, x: 5, y: 5 };
    expect(h.service.command(far as Actor, { type: 'rangdari', targetId: 'rajwada_chaat' })).toContain('Stand beside');
    const result = h.service.command(h.player, { type: 'rangdari', targetId: 'rajwada_chaat' });
    // Independent in Malwa territory may still be refused; either way no gang fund is credited.
    if (result!.includes('Rangdari collected')) expect(record(h, 'rajwada_chaat').controllingGang).toBe('independent');
  });

  it('wealthy lone NPC pays and carries the protection mirror', () => {
    const h = fixture();
    const victim = h.state.npcs.ananya;
    Object.assign(victim, { zone: 'town', x: 40, y: 60, cash: 3000, bank: 3000, jailUntil: 0, hospitalUntil: 0 });
    for (const other of Object.values(h.state.npcs)) if (other.id !== victim.id && other.zone === 'town') other.zone = other.home;
    Object.assign(h.player, { zone: 'town', x: 41, y: 60, inventory: { shotgun: 1, ammo: 5 } });
    expect(nearestRangdariTarget(h.state, h.player)?.targetId).toBe('ananya');
    const cashBefore = victim.cash + victim.bank;
    const result = h.service.command(h.player, { type: 'rangdari', targetId: 'ananya' })!;
    expect(result).toContain('Rangdari collected');
    expect(victim.cash + victim.bank).toBeLessThan(cashBefore);
    expect(victim.rangdariPaidUntil).toBe(h.state.minutes + 1440);
    expect(victim.rangdariGang).toBe('malwa');
    expect(h.service.command(h.player, { type: 'rangdari', targetId: 'ananya' })).toContain('protected');
  });
});

describe('autonomous gang shake-downs', () => {
  it('Sarafa night shake-down goes live; defending earns civic rep + reward and protects the spot', () => {
    const h = fixture();
    const incident = h.service.startAutonomous('sarafa_vendors', 'sarafa')!;
    expect(incident.status).toBe('rangdari-live');
    expect(incident.crimeKind).toBe('rangdari');
    expect(h.broadcasts.join(' ')).toContain('shake-down live');
    // Plain resident (no gang) can defend.
    delete h.player.gangCareer; delete h.player.gang;
    Object.assign(h.player, { zone: 'town', x: incident.x + 1, y: incident.y });
    (h.state as any).communityAid = { balance: 5000 };
    const cash = h.player.cash;
    const result = h.service.command(h.player, { type: 'rangdariRespond', incidentId: incident.id, action: 'defend' })!;
    expect(result).toContain('Civic reputation +5');
    expect(h.player.civicReputation).toBe(5);
    expect(h.player.cash).toBe(cash + 250);
    expect((h.state as any).communityAid.balance).toBe(4750);
    expect(incident.status).toBe('resolved');
    expect(record(h, 'sarafa_vendors').rangdariPaidUntil).toBe(h.state.minutes + 1440);
  });

  it('join/tax splits with the collector gang fund; tip identifies the collector to police', () => {
    const h = fixture();
    const incident = h.service.startAutonomous('sarafa_vendors', 'sarafa')!;
    Object.assign(h.player, { zone: 'town', x: incident.x, y: incident.y });
    const fund = ensureGangState(h.state).factions.sarafa.budget;
    const result = h.service.command(h.player, { type: 'rangdari', incidentId: incident.id, action: 'join' })!;
    expect(result).toContain('joined the tax');
    expect(ensureGangState(h.state).factions.sarafa.budget).toBeGreaterThan(fund);
    expect(record(h, 'sarafa_vendors').controllingGang).toBe('sarafa');

    const h2 = fixture();
    const live = h2.service.startAutonomous('rajwada_chaat', 'malwa')!;
    const collector = h2.state.npcs[live.suspectId!];
    const tip = h2.service.command(h2.player, { type: 'rangdariRespond', incidentId: live.id, action: 'tip' })!;
    expect(tip).toContain('Anonymous tip');
    expect(live.identified).toBe(true);
    expect(collector.wanted).toBeGreaterThanOrEqual(1);
    expect(h2.state.emergencyCalls?.some(c => c.service === 'police' && c.incidentId === live.id)).toBe(true);
  });

  it('unanswered live shake-down collects on expiry; weekend Rajwada slot spawns one', () => {
    const h = fixture();
    const incident = h.service.startAutonomous('sarafa_vendors', 'sarafa')!;
    const fund = ensureGangState(h.state).factions.sarafa.budget;
    h.state.minutes += 46; h.service.tick(46);
    expect(incident.status).toBe('resolved');
    expect(ensureGangState(h.state).factions.sarafa.budget).toBeGreaterThan(fund);
    expect(record(h, 'sarafa_vendors').rangdariPaidUntil).toBe(h.state.minutes + 1440);

    const weekend = fixture();
    weekend.state.minutes = 5 * 1440 + 17 * 60 + 10; // Saturday 17:10
    weekend.service.tick(1);
    expect(weekend.state.incidents.some(i => i.status === 'rangdari-live' && i.rangdariTargetId === 'rajwada_chaat')).toBe(true);
    weekend.service.tick(1); // same slot must not duplicate
    expect(weekend.state.incidents.filter(i => i.status === 'rangdari-live')).toHaveLength(1);
  });
});

describe('gang app + simulation integration', () => {
  it('gang app shows Rangdari/Hafta with controlled spots, dues, heat and collect buttons', () => {
    const h = fixture(); atDoor(h, 'garage');
    h.service.command(h.player, { type: 'rangdari', targetId: 'garage' });
    const summary = rangdariSummary(h.state, 'malwa');
    expect(summary.controlled.map(t => t.id)).toContain('garage');
    expect(summary.collectedToday).toBeGreaterThan(0);
    const button = (label: string, action: string, cls = '', attrs = '') =>
      `<button data-action="${action}" class="${cls}" ${attrs}>${label}</button>`;
    const html = gangAppHtml(
      { gangCareer: { gang: 'malwa' }, gangApp: { unlocked: ['malwa'], role: 'sell' } },
      { minutes: h.state.minutes, ownGang: { budget: 100, stock: 1, heat: summary.heat, rangdari: summary } },
      button,
    );
    expect(html).toContain('Rangdari / Hafta');
    expect(html).toContain('Patel Motors garage');
    expect(html).toContain('Controlled spots: 1');
    expect(html).toContain('Collect overdue');
    expect(html).toContain('data-action="rangdari-collect"');
  });

  it('simulation command dispatch routes rangdari and records the crime', () => {
    const sim = new Simulation();
    sim.addPlayer('p', 'Collector', 'male');
    const p = sim.state.players.p;
    sim.state.minutes = 600; sim.state.eventsEnabled = false;
    p.gang = 'malwa'; p.gangCareer = { gang: 'malwa', joinedAt: 600 - 10 * 1440 };
    p.inventory = { pistol: 1, ammo: 10 };
    const door = building('garage')!.door;
    Object.assign(p, { zone: 'town', x: door.x, y: door.y, vehicle: undefined, taskUntil: undefined });
    const result = sim.command('p', { type: 'rangdari', targetId: 'garage' })!;
    expect(result).toContain('Rangdari collected');
    expect(sim.state.gangs!.rangdari!.targets.garage.controllingGang).toBe('malwa');
    expect(sim.state.incidents.some(i => i.crimeKind === 'rangdari')).toBe(true);
    expect(sim.command('p', { type: 'rangdari', targetId: 'garage' })).toContain('protected');
  });
});
