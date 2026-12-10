import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { deductPF, payElderPensions, creditBijliRevenue, collectNpcBijli, tickPensionEconomy, ELDER_PENSION_DAILY } from '../shared/pension';
import { payPlayerBill, playerBills, ELECTRICITY_BILL_AMOUNT } from '../shared/bills';
import { createCommunityAid } from '../shared/community-aid';

describe('PF 2%, elder pension and Bijli -> Community Aid', () => {
  it('deducts 2% PF into pfBalance and the city pensionFund', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Resident', 'male');
    const p = sim.state.players.p;
    expect(deductPF(sim.state, p, 1000)).toBe(20);
    expect(p.pfBalance).toBe(20);
    expect(sim.state.pensionFund).toBe(20);
    expect(deductPF(sim.state, p, 585)).toBe(12);
    expect(p.pfBalance).toBe(32);
    expect(sim.state.pensionFund).toBe(32);
  });

  it('pays ₹500/day elder pension from pensionFund first, idempotent per day', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Resident', 'male');
    const elder = Object.values(sim.state.npcs)[0];
    elder.age = 65; elder.retired = true;
    const young = Object.values(sim.state.npcs)[1];
    young.age = 30; delete young.retired;
    sim.state.pensionFund = 1000;
    const bankBefore = elder.bank, youngBefore = young.bank;
    expect(payElderPensions(sim.state, 5)).toBeGreaterThanOrEqual(ELDER_PENSION_DAILY);
    expect(elder.bank).toBe(bankBefore + 500);
    expect(young.bank).toBe(youngBefore);
    // Same day again: no double pay.
    payElderPensions(sim.state, 5);
    expect(elder.bank).toBe(bankBefore + 500);
    // Next day pays again.
    payElderPensions(sim.state, 6);
    expect(elder.bank).toBe(bankBefore + 1000);
  });

  it('covers pension shortfall from Community Aid with fallback ledger entry', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Resident', 'male');
    // Isolate: only one elder in town.
    for (const npc of Object.values(sim.state.npcs)) { npc.age = 30; delete npc.retired; delete npc.lastPensionDay; }
    const elder = Object.values(sim.state.npcs)[0];
    elder.age = 70; elder.retired = true;
    sim.state.pensionFund = 200;
    sim.state.communityAid = createCommunityAid();
    const aidBefore = sim.state.communityAid.balance;
    const bankBefore = elder.bank;
    payElderPensions(sim.state, 3);
    expect(elder.bank).toBe(bankBefore + 500);
    expect(sim.state.pensionFund).toBe(0);
    expect(sim.state.communityAid.balance).toBe(aidBefore - 300);
    expect(sim.state.communityAid.ledger.some((e: any) =>
      e.reason === 'Elder Pension Disbursement (Community Aid Fallback)' && e.amount === 300)).toBe(true);
  });

  it('borrows from community bank when Aid cannot cover the fallback', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Resident', 'male');
    for (const npc of Object.values(sim.state.npcs)) { npc.age = 30; delete npc.retired; delete npc.lastPensionDay; }
    const elder = Object.values(sim.state.npcs)[0];
    elder.age = 80; elder.retired = true;
    sim.state.pensionFund = 0;
    sim.state.communityAid = createCommunityAid();
    sim.state.communityAid.balance = 100;
    const bankBefore = elder.bank;
    payElderPensions(sim.state, 2);
    expect(elder.bank).toBe(bankBefore + 500);
    expect(sim.state.communityAid.debt).toBe(400);
    expect(sim.state.communityAid.balance).toBe(0);
  });

  it('routes player bijli bill payment 100% into Community Aid', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Resident', 'male');
    const p = sim.state.players.p;
    p.bank = 5000;
    sim.state.communityAid = createCommunityAid();
    const aidBefore = sim.state.communityAid.balance;
    const bill = playerBills(sim.state, p).find(item => item.source === 'electricity_due')!;
    const result = payPlayerBill(sim.state, p, bill.id, 'bank', () => {});
    expect(result).toContain('electricity bill');
    expect(sim.state.communityAid.balance).toBe(aidBefore + ELECTRICITY_BILL_AMOUNT);
    expect(sim.state.communityAid.ledger.some((e: any) =>
      e.reason === 'Bijli Vibhag electricity bill revenue' && e.amount === ELECTRICITY_BILL_AMOUNT)).toBe(true);
  });

  it('collects monthly NPC household bijli into Community Aid once per cycle', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Resident', 'male');
    sim.state.communityAid = createCommunityAid();
    const aidBefore = sim.state.communityAid.balance;
    const collected = collectNpcBijli(sim.state, 0);
    expect(collected).toBeGreaterThan(0);
    expect(sim.state.communityAid.balance).toBe(aidBefore + collected);
    expect(collectNpcBijli(sim.state, 1)).toBe(0);
    expect(collectNpcBijli(sim.state, 30)).toBeGreaterThan(0);
  });

  it('creditBijliRevenue and tickPensionEconomy are safe on old saves', () => {
    const sim = new Simulation(); sim.addPlayer('p', 'Resident', 'male');
    delete sim.state.pensionFund; delete sim.state.communityAid;
    expect(creditBijliRevenue(sim.state, 'p', 420)).toBe(420);
    expect(sim.state.communityAid.balance).toBe(50000 + 420);
    const result = tickPensionEconomy(sim.state, 0);
    expect(result.bijli).toBeGreaterThan(0);
    expect(sim.state.pensionFund).toBeGreaterThanOrEqual(0);
  });
});
