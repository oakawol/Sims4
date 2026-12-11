import { billAdvanceLocked, billAdvanceMessage, playerBills, type BillView } from '../shared/bills';
import { creditBand, creditDailyRate, creditScore, loanBlockReason, loanLimit, loanQuote, LOAN_MIN } from '../shared/loans';
import { RECHARGE_PACKS } from '../shared/town-services';

/** Escape every interpolated string (names, bill titles, ledger reasons). */
export const bbEsc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const money = (n = 0) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const clock = (minutes: number) =>
  `${String(Math.floor((((minutes % 1440) + 1440) % 1440) / 60)).padStart(2, '0')}:${String(Math.floor(((minutes % 60) + 60) % 60)).padStart(2, '0')}`;
const dayOf = (minutes: number) => Math.floor(minutes / 1440) + 1;

/** Deterministic masked virtual-card number derived from the account id. */
export function virtualCardLast4(id: unknown): string {
  let h = 2166136261;
  for (const ch of String(id ?? 'paisa')) { h ^= ch.codePointAt(0) ?? 0; h = Math.imul(h, 16777619); }
  return String(1000 + ((h >>> 0) % 9000));
}
/** CIBIL 300–900 mapped to a 0–100 gauge fill. */
export const cibilGaugePercent = (score: number) =>
  Math.max(0, Math.min(100, Math.round(((Math.max(300, Math.min(900, score)) - 300) / 600) * 100)));

export interface BillsTotals { dueNow: number; upcoming: number; dueCount: number; upcomingCount: number }
export function billsTotals(bills: BillView[]): BillsTotals {
  const unpaid = bills.filter(b => b.status === 'unpaid');
  const now = unpaid.filter(b => !b.upcoming), soon = unpaid.filter(b => b.upcoming);
  const sum = (xs: BillView[]) => Math.round(xs.reduce((s, b) => s + (b.outstanding || 0), 0) * 100) / 100;
  return { dueNow: sum(now), upcoming: sum(soon), dueCount: now.length, upcomingCount: soon.length };
}

const ledgerIcon = (reason: string) =>
  /salary|wage|support|pension/i.test(reason) ? '↓' : /emi|loan|debt/i.test(reason) ? '◈'
  : /rent/i.test(reason) ? '⌂' : /electric|bijli/i.test(reason) ? '⚡' : /recharge/i.test(reason) ? '▣' : '•';

/**
 * Paisa neobank: virtual card, joint account (injected, actions preserved),
 * CIBIL gauge, deposit/withdraw, debt, loan/EMI and passbook. All forms keep
 * their original data-form names so ui.ts handlers are unchanged.
 */
