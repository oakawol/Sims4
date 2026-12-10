import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  applyJobOpening, createJobOpening, createVacancyForActor,
  openVacancies, tickJobVacancies,
} from '../shared/job-vacancies';

function fresh() {
  const sim = new Simulation();
  const player = sim.addPlayer('p1', 'Aviral', 'male');
  sim.state.minutes = 600;
  sim.state.eventsEnabled = false;
  return { sim, player };
}

describe('dynamic job vacancies / hiring board', () => {
  it('retirement opens a vacancy with Indore Post hiring news, once only', () => {
    const { sim } = fresh();
    const doctor = Object.values(sim.state.npcs).find(n => n.workplace === 'hospital' && n.job !== 'Unemployed')!;
    const opening = createVacancyForActor(sim.state, doctor, 'retirement')!;
    expect(opening).toBeTruthy();
    expect(opening.workplaceId).toBe('hospital');
    expect(opening.reason).toBe('retirement');
    expect(opening.closesAt).toBeGreaterThan(sim.state.minutes);
    expect(sim.state.news.some(n => n.title.includes('JOB VACANCY') && n.body.includes('WorkPlace'))).toBe(true);
    // Same retirement re-reported (tick scan + explicit call) = same posting.
    expect(createVacancyForActor(sim.state, doctor, 'retirement')!.id).toBe(opening.id);
    expect(openVacancies(sim.state)).toHaveLength(1);
  });

  it('death obituary and retired actor are picked up by the tick scan', () => {
    const { sim } = fresh();
    (sim.state as any).obituaries = [{ id: 'old1', name: 'Old Teacher', job: 'Police officer', workplace: 'police', rank: 1 }];
    const officer = Object.values(sim.state.npcs).find(n => n.job === 'Police officer')!;
    officer.retired = true;
    tickJobVacancies(sim.state);
    const openings = openVacancies(sim.state);
    expect(openings.some(o => o.reason === 'death' && o.degreeRequired)).toBe(true);
    expect(openings.some(o => o.reason === 'retirement' && o.previousHolderId === officer.id)).toBe(true);
  });

  it('unemployed NPCs apply, degree graduates first; kids/teens never do', () => {
    const { sim } = fresh();
    const opening = createJobOpening(sim.state, {
      jobId: 'coder', workplaceId: 'office', title: 'Software developer', rank: 0,
    })!;
    const unemployed = Object.values(sim.state.npcs).filter(n => n.job === 'Unemployed');
    expect(unemployed.length).toBeGreaterThan(0);
    unemployed[0].hasDegree = true;
    const kid = Object.values(sim.state.npcs)[0];
    kid.job = 'Unemployed'; kid.ageGroup = 'kid'; kid.age = 10;
    tickJobVacancies(sim.state);
    expect(opening.applicants).toContain(unemployed[0].id);
    expect(opening.applicants).not.toContain(kid.id);
    expect(opening.applicants.length).toBeGreaterThan(0);
  });

  it('degree-required post rejects non-degree player, accepts degree player', () => {
    const { sim, player } = fresh();
    const opening = createJobOpening(sim.state, {
      jobId: 'coder', workplaceId: 'office', title: 'Senior developer', rank: 1,
    })!;
    expect(opening.degreeRequired).toBe(true);
    expect(applyJobOpening(sim.state, player, opening.id)).toMatch(/degree/);
    expect(opening.applicants).not.toContain(player.id);
    player.hasDegree = true;
    const reply = applyJobOpening(sim.state, player, opening.id);
    expect(reply).toContain('Applied ✓');
    expect(reply).toContain('log applied');
    expect(opening.applicants).toContain(player.id);
    expect(applyJobOpening(sim.state, player, opening.id)).toMatch(/Applied ✓/);
    expect(opening.applicants.filter(id => id === player.id)).toHaveLength(1);
  });

  it('hiring resolution favours degree graduate and hires them for real', () => {
    const { sim } = fresh();
    const opening = createJobOpening(sim.state, {
      jobId: 'mechanic', workplaceId: 'garage', title: 'Mechanic', rank: 0, openDays: 1,
    })!;
    const unemployed = Object.values(sim.state.npcs).filter(n => n.job === 'Unemployed');
    const graduate = unemployed[0];
    graduate.hasDegree = true; graduate.degreeProgress = 100;
    opening.applicants = [...unemployed.map(n => n.id)];
    sim.state.minutes = opening.closesAt + 1;
    tickJobVacancies(sim.state);
    expect(opening.status).toBe('filled');
    expect(opening.filledBy).toBe(graduate.id);
    expect(graduate.job).toBe('Mechanic');
    expect(graduate.workplace).toBe('garage');
    expect(graduate.salary).toBeGreaterThan(0);
    expect(sim.state.news.some(n => n.title.includes('hired as Mechanic'))).toBe(true);
  });

  it('player can win a vacancy through the sim command and gets the job', () => {
    const { sim, player } = fresh();
    player.hasDegree = true;
    const opening = createJobOpening(sim.state, {
      jobId: 'coder', workplaceId: 'office', title: 'Software developer', rank: 1, openDays: 1,
    })!;
    const reply = sim.command(player.id, { type: 'applyJobOpening', openingId: opening.id });
    expect(String(reply)).toContain('Applied ✓');
    sim.state.minutes = opening.closesAt + 1;
    // Drive the real sim tick so hirePlayer wiring runs.
    sim.tick(1);
    expect(opening.status).toBe('filled');
    expect(opening.filledBy).toBe(player.id);
    expect(player.role).toBe('coder');
    expect(player.workplace).toBe('office');
    expect(player.employment?.role).toBe('coder');
  });

  it('no applicants extends the posting instead of filling it', () => {
    const { sim } = fresh();
    // Degree-required post, nobody qualified in town.
    for (const npc of Object.values(sim.state.npcs)) delete npc.hasDegree;
    const opening = createJobOpening(sim.state, {
      jobId: 'coder', workplaceId: 'office', title: 'Senior developer', rank: 2, openDays: 1,
    })!;
    sim.state.minutes = opening.closesAt + 1;
    tickJobVacancies(sim.state);
    expect(opening.status).toBe('open');
    expect(opening.closesAt).toBeGreaterThan(sim.state.minutes);
    expect(sim.state.news.some(n => n.title.includes('still open'))).toBe(true);
  });
});
