import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  EducationService, ensureEducation, isMinor, isSchoolDay, schoolPhase,
  SCHOOL_START_MIN, SCHOOL_END_MIN, SCHOOL_BUS_ID, busStopById, studentsOf,
} from '../shared/education';
import { CAREERS, TOWN } from '../shared/world';
import { contractShiftLength } from '../shared/work-rewards';
import { workplaceStatus } from '../shared/workplace';
import { datingIneligibility } from '../shared/dating';
import { socialEligibility } from '../shared/relationships';
import { freshNeeds } from '../shared/world';

function fixture() {
  const sim = new Simulation();
  sim.addPlayer('p1', 'Tester', 'male');
  sim.state.eventsEnabled = false;
  return sim;
}
function fakeCampus(sim: Simulation) {
  for (const id of ['school', 'college'] as const) {
    if (!TOWN.buildings.some(b => b.id === id)) {
      TOWN.buildings.push({
        id, name: id === 'school' ? 'Indore Public School' : 'Holkar / DAVV College', kind: id,
        x: 164, y: id === 'school' ? 35 : 63, w: 18, h: 14,
        door: { x: 173, y: id === 'school' ? 49.8 : 77.8 },
        interior: { width: 32, height: 24, spawn: { x: 16, y: 22 }, props: [] },
      } as any);
    }
    sim.state.furniture[id] = [
      { id: `${id}:podium-a`, kind: 'counter', name: 'Teacher podium', x: 7, y: 3.5, w: 2, h: 1 },
      { id: `${id}:podium-b`, kind: 'counter', name: 'Teacher podium', x: 22, y: 3.5, w: 2, h: 1 },
      ...Array.from({ length: 24 }, (_, i) => ({
        id: `${id}:chair-${i < 12 ? 'a' : 'b'}${(i % 12) + 1}`, kind: 'chair',
        name: id === 'school' ? 'Student chair' : 'College bench seat',
        x: 3.4 + (i % 4) * 2.6 + (i >= 12 ? 15 : 0), y: 7.2 + Math.floor((i % 12) / 4) * 3, w: .8, h: .8,
      })),
    ] as any;
  }
}

