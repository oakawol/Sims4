import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { processNpcDeath, isProtectedFromGangDeath } from '../shared/npc-death';
import { tickJobOpenings } from '../shared/job-openings';
import { freshNeeds } from '../shared/world';

function fixture() {
  const sim = new Simulation(); sim.addPlayer('p1', 'Tester', 'male');
  sim.state.minutes = 1300; sim.state.eventsEnabled = false; sim.state.animals = [];
  const npcs = Object.values(sim.state.npcs);
  const attacker = npcs.find(a => a.gangResident?.gang === 'malwa')!;
  const rival = npcs.find(a => a.gangResident?.gang === 'sarafa')!;
  const worker = npcs.find(a => !a.gangResident && a.job === 'Banker') || npcs.find(a => !a.gangResident && a.job !== 'Police officer' && a.workplace)!;
  for (const a of [attacker, rival, worker]) Object.assign(a, { zone: 'town', x: 60, y: 50, needs: freshNeeds(), jailUntil: 0, hospitalUntil: 0, vehicle: undefined, gangMission: undefined });
  return { sim, attacker, rival, worker, crimes: (sim as any).gangCrimes };
}

describe('rare gang fatality', () => {
  it('fatal blow removes victim, obituary, wanted 5, heat, no dangling dating/gang refs', () => {
    const { sim, attacker, rival, crimes } = fixture();
    const heatBefore = sim.state.gangs!.factions.malwa.heat;
    sim.state.dating = { profiles: { [rival.id]: { actorId: rival.id } as any }, swipes: [{ id: 's1', fromId: rival.id, toId: 'p1', kind: 'like', status: 'pending', at: 0 }], matches: [{ id: 'm1', participantIds: [rival.id, 'p1'], stage: 'talking', createdAt: 0, updatedAt: 0, messages: [], unreadBy: {}, meetupsDone: 0 }], lastTickAt: 0, sequence: 0 };
    sim.state.socialPlans = [{ id: 'sp1', hostId: rival.id, guestId: 'p1', kind: 'hangout', buildingId: 'rajwada', phase: 'travel', startedAt: 0, updatedAt: 0, endsAt: 9999 }];
    const incident = crimes.criticalAssault(attacker, rival, () => 0); // fatal roll
    expect(incident).toMatchObject({ kind: 'crime', crimeKind: 'murder', identified: true });
    expect(sim.state.npcs[rival.id]).toBeUndefined();
    expect(sim.state.obituaries?.at(-1)).toMatchObject({ id: rival.id, cause: 'gang_violence', killerId: attacker.id });
    expect(attacker.wanted).toBe(5);
    expect(sim.state.gangs!.factions.malwa.heat).toBeGreaterThanOrEqual(Math.min(100, heatBefore + 15));
    expect(sim.state.dating.profiles[rival.id]).toBeUndefined();
    expect(sim.state.dating.matches).toHaveLength(0);
    expect(sim.state.dating.swipes).toHaveLength(0);
    expect(sim.state.socialPlans).toHaveLength(0);
    expect(sim.state.news.some(n => /GANG VIOLENCE TRAGEDY/.test(n.title))).toBe(true);
  });

  it('non-fatal roll and protected actors go to hospital instead', () => {
    const { sim, attacker, rival, crimes } = fixture();
    const incident = crimes.criticalAssault(attacker, rival, () => 0.99);
    expect(incident.crimeKind).toBe('attempted_murder');
    expect(sim.state.npcs[rival.id]).toBe(rival);
    const mayor = sim.state.npcs.civic_mayor; const pujari = sim.state.npcs.civic_pujari;
    for (const protectedNpc of [mayor, pujari]) {
      Object.assign(protectedNpc, { zone: 'town', x: 61, y: 50, needs: freshNeeds(), jailUntil: 0, hospitalUntil: 0 });
      expect(isProtectedFromGangDeath(sim.state, protectedNpc)).toBe(true);
      const inc = crimes.criticalAssault(attacker, protectedNpc, () => 0); // even fatal roll
      expect(inc.crimeKind).toBe('attempted_murder');
      expect(sim.state.npcs[protectedNpc.id]).toBe(protectedNpc);
    }
    const kid = { ...rival, id: 'kid1', age: 10, ageGroup: 'kid' as const };
    expect(isProtectedFromGangDeath(sim.state, kid as any)).toBe(true);
    expect(isProtectedFromGangDeath(sim.state, sim.state.players.p1)).toBe(true);
  });

  it('killed worker frees job: vacancy + both headlines, unemployed degree NPC applies and fills', () => {
    const { sim, attacker, worker, crimes } = fixture();
    worker.cash = 500; worker.bank = 1000; worker.pfBalance = 200;
    const spouse = Object.values(sim.state.npcs).find(a => a.id !== worker.id && !a.gangResident && !a.marriedTo)!;
    worker.marriedTo = spouse.id; spouse.marriedTo = worker.id;
    spouse.relationships[worker.id] = { trust: 90, affection: 90, attraction: 50, status: 'married', memories: [] };
    const spouseBank = spouse.bank;
    const incident = crimes.criticalAssault(attacker, worker, () => 0);
    expect(incident.crimeKind).toBe('murder');
    expect(sim.state.npcs[worker.id]).toBeUndefined();
    expect(spouse.marriedTo).toBeUndefined();
    expect(spouse.relationships[worker.id].status).toBe('widowed');
    expect(spouse.bank).toBe(spouseBank + 1700); // cash + bank + PF
    const opening = sim.state.jobOpenings?.find(o => o.title === worker.job && o.workplaceId === worker.workplace);
    expect(opening).toBeTruthy();
    expect(opening!.closesAt).toBe(sim.state.minutes + 720);
    expect(sim.state.news.some(n => /GANG VIOLENCE TRAGEDY/.test(n.title))).toBe(true);
    expect(sim.state.news.some(n => /JOB VACANCY/.test(n.title))).toBe(true);
    // An unemployed degree holder applies, then fills the post at closesAt.
    const applicant = Object.values(sim.state.npcs).find(a => a.id !== attacker.id && !a.gangResident)!;
    Object.assign(applicant, { job: 'Unemployed', workplace: '', hasDegree: true, age: 24, ageGroup: 'adult', jailUntil: 0, hospitalUntil: 0, retired: false });
    sim.state.minutes = opening!.openedAt + 60;
    tickJobOpenings(sim.state);
    expect(opening!.applicants).toContain(applicant.id);
    sim.state.minutes = opening!.closesAt + 1;
    tickJobOpenings(sim.state);
    expect(opening!.filledBy).toBeTruthy();
    const hired = sim.state.npcs[opening!.filledBy!];
    expect(hired.job).toBe(opening!.title);
    expect(hired.workplace).toBe(opening!.workplaceId);
  });

  it('old-age death shares the pipeline and obituaries cap at 30', () => {
    const { sim, worker } = fixture();
    worker.age = 82; worker.pfBalance = 300; delete worker.marriedTo;
    sim.state.pensionFund = 100;
    for (let i = 0; i < 35; i++) sim.state.obituaries = [...(sim.state.obituaries || []), { id: `old${i}`, name: 'Old', cause: 'old_age' as const, at: i }];
    const obituary = processNpcDeath(sim.state, worker, 'old_age');
    expect(obituary?.cause).toBe('old_age');
    expect(sim.state.npcs[worker.id]).toBeUndefined();
    expect(sim.state.obituaries).toHaveLength(30);
    expect(sim.state.pensionFund).toBe(400);
    expect(sim.state.jobOpenings?.some(o => o.title === worker.job)).toBe(true);
  });
});
