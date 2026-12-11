import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building, TOWN } from '../shared/world';
import {
  ensureElection, MAYOR_DAILY_SALARY, MAYOR_GUARD_IDS, MAYOR_HOUSE_ID,
  MAYOR_SUV_COLOR, MAYOR_SUV_IDS, payMayorDailySalary,
} from '../shared/elections';

function simAt(day: number, minute = 600) {
  const sim = new Simulation();
  sim.state.minutes = day * 1440 + minute;
  sim.state.speed = 1;
  sim.state.players.p1 = { ...sim.state.npcs.rahul, id: 'p1', online: true, zone: 'town', x: 10, y: 27 } as any;
  sim.state.hostId = 'p1';
  return sim;
}
function boothSpot(sim: Simulation) {
  const booth = sim.state.furniture.election_bhavan.find(p => p.kind === 'voting_booth')!;
  return { booth, x: booth.x + (booth.w || 1) / 2, y: booth.y + (booth.h || 1) + 0.8 };
}

describe('election overhaul', () => {
  it('strictly two parties: BJP and Congress only', () => {
    const sim = simAt(14, 600);
    const e = ensureElection(sim.state);
    expect(Object.keys(e.candidates).sort()).toEqual(['bjp', 'congress']);
    const { x, y } = boothSpot(sim);
    Object.assign(sim.state.players.p1, { zone: 'election_bhavan', x, y });
    expect(sim.command('p1', { type: 'vote', party: 'aap' })).toContain('BJP or Congress');
    expect(sim.command('p1', { type: 'vote', party: 'bjp' })).toContain('Vote cast');
    expect(e.votedActorIds?.p1).toBe('bjp');
  });

  it('booth interact prompt is voting, never WorkPlace or Shops', () => {
    const sim = simAt(14, 600);
    const { booth, x, y } = boothSpot(sim);
    Object.assign(sim.state.players.p1, { zone: 'election_bhavan', x, y });
    const text = sim.command('p1', { type: 'interact', propId: booth.id }) || '';
    expect(text).toContain('Press [1] to vote for BJP | Press [2] to vote for Congress');
    expect(text).not.toMatch(/WorkPlace|Shops/);
    // Not polling day: accurate status, still no WorkPlace.
    const sim2 = simAt(3, 600);
    const spot2 = boothSpot(sim2);
    Object.assign(sim2.state.players.p1, { zone: 'election_bhavan', x: spot2.x, y: spot2.y });
    const text2 = sim2.command('p1', { type: 'interact', propId: spot2.booth.id }) || '';
    expect(text2).toContain('polling day');
    expect(text2).not.toMatch(/WorkPlace|Shops/);
  });

  it('vote requires standing near a booth inside Election Bhavan', () => {
    const sim = simAt(14, 600);
    Object.assign(sim.state.players.p1, { zone: 'election_bhavan', x: 12, y: 16 });
    expect(sim.command('p1', { type: 'vote', party: 'bjp' })).toContain('voting booth');
    const door = building('election_bhavan')!.door;
    Object.assign(sim.state.players.p1, { zone: 'town', x: door.x, y: door.y });
    expect(sim.command('p1', { type: 'vote', party: 'bjp' })).toContain('voting booth');
  });

  it('100% NPC turnout including gang, police, jail and hospital', () => {
    const sim = simAt(14, 480);
    const e = ensureElection(sim.state);
    sim.tick(0.1); // enter polling, snapshot eligible NPCs
    const npcIds = Object.keys(sim.state.npcs);
    expect(e.eligibleNpcIds?.length).toBe(npcIds.length);
    // One jailed, one hospitalised: catch-up ballots must cover them.
    const jailed = Object.values(sim.state.npcs).find(a => !a.gangResident && a.job !== 'Police officer')!;
    jailed.jailUntil = sim.state.minutes + 5000;
    const sick = Object.values(sim.state.npcs).find(a => a.id !== jailed.id && !a.gangResident)!;
    sick.hospitalUntil = sim.state.minutes + 5000;
    // Run polling day through close of polls.
    sim.state.minutes = 14 * 1440 + 1066;
    sim.tick(1);
    const npcVoted = npcIds.filter(id => e.votedActorIds?.[id]);
    expect(npcVoted.length).toBe(npcIds.length);
    expect(e.votes.bjp + e.votes.congress).toBeGreaterThanOrEqual(npcIds.length);
    // Gang loyalty: Sarafa -> Congress, Malwa -> BJP.
    for (const a of Object.values(sim.state.npcs).filter(v => v.gangResident)) {
      expect(e.votedActorIds?.[a.id]).toBe(a.gangResident!.gang === 'sarafa' ? 'congress' : 'bjp');
    }
  });

  it('next-morning Indore Post announces winner, counts and Mayor once', () => {
    const sim = simAt(14, 1140);
    const e = ensureElection(sim.state);
    e.eligibleNpcIds = [];
    e.votes = { bjp: 31, congress: 47 };
    e.votedBy = Array.from({ length: 78 }, (_, i) => `v${i}`);
    sim.state.minutes = 14 * 1440 + 1199;
    sim.tick(2); // counting ends, result settled, no news yet
    expect(e.lastResult?.winner).toBe('congress');
    expect(sim.state.news.some(n => n.title.includes('Indore Post'))).toBe(false);
    sim.state.minutes = 15 * 1440 + 500; // next morning after 8am
    sim.tick(1);
    const posts = sim.state.news.filter(n => n.title.includes('Indore Post'));
    expect(posts).toHaveLength(1);
    expect(posts[0].title).toContain('Congress');
    expect(posts[0].body).toContain('BJP 31');
    expect(posts[0].body).toContain('Congress 47');
    expect(posts[0].body).toContain(e.candidates.congress.name);
    sim.tick(5);
    expect(sim.state.news.filter(n => n.title.includes('Indore Post'))).toHaveLength(1);
  });

  it('Mayor lives at Mayor House (not Community Aid), old Mayor vacates', () => {
    const sim = simAt(0);
    expect(building(MAYOR_HOUSE_ID)?.name).toBe('Mayor House');
    expect(TOWN.buildings.some(b => b.id === MAYOR_HOUSE_ID)).toBe(true);
    const mayor = sim.state.npcs[ensureElection(sim.state).mayorId];
    expect(mayor.home).toBe(MAYOR_HOUSE_ID);
    expect(mayor.home).not.toBe('community_aid');
    expect(mayor.sleepBedId).toBe(`${MAYOR_HOUSE_ID}:bed1`);
    expect(mayor.salary).toBe(MAYOR_DAILY_SALARY);
    const loser = sim.state.npcs.freelancer_1;
    expect(loser.home).not.toBe(MAYOR_HOUSE_ID);
    expect(loser.home).not.toBe('community_aid');
  });

  it('Z+ guards in black suits and black SUVs at Mayor House', () => {
    const sim = simAt(0, 600);
    sim.tick(1);
    for (const id of MAYOR_GUARD_IDS) {
      const guard = sim.state.npcs[id];
      expect(guard, id).toBeTruthy();
      expect(guard.job).toBe('Z+ Security Guard');
      expect(guard.home).toBe(MAYOR_HOUSE_ID);
      expect(guard.color).toBe(0x111111);
      expect(guard.outfitId).toBe('uniform-zplus');
      expect(guard.salary).toBeGreaterThan(0);
      expect(guard.sleepBedId).toContain(MAYOR_HOUSE_ID);
    }
    for (const id of MAYOR_SUV_IDS) {
      const suv = sim.state.vehicles.find(v => v.id === id)!;
      expect(suv, id).toBeTruthy();
      expect(suv.kind).toBe('suv');
      expect(suv.color).toBe(MAYOR_SUV_COLOR);
      expect(suv.color).toBe(0x111111);
      expect(suv.parking?.buildingId).toBe(MAYOR_HOUSE_ID);
    }
  });

  it('Mayor salary is exactly Rs2000/day from Community Aid with ledger', () => {
    const sim = simAt(2, 600);
    const e = ensureElection(sim.state);
    const mayor = sim.state.npcs[e.mayorId];
    const aid = sim.state.communityAid;
    aid.balance = 10000;
    const cashBefore = mayor.cash;
    // Gross 2000 from fund, salary tax (BJP 4% = 80) retained back,
    // PF 2% = 40: Mayor nets 1880, fund net spend 1920.
    expect(payMayorDailySalary(sim.state)).toBe(2000);
    expect(aid.balance).toBe(8080);
    expect(mayor.cash).toBe(cashBefore + 1880);
    expect(aid.ledger.some((l: any) => l.reason === 'Mayor Daily Salary (Community Aid Fund)' && l.amount === 2000)).toBe(true);
    expect(aid.ledger.some((l: any) => l.reason === 'Salary tax retained' && l.amount === 80)).toBe(true);
    expect(sim.state.ledger.some(l => l.actor === mayor.id && l.amount === 1880
      && /Mayor Daily Salary/.test(l.reason))).toBe(true);
    // Same day again: no double pay.
    expect(payMayorDailySalary(sim.state)).toBe(0);
    expect(aid.balance).toBe(8080);
    // Short fund: borrows from community bank, full gross still paid.
    sim.state.minutes += 1440;
    aid.balance = 500; const debtBefore = aid.debt;
    expect(payMayorDailySalary(sim.state)).toBe(2000);
    expect(aid.debt).toBe(debtBefore + 1500);
    expect(aid.balance).toBe(80);
    expect(e.mayorSalaryShortfall).toBe(0);
  });
});
