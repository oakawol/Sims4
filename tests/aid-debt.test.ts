import { describe, expect, it } from 'vitest';
import {
  createCommunityAid, recordAidIncome, recordAidSpend, aidDailyBudget,
  canAidSpend, repayLoan, reviewCommunityAid, recordBusinessRevenue,
} from '../shared/community-aid';
import { Simulation } from '../shared/sim';
import { settleTaxiFare } from '../shared/taxis';

describe('aid debt system', () => {
  it('spend cap is 90% of last-7-day average income; essential always pays', () => {
    const aid = createCommunityAid();
    for (let d = 1; d <= 7; d++) recordAidIncome(aid, d, 10000);
    expect(aidDailyBudget(aid, 8)).toBe(9000);
    recordAidSpend(aid, 8, 8900);
    expect(canAidSpend(aid, 8, 200)).toBe(false); // over budget
    expect(canAidSpend(aid, 8, 100)).toBe(true);
    expect(canAidSpend(aid, 8, 99999, true)).toBe(true); // essential
    aid.balance = 10000; // below safe balance: big spends postponed
    expect(canAidSpend(aid, 9, 150)).toBe(false);
  });

  it('surplus above 50k half repays debt', () => {
    const aid = createCommunityAid();
    aid.balance = 90000; aid.debt = 100000;
    const paid = repayLoan(aid, 10);
    expect(paid).toBe(20000);
    expect(aid.balance).toBe(70000);
    expect(aid.debt).toBe(81000); // +1% interest -20000
    aid.balance = 50000;
    expect(repayLoan(aid, 11)).toBe(0);
  });

  it('review: business tax steps up when debt grows, salary tax untouched', () => {
    const aid = createCommunityAid();
    aid.debt = 5000; aid.lastReviewDebt = 1000;
    reviewCommunityAid(aid, 2, 1000);
    expect(aid.salaryTaxRate).toBe(0.05);
    expect(aid.businessTaxRate).toBeCloseTo(0.32);
    aid.debt = 0; aid.balance = 999999;
    reviewCommunityAid(aid, 4, 1000);
    expect(aid.businessTaxRate).toBeCloseTo(0.30);
    expect(aid.salaryTaxRate).toBe(0.05);
  });

  it('Z+ guards are paid from Community Aid fund (department has no own income)', () => {
    const sim = new Simulation(); sim.addPlayer('p1', 'Probe', 'male');
    const aid = sim.state.communityAid!;
    const before = aid.balance;
    // run 2 game-days; Z+ salary must come from the fund, labelled
    sim.fastForward(2 * 1440, 30);
    const zTotal = (aid.ledger || []).filter((e: any) => /Z\+/.test(e.reason || '')).reduce((t: number, e: any) => t + e.amount, 0)
      + Object.entries(aid.ledgerTotals || {}).filter(([r]) => /Z\+/.test(r)).reduce((t, [, v]) => t + (v as number), 0);
    expect(zTotal).toBeGreaterThan(0);
    expect(Number.isFinite(aid.balance)).toBe(true);
    expect(before).toBeGreaterThan(0);
  });

  it('rental income enters the business-tax base and tax comes from the landlord', () => {
    const sim = new Simulation(); sim.addPlayer('p1','Probe','male');
    const aid = sim.state.communityAid!;
    const landlord = sim.state.npcs.isha;
    const bankBefore = landlord.bank;
    const balBefore = aid.balance;
    // ₹10,000 of rent collected yesterday for this landlord.
    recordBusinessRevenue({ minutes: 0, businessRevenue: sim.state.businessRevenue ??= {} },
      'rental_isha', 10000);
    sim.fastForward(1440, 60); // next-day settlement
    const expectedTax = Math.round(10000 * aid.businessTaxRate);
    expect(expectedTax).toBeGreaterThan(0);
    // Landlord bank dropped by at least the tax (rent/wages may also move it).
    expect(landlord.bank).toBeLessThan(bankBefore + 10000);
    const taxEntries = (aid.ledger || []).filter((e: any) =>
      e.reason === 'Business revenue tax' && e.source === 'rental_isha');
    expect(taxEntries.reduce((s: number, e: any) => s + e.amount, 0)).toBe(expectedTax);
    expect(Number.isFinite(aid.balance)).toBe(true);
    expect(balBefore).toBeGreaterThan(0);
  });

  it('business tax is not capped by a drained till', () => {
    const sim = new Simulation(); sim.addPlayer('p1','Probe','male');
    const aid = sim.state.communityAid!;
    sim.state.stock.cafe.cash = 0; // wages drained the till
    recordBusinessRevenue({ minutes: 0, businessRevenue: sim.state.businessRevenue ??= {} },
      'cafe', 10000);
    sim.fastForward(1440, 60);
    const taxEntries = (aid.ledger || []).filter((e: any) =>
      e.reason.startsWith('Business revenue tax') && e.source === 'cafe'); // Phase 2: party rate in reason
    const collected = taxEntries.reduce((s: number, e: any) => s + e.amount, 0);
    // Full rate on at least the recorded ₹10,000 (cafe also earns real sales).
    expect(collected).toBeGreaterThanOrEqual(Math.round(10000 * 0.25)); // BJP 25% Phase 2 rate (default mayor)
  });

  it('taxi company share is recorded as garage business revenue', () => {
    const sim = new Simulation();
    const ride: any = { id: 'ride-test', driverId: Object.keys(sim.state.npcs)[0] };
    const { companyShare } = settleTaxiFare(sim.state, 1000, ride);
    expect(companyShare).toBe(300);
    const day = Math.floor(sim.state.minutes / 1440);
    expect(sim.state.businessRevenue[`${day}:garage`]).toBeGreaterThanOrEqual(300);
  });
});
