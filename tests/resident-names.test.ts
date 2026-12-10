import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { ensureRealNames, isGenericName, REAL_NAMES } from '../shared/resident-names';

const GENERIC = /\b(?:Paramedic|Police Officer|Delivery Rider|Firefighter|Civic|Freelancer)\s*\d+\b|Unknown outsider/;

describe('real resident names', () => {
  it('fresh town: every NPC has a unique first + last name, job separate', () => {
    const sim = new Simulation();
    const npcs = Object.values(sim.state.npcs);
    expect(npcs.length).toBeGreaterThan(140);
    const names = npcs.map(a => a.name);
    expect(new Set(names).size).toBe(names.length);
    for (const actor of npcs) {
      expect(isGenericName(actor.name), `${actor.id}: ${actor.name}`).toBe(false);
      expect(actor.name.trim().split(/\s+/).length, actor.id).toBeGreaterThanOrEqual(2);
      expect(actor.name).not.toMatch(/\d/);
    }
    // The screenshot case: DilSe would show a person, job underneath.
    expect(sim.state.npcs.paramedic_2.name).toBe('Asha Bhuriya');
    expect(sim.state.npcs.paramedic_2.job).toBe('Paramedic');
    expect(sim.state.npcs.police_officer_6.name).toBe('Mamta Solanki');
    expect(sim.state.npcs.police_officer_6.job).toBe('Police officer');
    expect(sim.state.npcs.civic_mayor.name).toBe('Rakesh Malviya');
    expect(sim.state.npcs.freelancer_1.name).toBe('Meera Chauhan');
  });

  it('old save migration renames generics, rewrites quoted text, preserves identity', () => {
    const sim = new Simulation();
    const state = sim.state;
    const medic = state.npcs.paramedic_2, officer = state.npcs.police_officer_6;
    medic.name = 'Paramedic 2'; officer.name = 'Police Officer 6';
    medic.relationships.rahul = { trust: 70, affection: 40, attraction: 0, status: 'friends', memories: ['Paramedic 2 helped me.'] };
    const bed = medic.sleepBedId, cash = medic.cash;
    state.news.unshift({ id: 'old', title: 'Paramedic 2 saves a life', body: 'Police Officer 6 was present.', at: state.minutes });
    state.ledger.push({ at: state.minutes, actor: medic.id, amount: 100, reason: 'Salary for Paramedic 2' });
    state.messages.push({ id: 'm1', from: officer.id, to: 'rahul', text: 'Main Police Officer 6 bol raha hoon', at: state.minutes } as never);

    expect(ensureRealNames(state)).toBe(true);
    expect(medic.name).toBe('Asha Bhuriya');
    expect(officer.name).toBe('Mamta Solanki');
    expect(medic.sleepBedId).toBe(bed);
    expect(medic.cash).toBe(cash);
    expect(medic.relationships.rahul.trust).toBe(70);
    expect(medic.relationships.rahul.memories[0]).toContain('Asha Bhuriya');
    expect(state.news[0].title).toContain('Asha Bhuriya');
    expect(state.news[0].body).toContain('Mamta Solanki');
    expect(state.ledger[state.ledger.length - 1].reason).toContain('Asha Bhuriya');
    expect(state.ledger[state.ledger.length - 1].actor).toBe('paramedic_2'); // id untouched
    expect(JSON.stringify(state.messages)).not.toMatch(GENERIC);
    // Idempotent + deterministic.
    expect(ensureRealNames(state)).toBe(false);
    expect(medic.name).toBe(REAL_NAMES.paramedic_2);
  });

  it('unknown future generic spawns still get a deterministic real name', () => {
    const sim = new Simulation();
    const state = sim.state;
    const clone = structuredClone(state.npcs.rahul);
    clone.id = 'firefighter_9'; clone.name = 'Firefighter 9'; clone.job = 'Firefighter'; clone.gender = 'female';
    state.npcs[clone.id] = clone;
    ensureRealNames(state);
    expect(isGenericName(clone.name)).toBe(false);
    expect(clone.job).toBe('Firefighter');
    const names = Object.values(state.npcs).map(a => a.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
