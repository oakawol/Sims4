import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { createState } from '../shared/world';
import { ensureLifecycle, lifeStageForAge, tickLifecycle, ADULT_AGE, APARTMENT_BLOCKS, DAYS_PER_YEAR } from '../shared/lifecycle';
import { isMinor } from '../shared/education';
import { flatAssignment } from '../shared/flats';
import { assignedBed } from '../shared/beds';

const hooks = (news: string[] = []) => ({ news: (t: string, b: string) => news.push(t + ' ' + b) });

describe('lifecycle', () => {
  it('stage boundaries', () => {
    expect(lifeStageForAge(14)).toBe('kid'); expect(lifeStageForAge(15)).toBe('teen');
    // College students (seeded 17–19) stay teen; 21-year-old workers are adults.
    expect(ADULT_AGE).toBe(21);
    expect(lifeStageForAge(19)).toBe('teen'); expect(lifeStageForAge(20)).toBe('teen');
    expect(lifeStageForAge(21)).toBe('adult'); expect(lifeStageForAge(22)).toBe('adult');
    expect(lifeStageForAge(59)).toBe('adult'); expect(lifeStageForAge(60)).toBe('elder');
  });
  it('backfills ages and apartment elders with beds', () => {
    const sim = new Simulation(createState());
    const npcs = Object.values(sim.state.npcs);
    expect(npcs.every(a => Number.isFinite(a.age) && a.lifeStage)).toBe(true);
    for (const block of APARTMENT_BLOCKS) {
      const residents = npcs.filter(a => a.home === block);
      expect(residents.length).toBeGreaterThanOrEqual(3);
      expect(residents.some(a => a.lifeStage === 'elder' && a.retired)).toBe(true);
    }
    const elder = npcs.find(a => a.id === 'elder_aangan')!;
    // Elder gets her own spare flat; her bed is inside that flat, not a
    // stray lifecycle bed dropped in a neighbour's flat.
    const everyone = [...npcs, ...Object.values(sim.state.players)];
    const elderFlat = flatAssignment(elder.home, sim.state.furniture[elder.home], everyone).get(elder.id);
    expect(elderFlat).toBeTruthy();
    expect(assignedBed(elder, sim.state.furniture[elder.home], everyone)?.flatId).toBe(elderFlat);
    expect(sim.state.furniture[elder.home].some(p => p.id.includes(':life-bed-') && !p.flatId)).toBe(false);
  });
  it('QA age21: 21-year-old workers are adults, only students are teens', () => {
    const sim = new Simulation(createState());
    const npcs = Object.values(sim.state.npcs);
    // Nobody with a real job is classed teen/minor (was blocking Gram DM,
    // DilSe, voting and nightlife for 21-year-old workers).
    for (const a of npcs) {
      if ((a.age ?? 0) >= ADULT_AGE) {
        expect(a.ageGroup).not.toBe('teen');
        expect(isMinor(a)).toBe(false);
      }
      if (a.ageGroup === 'teen') expect(['College student', 'School student']).toContain(a.job); // Phase 3 school cohort runs to age 17
      if (a.ageGroup === 'kid') expect(a.job).toBe('School student');
    }
    expect(npcs.some(a => Math.floor(a.age ?? 0) === 21 && a.ageGroup === 'adult')).toBe(true);
    // Old save with a stale 'teen' label on a 21-year-old worker migrates.
    const worker = npcs.find(a => a.job === 'Software developer')!;
    worker.age = 21; worker.ageGroup = 'teen'; worker.lifeStage = 'teen';
    ensureLifecycle(sim.state);
    expect(worker.ageGroup).toBe('adult'); expect(worker.lifeStage).toBe('adult');
    expect(isMinor(worker)).toBe(false);
  });
  it('ages 1 year per 12 days and transitions kid->teen->adult', () => {
    const state = createState(); const sim = new Simulation(state);
    const kid = Object.values(state.npcs).find(a => a.ageGroup === 'kid')!;
    kid.age = 14.9; kid.lifeStage = 'kid';
    tickLifecycle(state, DAYS_PER_YEAR * 1440, hooks());
    expect(kid.age!).toBeCloseTo(15.9, 1); expect(kid.lifeStage).toBe('teen'); expect(kid.job).toBe('College student');
    kid.age = 20.9; tickLifecycle(state, DAYS_PER_YEAR * 1440, hooks());
    expect(kid.lifeStage).toBe('adult'); expect(kid.job).toBe('Unemployed');
  });
  it('retires at 60 and opens vacancy', () => {
    const state = createState(); new Simulation(state);
    const worker = Object.values(state.npcs).find(a => a.job === 'Police officer')!;
    worker.age = 59.9; worker.lifeStage = 'adult';
    tickLifecycle(state, DAYS_PER_YEAR * 1440, hooks());
    expect(worker.retired).toBe(true); expect(worker.job).toBe('Retired'); expect(worker.workplace).toBe('');
    expect(state.jobOpenings!.some(o => o.previousHolderId === worker.id && o.reason === 'retirement')).toBe(true);
  });
  it('old-age death archives obituary cap and removes NPC', () => {
    const state = createState(); new Simulation(state);
    const elder = state.npcs['elder_neelam']; elder.age = 95;
    state.lifecycle!.lastDay = Math.floor(state.minutes / 1440);
    // advance many days; 95yo daily p capped 5% deterministic rolls
    for (let d = 0; d < 200 && state.npcs[elder.id]; d++) { state.minutes += 1440; tickLifecycle(state, 1, hooks()); }
    expect(state.npcs[elder.id]).toBeUndefined();
    expect(state.obituaries!.some(o => o.id === elder.id)).toBe(true);
    expect(state.obituaries!.length).toBeLessThanOrEqual(30);
  });
  it('married couple can have newborn with surname, parents, news', () => {
    const state = createState(); new Simulation(state);
    const couple = Object.values(state.npcs).filter(a => a.marriedTo && state.npcs[a.marriedTo]);
    expect(couple.length).toBeGreaterThan(0);
    const a = couple[0], b = state.npcs[a.marriedTo!];
    a.home = b.home; a.age = 30; b.age = 29; a.cash = 5000; b.cash = 5000;
    // Birth chance tapers near the 450 target and the bed cap gates a
    // crowded home; arrange a below-band town with room, as in a young
    // save, so the birth itself is what is under test.
    for (const id of Object.keys(state.npcs)) {
      if (id.startsWith('town450_') && id !== a.id && id !== b.id) delete state.npcs[id];
    }
    const news: string[] = [];
    state.lifecycle!.lastDay = Math.floor(state.minutes / 1440);
    for (let d = 0; d < 400; d++) { state.minutes += 1440; tickLifecycle(state, 1, hooks(news)); if (Object.values(state.npcs).some(n => n.bornAt !== undefined && n.parents?.includes(a.id))) break; }
    const baby = Object.values(state.npcs).find(n => n.bornAt !== undefined && n.parents?.includes(a.id))!;
    expect(baby).toBeTruthy(); expect(baby.age!).toBeLessThan(5); expect(baby.home).toBe(a.home);
    expect(baby.name.split(' ').at(-1)).toBe(a.name.split(' ').at(-1));
    expect(news.join(' ')).toMatch(/janm/);
  });
  it('newborn enrols in school at age 5', () => {
    const state = createState(); new Simulation(state);
    const a = Object.values(state.npcs)[0];
    state.npcs['baby_test'] = { ...structuredClone(a), id: 'baby_test', name: 'Test Baby', age: 4.9, ageGroup: 'kid', lifeStage: 'kid', job: 'Newborn', workplace: '', parents: [a.id] };
    tickLifecycle(state, DAYS_PER_YEAR * 1440, hooks());
    expect(state.npcs['baby_test'].job).toBe('School student');
    expect(state.npcs['baby_test'].education?.kind).toBe('school');
  });
});