export function bankAppHtml(state: any, p: any, opts: { accessible: boolean; showBillsShortcut: boolean; jointHtml: string }): string {
  const score = creditScore(p), limit = loanLimit(p), blocked = loanBlockReason(p);
  const pct = cibilGaugePercent(score);
  const quote = loanQuote(Math.min(5000, Math.max(LOAN_MIN, limit)), 14, score);
  const loan = p.loan;
  const emiTotal = loan ? loan.paidCount + Math.max(1, Math.ceil(loan.balance / Math.max(1, loan.emi))) : 0;
  const emiPct = loan && emiTotal ? Math.round((loan.paidCount / emiTotal) * 100) : 0;
  const aid = state?.communityAid ?? {};
  const passbook = (state?.ledger ?? []).filter((l: any) => l.actor === p.id).slice(-12).reverse();
  return `<div class="bb bb-bank">
  <section class="bb-card" aria-label="Paisa virtual card">
    <div class="bb-card-top"><span>PAISA · NAGAR BANK</span><span class="bb-chip" aria-hidden="true"></span><span class="bb-nfc" aria-hidden="true">)))</span></div>
    <small>VIRTUAL CARD · AVAILABLE IN BANK</small>
    <h2>${money(p.bank)}</h2>
    <p class="bb-card-num" aria-label="Card ending ${virtualCardLast4(p.id)}">••••&nbsp;••••&nbsp;••••&nbsp;${virtualCardLast4(p.id)}</p>
    <div class="bb-card-foot"><span>${bbEsc(p.name)}</span><strong>Cash in hand ${money(p.cash)}</strong></div>
  </section>
  <div class="bb-pills">
    <span>Daily rate<strong>${money(p.salary || 0)}</strong></span>
    <span>Debt<strong class="${p.debt ? 'bb-neg' : ''}">${money(p.debt || 0)}</strong></span>
    <span>Total money<strong>${money((p.bank || 0) + (p.cash || 0))}</strong></span>
  </div>
  ${opts.showBillsShortcut ? '<div class="bb-quick"><button type="button" data-action="app" data-app="bills" class="bb-quick-btn">🧾 Open bills</button><button type="button" data-action="app" data-app="aid" class="bb-quick-btn">✚ Community Aid</button></div>' : ''}
  ${opts.jointHtml}
  <section class="bb-panel" aria-label="Credit score">
    <div class="bb-head"><h3>CIBIL credit score</h3><span>${bbEsc(creditBand(score))}</span></div>
    <div class="bb-cibil"><strong>${score}</strong><div class="bb-gauge" role="img" aria-label="Credit score ${score} of 900, ${bbEsc(creditBand(score))}"><i style="width:${pct}%"></i></div><small>300 · Poor — 900 · Excellent</small></div>
    <div class="bb-grid">
      <span>Loan limit<strong>${money(limit)}</strong></span>
      <span>Interest<strong>${(creditDailyRate(score) * 100).toFixed(2)}%/day</strong></span>
    </div>
    <p class="bb-note">Paying EMI on time raises your score (+5, +20 on the final EMI); a missed EMI drops it by 25. A better score means a bigger loan limit and lower interest.</p>
  </section>
  <section class="bb-panel" aria-label="Move your money">
    <div class="bb-head"><h3>Move your money</h3><span>${opts.accessible ? 'Bank / ATM nearby' : 'Visit Nagar Bank'}</span></div>
    <p class="bb-note">${opts.accessible ? 'Bank or ATM nearby.' : 'Visit Nagar Bank or its street ATM to deposit and withdraw.'}</p>
    <form data-form="bank" class="bb-form"><label>Amount<input type="number" name="amount" min="1" max="100000" value="100" required aria-label="Bank transfer amount"></label>
    <div class="bb-pair"><button type="submit" name="operation" value="deposit" class="bb-btn" ${opts.accessible ? '' : 'disabled'}>Deposit</button><button type="submit" name="operation" value="withdraw" class="bb-btn bb-btn-ghost" ${opts.accessible ? '' : 'disabled'}>Withdraw</button></div></form>
    ${p.debt ? `<form data-form="debt" class="bb-form bb-form-sep"><label>Debt repayment<input type="number" name="amount" min="1" max="${Math.ceil(p.debt)}" value="${Math.min(100, Math.ceil(p.debt))}" required></label><button type="submit" class="bb-btn bb-btn-full">Repay debt</button></form>` : ''}
  </section>
  <section class="bb-panel" aria-label="Bank loan">
    ${loan ? `<div class="bb-head"><h3>Your loan · EMI</h3><span>Next EMI day ${Number(loan.nextDueDay) + 1}</span></div>
    <div class="bb-emi"><strong>${money(loan.balance)}</strong><span>balance left · EMI ${money(loan.emi)}/day</span>
    <div class="bb-gauge" role="img" aria-label="${loan.paidCount} EMI paid"><i style="width:${emiPct}%"></i></div>
    <small>${loan.paidCount} EMI paid · ${loan.missedCount} missed · auto-debits daily from bank, then cash</small></div>
    <form data-form="loan-prepay" class="bb-form"><label>Prepay amount<input type="number" name="amount" min="1" max="${loan.balance}" value="${Math.min(loan.emi, loan.balance)}" required></label><button type="submit" class="bb-btn bb-btn-full">Prepay loan</button></form>`
    : `<div class="bb-head"><h3>Bank loan</h3><span>Up to ${money(limit)}</span></div>
    <p class="bb-note">Apply right here in the Bank app — no need to visit Nagar Bank. ${limit>0?`You can borrow up to ${money(limit)} (20× daily salary, adjusted by your credit score).`:'Loan limit salary se banta hai (20× daily salary).'} EMI auto-debits daily from bank, then cash. Example: ${money(Math.min(5000, Math.max(LOAN_MIN, limit)))} for 14 days ≈ EMI ${money(quote.emi)}/day.</p>
    ${blocked ? `<p class="bb-note" role="status">${bbEsc(blocked)}</p>` : ''}
    <form data-form="loan" class="bb-form"><label>Loan amount${limit>=LOAN_MIN?` (₹${LOAN_MIN}–${money(limit)})`:" (salary chahiye)"}<input type="number" name="amount" min="${LOAN_MIN}" max="${limit}" value="${Math.min(5000, Math.max(LOAN_MIN, limit))}" required></label>
    <label>Term<select name="termDays"><option value="7">7 days</option><option value="14" selected>14 days</option><option value="30">30 days</option></select></label>
    <button type="submit" class="bb-btn bb-btn-full" ${blocked ? 'disabled' : ''}>${blocked ? 'Loan not available yet' : 'Apply for loan'}</button></form>`}
  </section>
  <section class="bb-panel" aria-label="Community Aid">
    <div class="bb-head"><h3>Community Aid</h3><span>₹400/day support</span></div>
    <div class="bb-grid">
      <span>Fund balance<strong>${money(aid.balance ?? 50000)}</strong></span>
      <span>Fund debt<strong>${money(aid.debt ?? 0)}</strong></span>
      <span>Salary tax<strong>${Math.round((aid.salaryTaxRate ?? .05) * 100)}%</strong></span>
      <span>Business tax<strong>${Math.round((aid.businessTaxRate ?? .3) * 100)}%</strong></span>
    </div>
    <p class="bb-note">Unemployed support ₹400/day from Community Aid. Mayor reviews tax rates every 2 days.</p>
  </section>
  <section class="bb-panel" aria-label="Passbook">
    <div class="bb-head"><h3>Passbook</h3><span>Recent transactions</span></div>
    ${passbook.map((l: any) => `<div class="bb-row"><span class="bb-row-icon" aria-hidden="true">${ledgerIcon(String(l.reason ?? ''))}</span><span class="bb-row-main"><strong>${bbEsc(l.reason)}</strong><small>Day ${dayOf(l.at)} · ${clock(l.at)}</small></span><b class="${l.amount < 0 ? 'bb-neg' : 'bb-pos'}">${l.amount > 0 ? '+' : ''}${money(l.amount)}</b></div>`).join('') || '<p class="bb-note">Your first transaction is still ahead.</p>'}
  </section>
</div>`;
}

