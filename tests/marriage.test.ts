import { describe, expect, it } from 'vitest';
import { RelationshipsService, marriageEligibility } from '../shared/relationships';
import { Simulation } from '../shared/sim';
import { settleRent } from '../shared/housing';
import { SHOP_ITEMS } from '../shared/world';
import { SHOP_LOCATIONS } from '../shared/restaurant';

function setup() {
  const sim = new Simulation();
  const a = sim.addPlayer('a', 'Aviral', 'male');
  sim.state.minutes = 5 * 1440 + 960; sim.state.eventsEnabled = false;
  const b = Object.values(sim.state.npcs).find(n => n.gender === 'female' && !n.marriedTo && !n.gangResident)!;
  for (const p of [a, b]) Object.assign(p, { age: 26, zone: 'playerhome', x: 10, y: 15, activity: 'Relaxing', shift: undefined, workplace: '', job: 'Unemployed', vehicle: undefined, taxiRideId: undefined, urgentNeed: undefined, taskUntil: undefined, jailUntil: 0, hospitalUntil: 0, online: true });
  b.home = 'home_lake'; delete b.householdId; delete a.householdId;
  a.relationships[b.id] = { trust: 80, affection: 85, attraction: 80, status: 'dating', memories: [] };
  b.relationships[a.id] = { trust: 80, affection: 85, attraction: 80, status: 'dating', memories: [] };
  const goals: string[] = [];
  const service = new RelationshipsService(sim.state, {
    goal(p, z, point, activity) { goals.push(`${p.id}:${z}:${activity}`); Object.assign(p, { zone: z, x: point.x, y: point.y, activity }); },
    props: z => sim.state.furniture[z] || [], say() {}, stop() {},
    transaction(p, amount) { p.cash += amount; },
  });
  return { sim, a, b, service, goals };
}

describe('marriage proposal + wedding + joint household', () => {
  it('ring is buyable at Joshi Jewellery', () => {
    expect(SHOP_ITEMS.wedding_ring.price).toBeGreaterThan(0);
    expect(SHOP_LOCATIONS.wedding_ring).toEqual(['poha']);
  });

  it('requires Partner stage or dating affection 75+ trust 65+, and a ring', () => {
    const { sim, a, b, service } = setup();
    b.relationships[a.id].affection = 50; a.relationships[b.id].affection = 50;
    expect(marriageEligibility(sim.state, a, b).ready).toBe(false);
    expect(service.proposeMarriage(a, b)).toContain('affection 75');
    b.relationships[a.id].affection = 85; a.relationships[b.id].affection = 85;
    expect(service.proposeMarriage(a, b)).toContain('ring kharido');
    expect(a.marriedTo).toBeUndefined();
  });

  it('NPC accepts, wedding gathers guests, spouses share home/household', () => {
    const { sim, a, b, service, goals } = setup();
    a.inventory.wedding_ring = 1;
    const text = service.proposeMarriage(a, b, 'rajwada');
    expect(text).toContain('Shaadi ho gayi');
    expect(a.marriedTo).toBe(b.id); expect(b.marriedTo).toBe(a.id);
    expect(a.marriedAt).toBe(sim.state.minutes); expect(b.marriedAt).toBe(sim.state.minutes);
    expect(a.relationships[b.id].status).toBe('married');
    expect(b.home).toBe(a.home);
    expect(a.householdId).toBeTruthy(); expect(a.householdId).toBe(b.householdId);
    const household = sim.state.households![a.householdId!];
    expect(household.married).toBe(true); expect(household.billsSplit).toBe(true);
    expect(a.inventory.wedding_ring).toBe(0);
    const wedding = sim.state.weddings!.at(-1)!;
    expect(wedding.venueId).toBe('rajwada');
    expect(wedding.guestIds.length).toBeGreaterThanOrEqual(6);
    expect(wedding.guestIds.length).toBeLessThanOrEqual(10);
    expect(goals.some(g => g.startsWith(`${b.id}:rajwada`))).toBe(true);
    expect(sim.state.news[0].title).toContain('shaadi');
    expect(sim.state.indoreGram?.posts[0].caption).toContain('Shaadi');
    // Ceremony progresses and finishes; nobody is deleted.
    sim.state.minutes += 25; service.tick();
    expect(wedding.phase).toBe('celebrating');
    sim.state.minutes += 120; service.tick();
    expect(wedding.phase).toBe('finished');
    expect(sim.state.npcs[b.id]).toBeTruthy();
  });

  it('co-op player must explicitly accept; command path works', () => {
    const { sim, a, b, service } = setup();
    delete a.relationships[b.id]; delete b.relationships[a.id];
    const c = sim.addPlayer('c', 'Cara', 'female');
    Object.assign(c, { age: 25, zone: a.zone, x: a.x, y: a.y, activity: 'Relaxing', shift: undefined, workplace: '', job: 'Unemployed', online: true, jailUntil: 0, hospitalUntil: 0 });
    c.home = 'home_lake'; delete c.householdId;
    a.relationships[c.id] = { trust: 90, affection: 90, attraction: 90, status: 'dating', memories: [] };
    c.relationships[a.id] = { trust: 90, affection: 90, attraction: 90, status: 'dating', memories: [] };
    a.inventory.wedding_ring = 1;
    const text = service.command(a, { type: 'proposeMarriage', targetId: c.id, venueId: 'mandir' });
    expect(text).toContain('proposal');
    expect(a.marriedTo).toBeUndefined();
    const invite = sim.state.invitations!.at(-1)!;
    expect(invite.kind).toBe('marriage'); expect(invite.buildingId).toBe('mandir');
    service.command(c, { type: 'invitationRespond', invitationId: invite.id, accept: true });
    expect(a.marriedTo).toBe(c.id); expect(c.home).toBe(a.home);
    expect(sim.state.weddings!.at(-1)!.venueId).toBe('mandir');
  });

  it('rent splits half-half and bigger-home upgrade uses joint funds', () => {
    const { sim, a, b, service } = setup();
    a.inventory.wedding_ring = 1;
    service.proposeMarriage(a, b);
    a.cash = 5000; a.bank = 5000; b.cash = 5000; b.bank = 5000;
    a.rentDue = sim.state.minutes;
    const before = [a.cash + a.bank, b.cash + b.bank];
    settleRent(sim.state, a, { transaction(p, amount) { p.cash += amount; }, say() {} });
    expect(before[0] - (a.cash + a.bank)).toBeGreaterThan(0);
    expect(before[1] - (b.cash + b.bank)).toBeGreaterThan(0);
    expect((before[0] - (a.cash + a.bank)) + (before[1] - (b.cash + b.bank))).toBe(1800);
    // Joint account + upgrade
    const jointId = 'joint-test';
    sim.state.jointAccounts![jointId] = { id: jointId, memberIds: [a.id, b.id], balance: 30000, active: true, createdAt: sim.state.minutes, transactions: [] };
    a.jointAccountId = b.jointAccountId = jointId;
    const text = service.command(a, { type: 'householdUpgrade', homeId: 'home_sale' });
    expect(text).toContain('Mubarak');
    expect(a.home).toBe('home_sale'); expect(b.home).toBe('home_sale');
    expect(sim.state.jointAccounts![jointId].balance).toBe(5000);
    expect(sim.state.households![a.householdId!].homeId).toBe('home_sale');
  });
});
