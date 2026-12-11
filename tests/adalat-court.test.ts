import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { freshNeeds } from '../shared/world';
import { candidacyBlock, courtJobBlock, expungeRecord, openCourtCase, resolveCourtChoice } from '../shared/court';
import { mayorCandidacyBlock } from '../shared/elections';
import { policePortalHtml } from '../client/police-ui';

function fixture() {
  const sim = new Simulation();
  const player = sim.addPlayer('p1', 'Suspect', 'male');
  sim.state.minutes = 600; sim.state.eventsEnabled = false;
  Object.assign(player, { zone: 'police', x: 12, y: 9, cash: 10000, bank: 10000, needs: freshNeeds() });
  return { sim, player };
}

describe('Adalat court, bail and lawyers', () => {
  it('arrest intercepts into a hearing instead of instant fine/jail settlement', () => {
    const { sim, player } = fixture();
    player.wanted = 2;
    player.crimeMemory = [{ id: 'c1', kind: 'rangdari extortion', at: 590, identified: true, witnessIds: [] }];
    const cash = player.cash;
    expect(sim.command(player.id, { type: 'surrender' })).toMatch(/Adalat/);
    expect(player.activeCourtCase).toMatchObject({ wantedStars: 2, charges: ['Extortion / Rangdari'] });
    expect(player.cash).toBe(cash); // fine not taken until hearing choice
    expect(player.jailUntil).toBeGreaterThan(sim.state.minutes); // lockup hold
    const html = policePortalHtml(sim.state, player);
    expect(html).toContain('Indore District Court');
    expect(html).toContain('data-choice="bail"');
    expect(html).toContain('data-choice="lawyer3"');
    expect(html).toContain('data-choice="guilty"');
  });

  it('bail releases 1-2 star cases with reduced payment and no conviction', () => {
    const { sim, player } = fixture();
    player.wanted = 1;
    sim.command(player.id, { type: 'surrender' });
    const fine = player.activeCourtCase!.fine;
    const cash = player.cash;
    expect(sim.command(player.id, { type: 'courtChoice', choice: 'bail' })).toMatch(/Bail mil gayi/);
    expect(player.activeCourtCase).toBeNull();
    expect(player.onBail).toBe(true);
    expect(player.criminalConvictions || 0).toBe(0);
    expect(player.jailUntil).toBe(0);
    expect(player.zone).toBe('town');
    expect(cash - player.cash).toBe(Math.max(250, Math.round(fine * 0.8)));
  });

  it('junior pleader cuts fine 30% and custody 25% when defence loses', () => {
    const { player } = fixture();
    player.wanted = 2;
    const c = openCourtCase(player, 600, 1000, 400);
    const out = resolveCourtChoice(player, 'lawyer1', 600, () => 0.99);
    expect(out.convicted).toBe(true);
    expect(out.finePaid).toBe(700);
    expect(out.sentenceMinutes).toBe(300);
    expect(player.jailUntil).toBe(c.arrestedAt + 300);
    expect(player.cash).toBe(10000 - 350 - 700);
  });

  it('senior High-Court advocate can acquit a 5-star heist case, clearing wanted with no conviction', () => {
    const { player } = fixture();
    player.wanted = 5;
    openCourtCase(player, 600, 5000, 1440, { source: 'heist', charges: ['Armed Heist'] });
    const out = resolveCourtChoice(player, 'lawyer3', 600, () => 0.1);
    expect(out.acquitted).toBe(true);
    expect(player.activeCourtCase).toBeNull();
    expect(player.wanted).toBe(0);
    expect(player.jailUntil).toBe(0);
    expect(player.criminalConvictions || 0).toBe(0);
    expect(player.felonyDisqualified).toBeFalsy();
    expect(player.cash).toBe(10000 - 4500);
  });

  it('district lawyer acquits minor charges at 70% and halves serious custody', () => {
    const { player } = fixture();
    player.wanted = 3;
    openCourtCase(player, 600, 800, 210);
    expect(resolveCourtChoice(player, 'lawyer2', 600, () => 0.5).acquitted).toBe(true);
    player.wanted = 5;
    openCourtCase(player, 700, 2000, 1440);
    const out = resolveCourtChoice(player, 'lawyer2', 700, () => 0.1);
    expect(out.convicted).toBe(true);
    expect(out.sentenceMinutes).toBe(720);
  });

  it('conviction blocks civic jobs and Mayor candidacy, private work stays open', () => {
    const { sim, player } = fixture();
    player.wanted = 2;
    sim.command(player.id, { type: 'surrender' });
    expect(sim.command(player.id, { type: 'courtChoice', choice: 'guilty' })).toMatch(/Convicted/);
    expect(player.criminalConvictions).toBe(1);
    expect(player.felonyDisqualified).toBe(true);
    for (const role of ['police', 'teacher', 'paramedic', 'firefighter'] as const)
      expect(courtJobBlock(player, role)).toMatch(/expunge/);
    expect(courtJobBlock(player, 'Mayor Office Clerk')).toBeTruthy();
    expect(courtJobBlock(player, 'coder')).toBeUndefined();
    expect(candidacyBlock(player)).toMatch(/candidacy/);
    expect(mayorCandidacyBlock(player)).toMatch(/candidacy/);
    expect(sim.command(player.id, { type: 'fileCandidacy' })).toMatch(/candidacy/);
    player.jailUntil = 0; player.zone = 'town';
    expect(sim.command(player.id, { type: 'job', role: 'police' })).toMatch(/expunge/);
  });

  it('record expunges for ₹8,000 only after 7 crime-free days', () => {
    const { player } = fixture();
    player.wanted = 2;
    openCourtCase(player, 600, 500, 130);
    resolveCourtChoice(player, 'guilty', 600, () => 0.99);
    player.jailUntil = 0;
    expect(expungeRecord(player, 600 + 6 * 1440).ok).toBe(false);
    const out = expungeRecord(player, 600 + 130 + 7 * 1440);
    expect(out.ok).toBe(true);
    expect(player.criminalConvictions).toBe(0);
    expect(player.felonyDisqualified).toBe(false);
    expect(courtJobBlock(player, 'police')).toBeUndefined();
  });

  it('legacy saves without court fields load clean', () => {
    const { sim, player } = fixture();
    const state = structuredClone(sim.state) as any;
    delete state.players[player.id].activeCourtCase;
    const restored = new Simulation(state);
    const p = restored.state.players[player.id];
    expect(p.activeCourtCase).toBeUndefined();
    expect(p.criminalConvictions).toBeUndefined();
    expect(restored.command(p.id, { type: 'courtChoice', choice: 'bail' })).toMatch(/koi active case nahi/);
  });
});
