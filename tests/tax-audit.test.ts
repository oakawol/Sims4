import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import {
  BUSINESS_TAX_MIN, SALARY_TAX_MIN, clampTaxRates, createCommunityAid,
  payBusinessTax, payImamSalary, retainSalaryTax,
} from '../shared/community-aid';
import { settleTaxiFare } from '../shared/taxis';
import { payslipBreakup } from '../shared/work-rewards';

describe('tax audit fixes', () => {
  it('recharge: pura paisa seedha Community Aid fund me, business tax nahi', () => {
    const sim = new Simulation(); const p = sim.addPlayer('p1', 'Probe', 'male');
    p.cash = 1000;
    const aid = sim.state.communityAid!; const before = aid.balance;
    expect(sim.command('p1', { type: 'rechargeBuy', pack: 0 } as never)).toBe('OK');
    expect(p.cash).toBe(851);
    expect(aid.balance).toBe(before + 149); // 100%, not 30% business tax
    expect(Object.keys(sim.state.businessRevenue || {}).some(k => k.endsWith(':telecom'))).toBe(false);
    expect(aid.ledger.some((e: any) => /Mobile Recharge \(Sarkari Telecom\)/.test(e.reason) && e.amount === 149)).toBe(true);
    // NPC recharge bhi pura fund me
    const npc = Object.values(sim.state.npcs)[0]; npc.cash = 500;
    (sim as any).transaction(npc, -149, 'Mobile recharge (28 days)', undefined, 'telecom');
    expect(aid.balance).toBe(before + 298);
  });

  it('rate floor: purani/AI rates floor se neeche nahi ja sakti', () => {
    const aid = createCommunityAid();
    aid.salaryTaxRate = 0; aid.businessTaxRate = 0.01;
    clampTaxRates(aid);
    expect(aid.salaryTaxRate).toBe(SALARY_TAX_MIN);
    expect(aid.businessTaxRate).toBe(BUSINESS_TAX_MIN);
    // Tax calculation itself enforces the floor even without clamp first
    aid.salaryTaxRate = 0; aid.businessTaxRate = 0;
    const actor: any = { id: 'x' };
    expect(retainSalaryTax(aid, 0, actor, 1000)).toBe(30); // 3% floor
    expect(payBusinessTax(aid, 0, 'cafe', 10000)).toBe(1500); // 15% floor
    expect(payslipBreakup(1000, 0).tax).toBe(30);
    expect(payslipBreakup(1000, 0.5).tax).toBe(100); // ceiling 10%
  });

  it('imam stipend par bhi salary tax, gross ledger me', () => {
    const sim = new Simulation(); const imam = sim.state.npcs.civic_imam;
    const aid = createCommunityAid(); const before = aid.balance, cash = imam.cash;
    expect(payImamSalary(aid, 1, imam)).toBe(1000);
    expect(aid.balance).toBe(before - 950);
    expect(imam.cash).toBe(cash + 950);
  });

  it('taxi driver share aur gig income par salary tax', () => {
    const sim = new Simulation(); const p = sim.addPlayer('p1', 'Probe', 'male');
    const aid = sim.state.communityAid!; aid.salaryTaxRate = 0.05; // explicit rate for exact math
    const driver = sim.state.npcs.taxi_day1; const bank = driver.bank, aidBefore = aid.balance;
    settleTaxiFare(sim.state, 1000, { id: 'r-tax', driverId: driver.id } as never);
    expect(driver.bank).toBe(bank + 700 - 35);
    expect(aid.balance).toBe(aidBefore + 35);
    // Player gig credit: gross 1000, tax 50, net 950
    p.cash = 0;
    const net = (sim as any).transaction(p, 1000, 'Gig taxi ride fare + tip', 'gig');
    expect(net).toBe(950); expect(p.cash).toBe(950);
    expect(aid.balance).toBe(aidBefore + 85);
    expect(sim.state.ledger.some(l => l.actor === p.id && l.amount === 950 && /salary tax/.test(l.reason))).toBe(true);
  });
});
