import { describe, expect, it } from 'vitest';
import { bankAppHtml, billsAppHtml, billsTotals, cibilGaugePercent, virtualCardLast4 } from '../client/bank-bills-ui';

const state: any = {
  minutes: 3 * 1440 + 600, players: {}, npcs: {},
  communityAid: { balance: 47176, debt: 0, salaryTaxRate: .05, businessTaxRate: .3 },
  ledger: [
    { at: 1440, actor: 'p1', amount: 1330, reason: 'Salary <b>paid</b>' },
    { at: 1500, actor: 'p1', amount: -1800, reason: 'Weekly rent and utilities' },
    { at: 1600, actor: 'other', amount: 999, reason: 'Not mine' },
  ],
};
const player: any = {
  id: 'p1', name: 'Asha <script>alert(1)</script>', cash: 2253, bank: 19000, salary: 1330,
  debt: 0, creditScore: 760, rentDue: 7 * 1440, electricityDue: 30 * 1440, bills: [
    { id: 'elec-1', category: 'electricity', title: 'Electricity bill (bijli)', amount: 660, paidAmount: 0, outstanding: 660, lateFee: 60, createdAt: 0, dueAt: 1440, status: 'unpaid', debtBacked: false },
    { id: 'fine-1', category: 'traffic_fine', title: 'Traffic fine', amount: 500, paidAmount: 500, outstanding: 0, createdAt: 0, status: 'paid', paidAt: 2000, debtBacked: false },
  ],
};

describe('bank neobank', () => {
  it('renders virtual card, CIBIL, loan form, joint slot and passbook, escaped', () => {
    const html = bankAppHtml(state, player, { accessible: true, showBillsShortcut: true, jointHtml: '<section>JOINT-SLOT</section>' });
    expect(html).toContain('VIRTUAL CARD');
    expect(html).toContain(`••••&nbsp;••••&nbsp;••••&nbsp;${virtualCardLast4('p1')}`);
    expect(html).toContain('₹19,000');
    expect(html).toContain('JOINT-SLOT');
    expect(html).toContain('CIBIL credit score');
    expect(html).toContain('760');
    expect(html).toContain('Excellent');
    expect(html).toContain('data-form="bank"');
    expect(html).toContain('value="deposit"');
    expect(html).toContain('value="withdraw"');
    expect(html).toContain('data-form="loan"');
    expect(html).toContain('Apply for loan');
    expect(html).toContain('data-action="app" data-app="bills"');
    expect(html).toContain('Passbook');
    expect(html).toContain('Salary &lt;b&gt;paid&lt;/b&gt;');
    expect(html).not.toContain('Not mine');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
  it('shows EMI progress + prepay and debt repayment when loan/debt exist; disables transfer away from bank', () => {
    const p = { ...player, debt: 800, loan: { principal: 10000, balance: 4200, emi: 700, termDays: 14, takenDay: 1, nextDueDay: 5, paidCount: 6, missedCount: 1 } };
    const html = bankAppHtml(state, p, { accessible: false, showBillsShortcut: false, jointHtml: '' });
    expect(html).toContain('Your loan · EMI');
    expect(html).toContain('₹4,200');
    expect(html).toContain('6 EMI paid · 1 missed');
    expect(html).toContain('data-form="loan-prepay"');
    expect(html).toContain('data-form="debt"');
    expect(html).toContain('Visit Nagar Bank or its street ATM');
    expect(html).toMatch(/value="deposit"[^>]*disabled/);
    expect(html).not.toContain('data-app="bills"');
  });
  it('gauge clamps 300-900', () => {
    expect(cibilGaugePercent(100)).toBe(0);
    expect(cibilGaugePercent(600)).toBe(50);
    expect(cibilGaugePercent(1200)).toBe(100);
  });
});

describe('bills CRED redesign', () => {
  it('total due excludes upcoming rent/bijli; power-cut alert, recharge packs, aid shortcut', () => {
    const p = { ...player, powerCut: true };
    const html = billsAppHtml(state, p, { unavailable: false });
    expect(html).toContain('Total due now');
    expect(html).toContain('₹660'); // due now, not + rent 1800 + bijli upcoming
    expect(html).toContain('Bijli kati hui hai');
    expect(html).toContain('power cut');
    expect(html).toContain('data-action="pay-bill" data-bill-id="elec-1" data-source="cash"');
    expect(html).toContain('data-action="pay-bill" data-bill-id="elec-1" data-source="bank"');
    expect(html).toContain('includes ₹60 late fee');
    for (const [pack, price, days] of [[0, 149, 28], [1, 299, 56], [2, 499, 84]] as const) {
      expect(html).toContain(`data-action="recharge-buy" data-pack="${pack}" data-price="${price}"`);
      expect(html).toContain(`₹${price}`);
      expect(html).toContain(`${days} days`);
    }
    expect(html).toContain('Next rent');
    expect(html).toContain('₹1,800');
    expect(html).toContain('data-action="aid"');
    expect(html).toContain('Apply for Community Aid support');
    expect(html).toContain('data-action="app" data-app="aid"');
    expect(html).toContain('data-action="app" data-app="bank"');
    expect(html).toContain('Payment history');
    expect(html).toContain('Paid ✓');
  });
  it('disables pay/recharge when unavailable or unaffordable; totals helper', () => {
    const broke = { ...player, cash: 10, bank: 10 };
    const html = billsAppHtml(state, broke, { unavailable: false });
    expect(html).toMatch(/data-source="cash" disabled/);
    expect(html).toContain('Short by');
    expect(html).toMatch(/data-pack="0" data-price="149" disabled/);
    expect(billsTotals([
      { status: 'unpaid', outstanding: 100 } as any,
      { status: 'unpaid', outstanding: 1800, upcoming: true } as any,
      { status: 'paid', outstanding: 0 } as any,
    ])).toEqual({ dueNow: 100, upcoming: 1800, dueCount: 1, upcomingCount: 1 });
  });
  it('recharge active state shown from gangApp.rechargeUntil', () => {
    const p = { ...player, gangApp: { rechargeUntil: 40 } };
    const html = billsAppHtml(state, p, { unavailable: false });
    expect(html).toContain('Active until day 40');
  });
});