describe('education people: kids, teens, teachers, school bus', () => {
  it('synchronized 08:30-14:30 Mon-Sat, Sunday holiday for both', () => {
    expect(SCHOOL_START_MIN).toBe(510);
    expect(SCHOOL_END_MIN).toBe(870);
    expect(isSchoolDay(0)).toBe(true); // Monday
    expect(isSchoolDay(5)).toBe(true); // Saturday
    expect(isSchoolDay(6)).toBe(false); // Sunday
    expect(schoolPhase(510)).toBe('class');
    expect(schoolPhase(869)).toBe('class');
    expect(schoolPhase(870)).toBe('dismissal');
    expect(schoolPhase(440)).toBe('pickup');
    expect(schoolPhase(6 * 1440 + 600)).toBe('holiday');
    expect(CAREERS.teacher.shift).toEqual([510, 870]);
    expect(CAREERS.teacher.workdays).toBe(6);
  });

  it('seeds kids/teens/teachers/driver + yellow bus, backfills old saves, beds reserved', () => {
    const sim = fixture();
    const kids = Object.values(sim.state.npcs).filter(a => a.job === 'School student');
    const teens = Object.values(sim.state.npcs).filter(a => a.job === 'College student');
    const teachers = Object.values(sim.state.npcs).filter(a => a.education?.kind === 'teacher');
    expect(kids.length).toBe(50);
    expect(teens.length).toBe(50);
    expect(teachers.length).toBe(4);
    expect(kids.every(a => a.age! < 18 && a.workplace === 'school' && a.job === 'School student')).toBe(true);
    expect(teens.every(a => a.workplace === 'college' && a.job === 'College student')).toBe(true);
    expect(teachers.filter(a => a.workplace === 'school').length).toBe(2);
    expect(teachers.filter(a => a.workplace === 'college').length).toBe(2);
    for (const a of [...kids, ...teens, ...teachers]) {
      expect(a.npcRoster?.[0]).toEqual([510, 870]);
      expect(a.npcRoster?.[5]).toEqual([510, 870]);
      expect(a.npcRoster?.[6]).toBeNull();
      expect(sim.state.furniture[a.home]?.some(p => p.kind === 'bed' && p.bedReservedFor === a.id)).toBe(true);
    }
    const bus = sim.state.vehicles.find(v => v.id === SCHOOL_BUS_ID)!;
    expect(bus.kind).toBe('school_bus');
    expect(bus.color).toBe(0xf2b705);
    // Old save: strip education people/bus, reload restores them.
    const state = structuredClone(sim.state);
    for (const id of Object.keys(state.npcs)) if (state.npcs[id].education) delete state.npcs[id];
    state.vehicles = state.vehicles.filter(v => v.id !== SCHOOL_BUS_ID);
    delete state.education;
    const reloaded = new Simulation(state);
    expect(studentsOf(reloaded.state).length).toBe(22);
    expect(reloaded.state.vehicles.some(v => v.id === SCHOOL_BUS_ID)).toBe(true);
    expect(ensureEducation(reloaded.state)).toBe(false);
  });

  it('morning bus picks students at stops and drops at school/college before 08:30', () => {
    const sim = fixture(); fakeCampus(sim);
    const goals: any[] = [];
    const svc = new EducationService(sim.state, { goal: (a, z, p, act) => goals.push({ a, z, p, act }), stop: () => {}, say: () => {} });
    sim.state.minutes = 419; // Monday 06:59, bus leaves school for first stop (~07:20)
    for (const s of studentsOf(sim.state)) {
      const stop = busStopById(s.education!.busStopId)!;
      Object.assign(s, { zone: 'town', x: stop.x, y: stop.y + 1, needs: freshNeeds(), jailUntil: 0, hospitalUntil: 0 });
      delete s.ridingVehicleId;
    }
    let boarded = 0;
    for (let m = 419; m < 510; m++) {
      sim.state.minutes = m;
      svc.tick(1);
      boarded = Math.max(boarded, sim.state.education!.passengers.length);
    }
    expect(boarded).toBeGreaterThanOrEqual(18);
    const atCampus = studentsOf(sim.state).filter(s =>
      Math.hypot(s.x - (s.education!.kind === 'school' ? 20 : 54), s.y - 97) < 8);
    expect(atCampus.length).toBeGreaterThanOrEqual(18);
    expect(sim.state.education!.phase).toBe('idle');
  });

  it('afternoon dismissal bus drops students back at home stops', () => {
    const sim = fixture(); fakeCampus(sim);
    const svc = new EducationService(sim.state, { goal: () => {}, stop: () => {}, say: () => {} });
    sim.state.education = { version: 1, phase: 'idle', day: 0, stopIndex: 0, passengers: [] };
    for (const s of studentsOf(sim.state)) {
      const stop = busStopById(s.education!.kind === 'college' ? 'stop_college' : 'stop_school')!;
      Object.assign(s, { zone: 'town', x: stop.x, y: stop.y + 1, needs: freshNeeds() });
      delete s.ridingVehicleId;
    }
    let boarded = 0;
    for (let m = 870; m < 945; m++) {
      sim.state.minutes = m;
      svc.tick(1);
      boarded = Math.max(boarded, sim.state.education!.passengers.length);
    }
    expect(boarded).toBeGreaterThanOrEqual(18);
    const home = studentsOf(sim.state).filter(s => {
      const stop = busStopById(s.education!.busStopId)!;
      return Math.hypot(s.x - stop.x, s.y - stop.y) < 8;
    });
    expect(home.length).toBeGreaterThanOrEqual(18);
  });

  it('classroom studying + teacher at podium during class hours', () => {
    const sim = fixture(); fakeCampus(sim);
    sim.state.minutes = 600; // Monday 10:00
    const goals = new Map<string, any>();
    const svc = new EducationService(sim.state, { goal: (a, z, p, act) => goals.set(a.id, { z, p, act }), stop: () => {}, say: () => {} });
    const kid = Object.values(sim.state.npcs).find(a => a.ageGroup === 'kid')!;
    const teen = Object.values(sim.state.npcs).find(a => a.ageGroup === 'teen')!;
    const teacher = Object.values(sim.state.npcs).find(a => a.education?.kind === 'teacher')!;
    expect(svc.think(kid)).toBe(true);
    expect(goals.get(kid.id)).toMatchObject({ z: 'school' });
    expect(goals.get(kid.id).act).toMatch(/Studying/);
    expect(svc.think(teen)).toBe(true);
    expect(goals.get(teen.id)).toMatchObject({ z: 'college' });
    expect(svc.think(teacher)).toBe(true);
    expect(goals.get(teacher.id).act).toMatch(/Teaching/);
    expect(goals.get(teacher.id).p.y).toBeLessThan(7); // at the podium, front of class
    sim.state.minutes = 6 * 1440 + 600; // Sunday
    expect(svc.think(kid)).toBe(false);
  });

  it('playable teacher job: 6h shift, podium workstation, board bus free', () => {
    const sim = fixture(); fakeCampus(sim);
    const player = sim.state.players.p1;
    sim.state.minutes = 600;
    expect(sim.command('p1', { type: 'job', role: 'teacher' })).toMatch(/Hired as Teacher/);
    expect(player.shift).toEqual([510, 870]);
    expect(player.workdays).toBe(6);
    expect(contractShiftLength(player.employment!)).toBe(360);
    Object.assign(player, { zone: 'school', x: 8, y: 5.3, needs: freshNeeds(), online: true });
    const status = workplaceStatus(player, sim.state);
    expect(status.ready).toBe(true);
    expect(status.station?.name).toMatch(/podium/i);
    // College podium also works.
    Object.assign(player, { zone: 'college', x: 8, y: 5.3 });
    expect(workplaceStatus(player, sim.state).ready).toBe(true);
  });

  it('child/teen safety: no DilSe, romance, nightlife, gang crime, wanted/jail', () => {
    const sim = fixture();
    const player = sim.state.players.p1; player.age = 25;
    const teen18 = Object.values(sim.state.npcs).find(a => a.ageGroup === 'teen' && a.age! >= 18)!;
    const kid = Object.values(sim.state.npcs).find(a => a.ageGroup === 'kid')!;
    expect(isMinor(teen18)).toBe(true);
    expect(datingIneligibility(sim.state, player, teen18)).toBe('underage');
    expect(datingIneligibility(sim.state, player, kid)).toBe('underage');
    Object.assign(teen18, { zone: player.zone, x: player.x, y: player.y });
    expect(socialEligibility(sim.state, player, teen18, 'dating').ready).toBe(false);
    expect((sim as any).nightlife.think(kid)).toBe(false);
    const attacker = Object.values(sim.state.npcs).find(a => a.gangResident)!;
    expect((sim as any).gangCrimes.robbery(attacker, kid)).toBeUndefined(); // minors excluded gracefully, no crash
    expect((sim as any).gangCrimes.criticalAssault(attacker, teen18)).toBeUndefined();
    kid.wanted = 3;
    expect((sim as any).recordCrime(kid, 'assault')).toBe(false);
    expect(kid.wanted).toBe(0);
    (sim as any).arrest(kid);
    expect(kid.jailUntil).toBe(0);
  });
});
