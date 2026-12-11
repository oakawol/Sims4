import { describe, it, expect } from 'vitest';
import { Simulation } from '../shared/sim';
import { applyTownDecision, tickTownDecisions, townDecisionContext, townDecisionDue, venueEventThink, ensureTownDecisions } from '../shared/town-decisions';

function simAt(day: number, minute = 600) {
  const sim = new Simulation();
  sim.state.minutes = day * 1440 + minute;
  return sim;
}

describe('town-decision reviews', () => {
  it('due every 2 days from 06:00, once per cycle', () => {
    expect(townDecisionDue(simAt(0, 359).state)).toBe(false);
    expect(townDecisionDue(simAt(0, 360).state)).toBe(true);
    expect(townDecisionDue(simAt(1).state)).toBe(false);
    const sim = simAt(2);
    expect(applyTownDecision(sim.state)).toBeTruthy();
    expect(townDecisionDue(sim.state)).toBe(false);
    expect(applyTownDecision(sim.state)).toBeUndefined();
  });

  it('fallback raises taxes when fund is short, records review + ledger', () => {
    const sim = simAt(0);
    const beforeS=sim.state.communityAid.salaryTaxRate,beforeB=sim.state.communityAid.businessTaxRate;
    sim.state.communityAid.balance = 100; sim.state.communityAid.debt = 5000;
    const record = applyTownDecision(sim.state)!;
    expect(record.source).toBe('fallback');
    expect(sim.state.communityAid.salaryTaxRate).toBeCloseTo(beforeS); // salary tax untouched
    expect(sim.state.communityAid.businessTaxRate).toBeCloseTo(beforeB+0.02);
    expect(sim.state.communityAid.reviews.at(-1)).toMatchObject({ day: 0, source: 'fallback' });
    expect(sim.state.communityAid.ledger.some((e: any) => /Tax review/.test(e.reason))).toBe(true);
  });

  it('Kilo proposal is clamped and step-limited, gang export 10-15', () => {
    const sim = simAt(4); const beforeS=sim.state.communityAid.salaryTaxRate,beforeB=sim.state.communityAid.businessTaxRate;
    const record = applyTownDecision(sim.state, {
      salaryTaxRate: 0.99, businessTaxRate: -1,
      gangExport: { malwa: 99, sarafa: 1 }, venueKind: 'birthday', reason: 'AI bola',
    }, 'kilo-auto')!;
    expect(record.salaryTaxRate).toBeCloseTo(beforeS); // salary tax untouched
    expect(record.businessTaxRate).toBeCloseTo(beforeB-0.02); // -2% step max
    expect(record.gangExport).toEqual({ malwa: 15, sarafa: 10 });
    const factions = (sim.state as any).gangs.factions;
    expect(factions.malwa.aiExportTarget).toBe(15);
    expect(factions.malwa.productionTarget).toBeGreaterThan(0);
    expect(factions.malwa.marketLog).toContain('Kilo Auto market review');
    expect(ensureTownDecisions(sim.state).venueEvent?.kind).toBe('birthday');
  });

  it('context carries real aid/gang numbers and ranges', () => {
    const sim = simAt(0);
    const ctx = townDecisionContext(sim.state);
    expect(ctx.communityAid.ranges.salaryTaxRate).toEqual([0.03, 0.10]);
    expect(ctx.gangs.malwa.exportRange).toEqual([10, 15]);
    expect(ctx.venue.kinds).toEqual(['wedding', 'birthday', 'party']);
  });

  it('venue event: invites everyone, decor, guests walk in, finishes', () => {
    const sim = simAt(0);
    applyTownDecision(sim.state, { venueKind: 'wedding', reason: 'shaadi' }, 'kilo-auto');
    const event = ensureTownDecisions(sim.state).venueEvent!;
    expect(event).toMatchObject({ kind: 'wedding', day: 2, buildingId: 'sarafa', phase: 'announced', playerInvited: true });
    expect(event.decoration).toContain('mandap');
    expect(event.invitedCount).toBeGreaterThanOrEqual(Object.keys(sim.state.npcs).length);
    expect(event.guestIds.length).toBeGreaterThan(0);
    expect(sim.state.news.some(n => n.title.includes('Sarafa Community Hall'))).toBe(true);

    sim.state.minutes = 2 * 1440 + 17 * 60 + 30;
    const notices = tickTownDecisions(sim.state);
    expect(event.phase).toBe('active');
    expect(notices.some(n => n.includes('nyota'))).toBe(true);

    const guest = sim.state.npcs[event.guestIds[0]];
    guest.vehicle = undefined; guest.jailUntil = 0; guest.hospitalUntil = 0;
    let goalZone = '';
    expect(venueEventThink(sim.state, guest, (_a, zone) => { goalZone = zone; }, false)).toBe(true);
    expect(goalZone).toBe('sarafa');
    expect(venueEventThink(sim.state, guest, () => {}, true)).toBe(false); // on shift: no pull

    sim.state.minutes = 2 * 1440 + 21 * 60;
    tickTownDecisions(sim.state);
    expect(event.phase).toBe('finished');
  });

  it('sim tick fallback applies review by 18:00 without AI', () => {
    const sim = simAt(2, 17 * 60);
    tickTownDecisions(sim.state);
    expect(ensureTownDecisions(sim.state).lastReviewDay).toBeUndefined();
    sim.state.minutes = 2 * 1440 + 18 * 60;
    const notices = tickTownDecisions(sim.state);
    expect(ensureTownDecisions(sim.state).lastReviewDay).toBe(2);
    expect(notices.some(n => n.includes('tax review'))).toBe(true);
  });
});