const billIcon = (bill: BillView) =>
  bill.category === 'rent' ? '🏠' : bill.category === 'electricity' ? '⚡'
  : bill.category === 'traffic_fine' ? '🚦' : bill.category === 'medical' ? '🏥' : '🧾';

/**
 * CRED-style Bills: total-due hero, power-cut alert, per-bill cash/bank pay
 * (original pay-bill action), recharge packs 149/299/499, rent/electricity
 * upcoming summary, Community Aid shortcut and receipt history.
 */
export function billsAppHtml(state: any, p: any, opts: { unavailable: boolean }): string {
  const bills = playerBills(state, p);
  const totals = billsTotals(bills);
  const due = bills.filter(b => b.status === 'unpaid');
  const history = bills.filter(b => b.status === 'paid');
  const earlier = bills.filter(b => b.status === 'recorded');
  const nextRent = due.find(b => b.category === 'rent' && b.upcoming);
  const nextBijli = due.find(b => b.category === 'electricity' && b.upcoming);
  const rechargeUntil = (p as any)?.gangApp?.rechargeUntil;
  const rechargeActive = (rechargeUntil ?? -1) > Math.floor((state?.minutes ?? 0) / 1440);
  const row = (bill: BillView) => {
    const timing = bill.upcoming ? `Upcoming · due day ${dayOf(bill.dueAt || 0)} · ${clock(bill.dueAt || 0)}`
      : bill.status === 'recorded' ? 'Earlier save · payment status unavailable'
      : bill.status === 'paid' ? bill.paidAt === undefined ? 'Settled before bill history' : `Paid day ${dayOf(bill.paidAt)} · ${clock(bill.paidAt)}`
      : `Due now${bill.debtBacked ? ' · included in debt' : ''}`;
    const balance = bill.status === 'paid' ? `${money(bill.paidAmount)} paid`
      : bill.status === 'recorded' ? `${money(bill.amount)} recorded`
      : `${money(bill.outstanding)} outstanding${bill.lateFee ? ` · includes ${money(bill.lateFee)} late fee` : ''}`;
    const advanceLocked = billAdvanceLocked(bill, state?.minutes ?? 0);
    const payBtn = (source: 'cash' | 'bank', have: number) =>
      `<button type="button" class="bb-btn ${source === 'bank' ? 'bb-btn-ghost' : ''}" data-action="pay-bill" data-bill-id="${bbEsc(bill.id)}" data-source="${source}" ${!opts.unavailable && !advanceLocked && have >= bill.outstanding ? '' : 'disabled'}>Pay with ${source} · ${money(bill.outstanding)}</button>`;
    return `<article class="bb-bill ${bill.upcoming ? 'bb-bill-soon' : ''}" data-bill-id="${bbEsc(bill.id)}">
      <span class="bb-bill-icon" aria-hidden="true">${billIcon(bill)}</span>
      <div class="bb-bill-main"><strong>${bbEsc(bill.title)}</strong><small>${bbEsc(timing)}</small><small>${bbEsc(balance)}</small></div>
      ${bill.status === 'unpaid'
        ? `<div class="bb-bill-actions">${payBtn('cash', p.cash)}${payBtn('bank', p.bank)}${advanceLocked ? `<small class="bb-short">${bbEsc(billAdvanceMessage(bill))}</small>` : p.cash < bill.outstanding && p.bank < bill.outstanding ? `<small class="bb-short">Short by ${money(bill.outstanding - Math.max(p.cash, p.bank))} in both cash and bank</small>` : ''}</div>`
        : `<span class="bb-paid" role="status">${bill.status === 'paid' ? 'Paid ✓' : 'Recorded'}</span>`}
    </article>`;
  };
  return `<div class="bb bb-bills">
  ${p.powerCut ? '<div class="bb-alert" role="alert"><strong>⚡ Bijli kati hui hai — power cut.</strong><p>Overdue electricity bill bharte hi ghar ki power wapas aa jayegi. Pay the electricity bill below to restore power.</p></div>' : ''}
  <section class="bb-hero" aria-label="Total due">
    <span class="bb-eyebrow">BILLS · EVERY BILL, IN ONE PLACE</span>
    <small>Total due now${totals.dueCount ? ` · ${totals.dueCount} bill${totals.dueCount > 1 ? 's' : ''}` : ''}</small>
    <h2>${money(totals.dueNow)}</h2>
    <p>${totals.dueNow > 0 ? 'Pay each bill with cash or bank — your choice, per bill.' : 'Nothing due right now. Paid receipts stay below.'}${totals.upcoming ? ` Upcoming: ${money(totals.upcoming)} (${totals.upcomingCount}).` : ''}</p>
    <div class="bb-hero-bal"><span>Cash <strong>${money(p.cash)}</strong></span><span>Bank <strong>${money(p.bank)}</strong></span></div>
  </section>
  <div class="bb-pills">
    <span>Next rent<strong>${nextRent ? `${money(nextRent.outstanding)} · day ${dayOf(nextRent.dueAt || 0)}` : '—'}</strong></span>
    <span>Next bijli<strong>${nextBijli ? `${money(nextBijli.outstanding)} · day ${dayOf(nextBijli.dueAt || 0)}` : '—'}</strong></span>
    <span>Recharge<strong>${rechargeActive ? `Active · day ${rechargeUntil}` : 'Inactive'}</strong></span>
  </div>
  <section class="bb-panel" aria-label="Mobile recharge">
    <div class="bb-head"><h3>Mobile recharge</h3><span>${rechargeActive ? `Active until day ${rechargeUntil}` : 'Needed for app downloads'}</span></div>
    <div class="bb-packs">${RECHARGE_PACKS.map((pack, i) =>
      `<button type="button" class="bb-pack" data-action="recharge-buy" data-pack="${i}" data-price="${pack.price}" ${!opts.unavailable && p.cash >= pack.price ? '' : 'disabled'}><strong>₹${pack.price}</strong><small>${pack.validityDays} days</small><span>Recharge</span></button>`).join('')}
    </div>
    <p class="bb-note">Paid from cash. ${rechargeActive ? 'Buying again extends your validity.' : 'Without recharge, Play Store downloads stay locked.'}</p>
  </section>
  <div class="bb-head bb-head-out"><h3>To pay</h3><span>${due.length}</span></div>
  ${due.map(row).join('') || '<div class="bb-panel"><p class="bb-note">You have no bills due. Paid rent, workplace fines and traffic fines stay in your history.</p></div>'}
  <section class="bb-panel bb-aid" aria-label="Community Aid shortcut">
    <div class="bb-head"><h3>Community Aid</h3><span>₹400/day</span></div>
    <p class="bb-note">Unemployed support ₹400/day if no legitimate job (underworld counts as unemployed); ends on legitimate job.</p>
    <div class="bb-pair"><button type="button" class="bb-btn" data-action="aid">Apply for Community Aid support</button><button type="button" class="bb-btn bb-btn-ghost" data-action="app" data-app="aid">Open Community Aid</button></div>
  </section>
  <div class="bb-head bb-head-out"><h3>Payment history</h3><span>${history.length}</span></div>
  ${history.map(row).join('') || '<p class="bb-note">Your paid bills will appear here.</p>'}
  ${earlier.length ? `<div class="bb-head bb-head-out"><h3>Earlier records</h3><span>${earlier.length}</span></div><p class="bb-note">These fines are already part of your saved record. Any outstanding balance stays in your existing debt.</p>${earlier.map(row).join('')}` : ''}
  <button type="button" data-action="app" data-app="bank" class="bb-btn bb-btn-full">Open Paisa banking</button>
</div>`;
}
