import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { RelationshipsService } from '../shared/relationships';
import {
  createMatch, datingTick, ensureDating, npcDilSeEligible, tickNpcDilSe,
} from '../shared/dating';
import type { Actor } from '../shared/types';

function freeNpc(sim: Simulation, gender: 'male' | 'female', home: string): Actor {
  const npc = Object.values(sim.state.npcs).find(n =>
    n.gender === gender && !n.marriedTo && !n.gangResident && n.id !== 'civic_pujari')!;
  Object.assign(npc, {
    age: 28, home, zone: home, x: 10, y: 15, activity: 'Relaxing',
    shift: undefined, npcRoster: undefined, workplace: '', job: 'Software developer',
    vehicle: undefined, taxiRideId: undefined, urgentNeed: undefined, taskUntil: undefined,
    jailUntil: 0, hospitalUntil: 0, online: true, cash: 20000, bank: 20000,
  });
  delete npc.householdId; delete npc.marriedTo; delete npc.childrenEligible;
  npc.needs = { ...npc.needs, health: 90, energy: 90, social: 60 };
  return npc;
}

function setup() {
  const sim = new Simulation();
  sim.state.minutes = 5 * 1440 + 960; // Day 6, 16:00
  sim.state.eventsEnabled = false;
  const a = freeNpc(sim, 'male', 'home_police');
  const b = freeNpc(sim, 'female', 'home_lake');
  for (const [x, y] of [[a, b], [b, a]] as const)
    x.relationships[y.id] = { trust: 55, affection: 35, attraction: 55, status: 'acquaintance', memories: [] };
  ensureDating(sim.state);
  const goals: string[] = [];
  const service = new RelationshipsService(sim.state, {
    goal(p, z, point, activity) { goals.push(`${p.id}:${z}:${activity}`); Object.assign(p, { zone: z, x: point.x, y: point.y, activity }); },
    props: z => sim.state.furniture[z] || [], say() {}, stop() {},
    transaction(p, amount) { p.cash += amount; },
  });
  return { sim, a, b, service, goals };
}

