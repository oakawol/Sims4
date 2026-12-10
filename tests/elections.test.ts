import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building, TOWN } from '../shared/world';
import {
  applyAiManifesto, applyMayor, electionAppData, electionFoodPrice,
  electionPetrolPrice, electionPhaseAt, ensureElection,
} from '../shared/elections';
import { refuelAtPump } from '../shared/vehicle-service';

function simAt(day: number, minute = 600) {
  const sim = new Simulation();
  sim.state.minutes = day * 1440 + minute;
  sim.state.speed = 1;
  sim.state.players.p1 = { ...sim.state.npcs.rahul, id: 'p1', online: true, zone: 'town', x: 10, y: 27 } as any;
  sim.state.hostId = 'p1';
  return sim;
}

describe('mayor elections', () => {
  it('has a dedicated Election Bhavan building with ballot booths', () => {
    const b = building('election_bhavan');
    expect(b).toBeTruthy();
    expect(b!.name).toBe('Election Bhavan');
    expect(b!.interior.props.some(p => p.name.includes('Voting booth'))).toBe(true);
    expect(b!.interior.props.some(p => p.name.includes('Counting stage'))).toBe(true);
    expect(TOWN.buildings).toHaveLength(43);
  });

  it('starts with a BJP mayor, Congress opposition and different party rates', () => {
    const sim = simAt(0);
    const e = ensureElection(sim.state);
    expect(e.mayorParty).toBe('bjp');
    expect(e.electionDay).toBe(14);
    expect(sim.state.npcs.civic_mayor.job).toBe('Mayor');
    expect(sim.state.npcs.civic_mayor.party).toBe('bjp');
    expect(sim.state.npcs.freelancer_1.job).toBe('Opposition Leader');
    expect(sim.state.npcs.freelancer_1.party).toBe('congress');
    const bjp = e.candidates.bjp.policy, cong = e.candidates.congress.policy;
    expect(bjp.salaryTaxRate).toBeLessThan(cong.salaryTaxRate);
    expect(bjp.businessTaxRate).toBeLessThan(cong.businessTaxRate);
    expect(bjp.petrolMultiplier).toBeLessThan(cong.petrolMultiplier);
    expect(bjp.foodMultiplier).toBeGreaterThan(cong.foodMultiplier);
    // Sitting mayor's rates are the live tax rates.
    expect(sim.state.communityAid.salaryTaxRate).toBe(bjp.salaryTaxRate);
    expect(sim.state.communityAid.businessTaxRate).toBe(bjp.businessTaxRate);
  });

  it('campaigns for 3 days, polls on Day 15 (internal 14), counts that evening', () => {
    expect(electionPhaseAt(simAt(10).state)).toBe('term');
    expect(electionPhaseAt(simAt(11).state)).toBe('campaign');
    expect(electionPhaseAt(simAt(14, 600).state)).toBe('polling');
    expect(electionPhaseAt(simAt(14, 1140).state)).toBe('counting');
    const sim = simAt(11);
    sim.tick(1);
    expect(sim.state.news.some(n => n.title.includes('campaign'))).toBe(true);
  });

  it('player votes once, only at Election Bhavan on polling day', () => {
    const sim = simAt(14, 600);
    expect(sim.command('p1', { type: 'vote', party: 'congress' })).toContain('Election Bhavan');
    const booth = building('election_bhavan')!;
    const boothProp = sim.state.furniture.election_bhavan.find(p => p.kind === 'voting_booth')!;
    Object.assign(sim.state.players.p1, { zone: 'election_bhavan', x: boothProp.x + 1, y: boothProp.y + (boothProp.h || 1) + 0.8 });
    void booth;
    expect(sim.command('p1', { type: 'vote', party: 'congress' })).toContain('Vote cast');
    expect(sim.command('p1', { type: 'vote', party: 'bjp' })).toContain('already voted');
    expect(ensureElection(sim.state).votes.congress).toBe(1);
  });

  it('deploys police and sends NPC voters to the booth on polling day', () => {
    const sim = simAt(14, 600);
    // Put some voters inside the booth so they cast votes immediately.
    const voters = Object.values(sim.state.npcs).filter(a => !a.gangResident && a.job !== 'Police officer').slice(0, 6);
    for (const v of voters) Object.assign(v, { zone: 'election_bhavan', x: 11, y: 11, needs: { ...v.needs, health: 90 } });
    for (let i = 0; i < 5; i++) sim.tick(1);
    const e = ensureElection(sim.state);
    expect(e.policeDeployedIds.length).toBeGreaterThan(0);
    expect(e.votedBy.length).toBeGreaterThan(0);
    expect(e.votes.bjp + e.votes.congress).toBe(e.votedBy.length);
  });

  it('gangs disrupt polling for their party with public risk', () => {
    const sim = simAt(14, 600);
    const e = ensureElection(sim.state);
    // Force both disruption attempts now and put public near the queue.
    sim.tick(0.1);
    e.disruptionPlan = { sarafa: 480, malwa: 480 };
    const booth = building('election_bhavan')!;
    const publicNear = Object.values(sim.state.npcs).filter(a => !a.gangResident && a.job !== 'Police officer').slice(0, 6);
    for (const person of publicNear) Object.assign(person, { zone: 'town', x: booth.door.x + 2, y: booth.door.y + 2, needs: { ...person.needs, health: 90 } });
    sim.tick(1);
    expect(e.incidents.length).toBe(2);
    expect(e.incidents.map(i => i.gang).sort()).toEqual(['malwa', 'sarafa']);
    for (const incident of e.incidents) {
      const crew = sim.state.npcs[incident.actorId];
      expect(crew.wanted).toBeGreaterThan(0);
    }
    expect(sim.state.news.some(n => n.title.includes('Election Bhavan'))).toBe(true);
  });

  it('result installs the winner and applies their tax/petrol/food rates', () => {
    const sim = simAt(14, 1140);
    const e = ensureElection(sim.state);
    e.eligibleNpcIds = [];
    e.votes = { bjp: 10, congress: 40 };
    e.votedBy = Array.from({ length: 50 }, (_, i) => `v${i}`);
    sim.state.minutes = 14 * 1440 + 1199;
    sim.tick(2);
    expect(e.mayorParty).toBe('congress');
    expect(e.lastResult?.winner).toBe('congress');
    expect(e.electionDay).toBe(29); // next polling Day 30 (har 15 din)
    expect(sim.state.npcs.freelancer_1.job).toBe('Mayor');
    expect(sim.state.npcs.civic_mayor.job).toBe('Opposition Leader');
    expect(sim.state.communityAid.salaryTaxRate).toBe(0.07);
    expect(sim.state.communityAid.businessTaxRate).toBe(0.38);
    // Congress: khana sasta, petrol mehenga.
    expect(electionFoodPrice(sim.state, 100)).toBe(85);
    expect(electionPetrolPrice(sim.state, 2)).toBe(2.4);
    applyMayor(sim.state, 'bjp');
    expect(electionFoodPrice(sim.state, 100)).toBe(100);
    expect(electionPetrolPrice(sim.state, 2)).toBe(1.9);
  });

  it('petrol pump actually charges the mayor petrol rate', () => {
    const sim = simAt(0);
    const a = sim.state.npcs.rajesh; a.cash = 100000; a.bank = 0;
    const v = sim.state.vehicles[0]; v.ownerId = a.id; v.fuel = 50;
    a.zone = 'petrol'; v.zone = 'petrol';
    const bjpCost = refuelAtPump(sim.state, a, v); // 50% x ₹1.90
    expect(bjpCost).toBe(95);
    applyMayor(sim.state, 'congress');
    v.fuel = 50;
    const congCost = refuelAtPump(sim.state, a, v); // 50% x ₹2.40
    expect(congCost).toBe(120);
  });

  it('AI manifesto is clamped so parties keep their identity', () => {
    const sim = simAt(11);
    const ok = applyAiManifesto(sim.state, {
      bjp: { slogan: 'Naya slogan', salaryTaxRate: 0.5, businessTaxRate: 0.9, petrolMultiplier: 3, foodMultiplier: 0.1 },
      congress: { slogan: 'Congress slogan', salaryTaxRate: 0.001, businessTaxRate: 0.01, petrolMultiplier: 0.2, foodMultiplier: 5 },
    });
    expect(ok).toBe(true);
    const e = ensureElection(sim.state);
    expect(e.manifestoSource).toBe('ai');
    expect(e.candidates.bjp.policy.salaryTaxRate).toBeLessThanOrEqual(0.05);
    expect(e.candidates.congress.policy.salaryTaxRate).toBeGreaterThanOrEqual(0.05);
    expect(e.candidates.bjp.policy.petrolMultiplier).toBeLessThan(e.candidates.congress.policy.petrolMultiplier);
    expect(e.candidates.congress.policy.foodMultiplier).toBeLessThanOrEqual(e.candidates.bjp.policy.foodMultiplier);
    expect(applyAiManifesto(sim.state, null)).toBe(false);
    expect(applyAiManifesto(sim.state, 'garbage')).toBe(false);
  });

  it('old saves without election state migrate safely', () => {
    const sim = simAt(3);
    const saved = structuredClone(sim.state);
    delete (saved as any).election;
    delete (saved as any).furniture.election_bhavan;
    const restored = new Simulation(saved);
    const e = ensureElection(restored.state);
    expect(e.mayorParty).toBe('bjp');
    expect(e.electionDay).toBe(14);
    expect(restored.state.furniture.election_bhavan?.length).toBeGreaterThan(0);
    const data = electionAppData(restored.state);
    expect(data.candidates).toHaveLength(2);
    expect(data.building).toBe('Election Bhavan');
  });
});
