import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building, migrateLayouts } from '../shared/world';
import { ensureAidHousing, aidBeds, aidResidents } from '../shared/community-aid-housing';
import { counterHint } from '../shared/counter-hint';
import { shopPanelKindForZone } from '../client/shop-panel';
import { aidAppHtml } from '../client/aid-app';

describe('Community Aid Bhavan dormitory', () => {
  it('is a residence + aid office interior, not Patel Motors', () => {
    const b = building('community_aid')!;
    expect(b.kind).toBe('aid');
    const props = b.interior.props;
    expect(props.some(p => p.kind === 'vehicle' || p.kind === 'workbench')).toBe(false);
    expect(props.some(p => /Patel|Repair bay|Parts and equipment/.test(p.name))).toBe(false);
    expect(props.find(p => p.id === 'community_aid:counter')?.name).toContain('Community Aid service desk');
    expect(props.filter(p => p.kind === 'bed').length).toBeGreaterThanOrEqual(24);
    expect(props.filter(p => p.kind === 'toilet').length).toBeGreaterThanOrEqual(2);
    expect(props.some(p => p.kind === 'shower')).toBe(true);
    expect(props.some(p => /kitchen/i.test(p.name))).toBe(true);
    expect(props.some(p => /Common room sofa/.test(p.name))).toBe(true);
    expect(props.some(p => /notice board/i.test(p.name))).toBe(true);
    expect(props.some(p => /Waiting benches/.test(p.name))).toBe(true);
  });

  it('migrates the old garage-template interior out of existing saves', () => {
    const sim = new Simulation();
    sim.state.furniture.community_aid = [
      { id: 'community_aid:vehicle', kind: 'vehicle', name: 'Repair bay', x: 9, y: 4, w: 4, h: 5 },
      { id: 'community_aid:workbench', kind: 'workbench', name: 'Vehicle service tools', x: 3, y: 4, w: 4, h: 1 },
      { id: 'community_aid:pujari-bed', kind: 'bed', name: 'Pujari reserved bed', x: 5, y: 13, w: 2, h: 3, bedReservedFor: 'civic_pujari' },
    ] as any;
    expect(migrateLayouts(sim.state)).toBe(true);
    const props = sim.state.furniture.community_aid;
    expect(props.some(p => p.kind === 'vehicle' || p.kind === 'workbench')).toBe(false);
    expect(props.filter(p => p.kind === 'bed').length).toBeGreaterThanOrEqual(24);
  });

  it('every unemployed resident lives there with a reserved bed', () => {
    const sim = new Simulation();
    const npcs = Object.values(sim.state.npcs).filter(a => !a.gangResident).slice(0, 20);
    for (const npc of npcs) { npc.job = 'Unemployed'; npc.workplace = ''; }
    ensureAidHousing(sim.state);
    const residents = aidResidents(sim.state);
    const beds = aidBeds(sim.state);
    expect(beds.length).toBeGreaterThanOrEqual(residents.length);
    for (const resident of residents) {
      expect(resident.home).toBe('community_aid');
      const bed = beds.find(b => b.id === resident.sleepBedId);
      expect(bed?.bedReservedFor).toBe(resident.id);
    }
    expect(sim.state.npcs.civic_mayor.home).toBe('mayor_house');
  });

  it('moves out on getting a job and back in on losing it', () => {
    const sim = new Simulation();
    const npc = Object.values(sim.state.npcs).find(a => a.job === 'Unemployed')!;
    expect(npc.home).toBe('community_aid');
    npc.job = 'Software developer'; npc.workplace = 'office';
    ensureAidHousing(sim.state);
    expect(npc.home).not.toBe('community_aid');
    expect(npc.aidEnrolled).toBe(false);
    npc.job = 'Unemployed'; npc.workplace = '';
    ensureAidHousing(sim.state);
    expect(npc.home).toBe('community_aid');
    expect(aidBeds(sim.state).find(b => b.id === npc.sleepBedId)?.bedReservedFor).toBe(npc.id);
  });

  it('E at the service desk opens the in-world aid panel, hint says so', () => {
    expect(shopPanelKindForZone('community_aid')).toBe('aid');
    const hint = counterHint('community_aid', 'counter');
    expect(hint).toMatch(/press E here/);
    expect(hint).not.toMatch(/open the Community Aid app/);
  });
});