describe('autonomous NPC DilSe dating → partner → wedding', () => {
  it('only single adults 21–59 are eligible (kid/teen/elder/gang/married excluded)', () => {
    const { sim, a } = setup();
    expect(npcDilSeEligible(sim.state, a)).toBe(true);
    a.age = 21; // 21-year-old worker is an adult, not a teen
    expect(npcDilSeEligible(sim.state, a)).toBe(true);
    for (const age of [10, 17, 20, 60, 75]) {
      a.age = age;
      expect(npcDilSeEligible(sim.state, a)).toBe(false);
    }
    a.age = 28; (a as any).ageGroup = 'teen';
    expect(npcDilSeEligible(sim.state, a)).toBe(false);
    delete (a as any).ageGroup; (a as any).lifeStage = 'elder';
    expect(npcDilSeEligible(sim.state, a)).toBe(false);
    delete (a as any).lifeStage; a.marriedTo = 'someone';
    expect(npcDilSeEligible(sim.state, a)).toBe(false);
    delete a.marriedTo; (a as any).gangResident = { gang: 'malwa', duty: 'runner' };
    expect(npcDilSeEligible(sim.state, a)).toBe(false);
  });

  it('NPC swipes on their own and matches when the other side accepts', () => {
    const { sim, a, b } = setup();
    // Only the pair is eligible, so the autonomous swipe is deterministic.
    for (const npc of Object.values(sim.state.npcs))
      if (npc.id !== a.id && npc.id !== b.id) npc.age = 10;
    tickNpcDilSe(sim.state, true);
    const swipe = sim.state.dating!.swipes.find(s => s.autonomous);
    expect(swipe).toBeTruthy();
    expect([a.id, b.id]).toContain(swipe!.fromId);
    expect([a.id, b.id]).toContain(swipe!.toId);
    // Reviewed once phone-free after the delay — never instant.
    sim.state.minutes += 60;
    datingTick(sim.state);
    const match = sim.state.dating!.matches.find(m => m.autonomous);
    expect(match).toBeTruthy();
    expect(match!.participantIds.sort()).toEqual([a.id, b.id].sort());
  });

  it('chats and real dates progress the couple to Partner', () => {
    const { sim, a, b } = setup();
    // Isolate this couple so no other autonomous matches slow the loop.
    for (const npc of Object.values(sim.state.npcs))
      if (npc.id !== a.id && npc.id !== b.id) npc.age = 10;
    const match = createMatch(sim.state, a.id, b.id);
    match.autonomous = true;
    for (let step = 0; step < 90 && match.stage !== 'partner'; step++) {
      sim.state.minutes += 100;
      tickNpcDilSe(sim.state, true);
      datingTick(sim.state);
      if (match.meetup?.status === 'accepted') {
        // Both travel to the venue; the social plan socialises and finishes.
        const venue = match.meetup.buildingId || match.meetup.venueId;
        for (const p of [a, b]) Object.assign(p, { zone: venue, x: 12, y: 14 });
        const plan = sim.state.socialPlans!.find(pl => pl.id.startsWith(`dilse-${match.id}-`) && !['finished', 'cancelled'].includes(pl.phase));
        if (plan) plan.phase = 'finished';
        datingTick(sim.state);
      }
    }
    expect(match.stage).toBe('partner');
    expect(match.messages.length).toBeGreaterThanOrEqual(20);
    expect(match.meetupsDone).toBeGreaterThanOrEqual(3);
    expect(a.relationships[b.id].status).toBe('dating');
    expect(a.relationships[b.id].affection).toBeGreaterThanOrEqual(70);
    expect(a.relationships[b.id].trust).toBeGreaterThanOrEqual(65);
  });

  it('partner couple travels to the venue, proposes with a bought ring, live wedding + shared home + children eligible', () => {
    const { sim, a, b, service, goals } = setup();
    const match = createMatch(sim.state, a.id, b.id);
    match.autonomous = true; match.stage = 'partner'; match.meetupsDone = 3;
    for (const [x, y] of [[a, b], [b, a]] as const)
      x.relationships[y.id] = { trust: 85, affection: 90, attraction: 80, status: 'dating', memories: [] };
    const fundsBefore = a.cash + a.bank + b.cash + b.bank;

    // Apart: a proposal trip to the wedding venue is planned.
    service.tick();
    const plan = sim.state.socialPlans!.find(pl => pl.id.startsWith('dilse-proposal-'));
    expect(plan).toBeTruthy();
    expect(['rajwada', 'mandir', 'masjid']).toContain(plan!.buildingId);
    expect(a.marriedTo).toBeUndefined();

    // Together at the venue: ring bought, proposal accepted, ceremony live.
    for (const p of [a, b]) Object.assign(p, { zone: plan!.buildingId, x: 12, y: 14, activity: 'Relaxing' });
    sim.state.minutes += 5;
    service.tick();
    expect(a.marriedTo).toBe(b.id); expect(b.marriedTo).toBe(a.id);
    expect(match.engagedAt).toBeTruthy();
    expect(fundsBefore - (a.cash + a.bank + b.cash + b.bank)).toBe(2500); // wedding ring
    expect(a.home).toBe(b.home);
    expect(['home_police', 'home_lake']).toContain(a.home);
    expect(a.householdId).toBeTruthy(); expect(a.householdId).toBe(b.householdId);
    expect(sim.state.households![a.householdId!].married).toBe(true);
    expect(a.childrenEligible).toBe(true); expect(b.childrenEligible).toBe(true);

    const wedding = sim.state.activeWedding!;
    expect(wedding).toBeTruthy();
    expect(wedding.spouseIds.sort()).toEqual([a.id, b.id].sort());
    expect(wedding.guestIds.length).toBeGreaterThanOrEqual(6);
    expect(wedding.guestIds.length).toBeLessThanOrEqual(10);
    if (wedding.venueId !== 'masjid') {
      expect(wedding.officiantId).toBe('civic_pujari');
      expect(goals.some(g => g.startsWith('civic_pujari:'))).toBe(true);
    }
    expect(sim.state.news[0].title).toContain('shaadi');
    expect(sim.state.indoreGram?.posts[0].caption).toContain('Shaadi');

    // Ceremony finishes; activeWedding clears; nobody is deleted.
    sim.state.minutes += 200; service.tick();
    expect(wedding.phase).toBe('finished');
    expect(sim.state.activeWedding).toBeUndefined();
    expect(sim.state.npcs[a.id]).toBeTruthy(); expect(sim.state.npcs[b.id]).toBeTruthy();
  });
});