describe('Community Aid enrolment and midnight credit', () => {
  it('apply once -> Applied status, duplicate apply never double-pays', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('p1', 'Tester', 'male');
    const bank = p.bank;
    const first = sim.command('p1', { type: 'aid' })!;
    expect(first).toContain('Applied · ₹400/day active');
    expect(p.aidEnrolled).toBe(true);
    expect(p.home).toBe('community_aid');
    expect(p.bank).toBe(bank + 400);
    const second = sim.command('p1', { type: 'aid' })!;
    expect(second).toContain('Applied · ₹400/day active');
    expect(p.bank).toBe(bank + 400);
    expect(aidAppHtml(sim.state, p)).toContain('Applied · ₹400/day active');
  });

  it('credits ₹400 to bank at exactly midnight, every day, NPC + player, at 1x and 5x', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('p1', 'Tester', 'male');
    sim.command('p1', { type: 'aid' });
    const npc = Object.values(sim.state.npcs).find(a => a.job === 'Unemployed')!;
    expect(npc.aidEnrolled).toBe(true);
    // Day 0 application already paid today; cross into day 1 at 1x.
    sim.state.minutes = 1439; sim.state.speed = 1;
    const pBank = p.bank, nBank = npc.bank;
    sim.tick(2);
    expect(sim.state.minutes).toBeGreaterThanOrEqual(1440);
    expect(p.bank).toBe(pBank + 400);
    expect(npc.bank).toBe(nBank + 400);
    expect(sim.notices.some(n => n.playerId === 'p1' && /bank account me credit/.test(n.text))).toBe(true);
    // Same day again: no second credit.
    sim.tick(30);
    expect(p.bank).toBe(pBank + 400);
    // Cross into day 2 at 5x.
    sim.state.minutes = 2879; sim.state.speed = 5;
    sim.tick(1);
    expect(p.bank).toBe(pBank + 800);
    expect(npc.bank).toBe(nBank + 800);
    const credits = sim.state.communityAid!.ledger.filter((e: any) => e.destination === 'p1' && e.reason === 'Unemployed support');
    expect(credits.map((e: any) => e.day)).toEqual([0, 1, 2]);
  });

  it('stops automatically when a job is obtained, reapply after losing it', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('p1', 'Tester', 'male');
    sim.command('p1', { type: 'aid' });
    p.job = 'Software developer'; p.workplace = 'office';
    sim.state.minutes = 1439; sim.state.speed = 1;
    const bank = p.bank;
    sim.tick(2);
    expect(p.bank).toBe(bank);
    expect(p.aidEnrolled).toBe(false);
    expect(p.home).not.toBe('community_aid');
    p.job = 'Unemployed'; p.workplace = '';
    const again = sim.command('p1', { type: 'aid' })!;
    expect(again).toContain('Applied · ₹400/day active');
    expect(p.home).toBe('community_aid');
  });

  it('restart catch-up pays missed midnights once each', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('p1', 'Tester', 'male');
    sim.command('p1', { type: 'aid' });
    const bank = p.bank;
    const saved = JSON.parse(JSON.stringify(sim.state));
    saved.minutes = 3 * 1440 + 600; // reload on day 3 morning
    const restored = new Simulation(saved);
    expect(restored.state.players.p1.bank).toBe(bank + 3 * 400);
    const again = new Simulation(JSON.parse(JSON.stringify(restored.state)));
    expect(again.state.players.p1.bank).toBe(bank + 3 * 400);
  });

  it('legacy enrolment without aidEnrolledDay still gets the midnight ₹400 by 00:30', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('p1', 'Tester', 'male');
    sim.state.minutes = 14 * 60; // applied in the afternoon, day 0
    sim.command('p1', { type: 'aid' });
    const bankAfterApply = p.bank;
    // Save written before aidEnrolledDay existed: enrolment flag + last
    // paid day survive, the enrolment day does not. Server restarts /
    // redeploys after midnight, at 00:30 on day 1.
    const saved = JSON.parse(JSON.stringify(sim.state));
    delete saved.players.p1.aidEnrolledDay;
    saved.minutes = 1440 + 30;
    const restored = new Simulation(saved);
    expect(restored.state.players.p1.bank).toBe(bankAfterApply + 400);
    expect(restored.notices.some(n => n.playerId === 'p1' && /bank account me credit/.test(n.text))).toBe(true);
    // Reloading again must not double-pay that midnight.
    const again = new Simulation(JSON.parse(JSON.stringify(restored.state)));
    expect(again.state.players.p1.bank).toBe(bankAfterApply + 400);
  });

  it('enrolment restored after midnight is caught up on the next tick sweep', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('p1', 'Tester', 'male');
    sim.state.minutes = 1440 + 30; // 00:30, midnight already passed
    p.aidEnrolled = true; p.lastSupportDay = 0; delete p.aidEnrolledDay;
    const bank = p.bank;
    sim.state.speed = 1;
    sim.tick(31);
    expect(p.bank).toBe(bank + 400);
    sim.tick(31);
    expect(p.bank).toBe(bank + 400);
  });

  it('fund short borrows transparently through the ledger', () => {
    const sim = new Simulation();
    const p = sim.addPlayer('p1', 'Tester', 'male');
    sim.state.communityAid!.balance = 0;
    sim.command('p1', { type: 'aid' });
    expect(sim.state.communityAid!.debt).toBeGreaterThan(0);
    expect(sim.state.communityAid!.ledger.some((e: any) => e.reason === 'Loan for obligations')).toBe(true);
  });
});

import { findPath } from '../shared/pathfinding';

describe('Community Aid dormitory doorway', () => {
  it('entrance reaches every dormitory bed through the doorway gap', () => {
    const b = building('community_aid')!;
    const props = b.interior.props;
    const walls = props.filter(p => p.id.includes('dorm-wall'));
    expect(walls).toHaveLength(2);
    // No wall covers the 2-tile doorway at x 11-13.
    for (const wall of walls)
      expect(wall.x + (wall.w || 1) <= 11 || wall.x >= 13).toBe(true);
    expect(props.some(p => p.id === 'community_aid:dorm-stairs' && p.kind === 'stairs')).toBe(true);
    for (const bed of props.filter(p => p.kind === 'bed')) {
      const path = findPath('community_aid', b.interior.spawn, { x: bed.x + 1, y: bed.y + 3.6 }, props);
      expect(path.length, bed.id).toBeGreaterThan(0);
    }
  });

  it('legacy full-width dorm wall migrates to segments + stairs, custom items kept', () => {
    const sim = new Simulation();
    const props = sim.state.furniture.community_aid.filter(p => !/dorm-(wall|door|stairs)/.test(p.id));
    props.push({ id: 'community_aid:dorm-wall', kind: 'wall', name: 'Dormitory partition', x: 1, y: 32.5, w: 22, h: .35 } as any);
    props.push({ id: 'community_aid:dorm-door', kind: 'door', name: 'Dormitory doorway', x: 11, y: 32.5, w: 2, h: .35 } as any);
    props.push({ id: 'custom-plant', kind: 'plant', name: 'My plant', x: 2, y: 34, w: 1, h: 1 } as any);
    sim.state.furniture.community_aid = props;
    expect(migrateLayouts(sim.state)).toBe(true);
    const after = sim.state.furniture.community_aid;
    expect(after.some(p => p.id === 'custom-plant')).toBe(true);
    expect(after.filter(p => p.id.includes('dorm-wall'))).toHaveLength(2);
    expect(after.some(p => p.id === 'community_aid:dorm-stairs')).toBe(true);
    const b = building('community_aid')!;
    const bed = after.find(p => p.kind === 'bed')!;
    expect(findPath('community_aid', b.interior.spawn, { x: bed.x + 1, y: bed.y + 3.6 }, after).length).toBeGreaterThan(0);
    // Idempotent: second run changes nothing for the dormitory.
    const snapshot = JSON.stringify(sim.state.furniture.community_aid);
    migrateLayouts(sim.state);
    expect(JSON.stringify(sim.state.furniture.community_aid)).toBe(snapshot);
  });
});
