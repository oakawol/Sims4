import type { Actor, Role } from './types';

/** Indore District Court (Adalat): bail, defence lawyers, convictions. */
export type CourtChoice = 'bail' | 'lawyer1' | 'lawyer2' | 'lawyer3' | 'guilty';
export interface CourtCase {
  id: string; charges: string[]; wantedStars: number;
  fine: number; sentenceMinutes: number; arrestedAt: number;
  surrendered?: boolean; source?: string;
}
export const LAWYERS = {
  lawyer1: { tier: 1, name: 'Junior Legal Aid Pleader', fee: 350 },
  lawyer2: { tier: 2, name: 'District Court Criminal Lawyer', fee: 1500 },
  lawyer3: { tier: 3, name: 'Senior High-Court Advocate', fee: 4500 },
} as const;
export const EXPUNGEMENT_FEE = 8000;
export const EXPUNGEMENT_CLEAN_DAYS = 7;
export const PUBLIC_TRUST_ROLES: Role[] = ['police', 'teacher', 'paramedic', 'firefighter'];

const CHARGE_LABELS: [RegExp, string][] = [
  [/heist/i, 'Armed Heist'], [/rangdari|extortion/i, 'Extortion / Rangdari'],
  [/drug|contraband|gang/i, 'Contraband / Gang Syndicate'],
  [/murder|shoot|gun/i, 'Armed Assault'], [/assault|fight|confront/i, 'Street Assault'],
  [/vehicle theft|steal.*vehicle/i, 'Vehicle Theft'], [/theft|steal|rob|atm/i, 'Theft / Robbery'],
  [/drink|dui/i, 'Drink-Driving'],
];
export function chargeLabel(kind: string): string {
  return CHARGE_LABELS.find(([re]) => re.test(kind))?.[1] || kind.replaceAll('_', ' ');
}
export function chargesFor(actor: Actor): string[] {
  const labels = [...new Set((actor.crimeMemory || [])
    .filter(m => m.identified && m.resolvedAt === undefined)
    .map(m => chargeLabel(m.kind)))];
  return labels.length ? labels.slice(0, 4) : ['Public Order Offence'];
}
export function bailAmount(courtCase: CourtCase): number {
  return Math.max(250, Math.round(courtCase.fine * 0.8));
}
export function openCourtCase(actor: Actor, minutes: number, fine: number,
  sentenceMinutes: number, opts: { surrendered?: boolean; source?: string; charges?: string[] } = {}): CourtCase {
  const courtCase: CourtCase = {
    id: `court-${actor.id}-${Math.floor(minutes)}`,
    charges: opts.charges?.length ? opts.charges : chargesFor(actor),
    wantedStars: Math.max(1, Math.min(5, Math.floor(actor.wanted) || 1)),
    fine: Math.max(0, Math.round(fine)), sentenceMinutes: Math.max(0, Math.round(sentenceMinutes)),
    arrestedAt: minutes, surrendered: opts.surrendered, source: opts.source,
  };
  actor.activeCourtCase = courtCase;
  actor.onBail = false;
  return courtCase;
}
/** Pay from cash then bank; returns unpaid remainder (caller may debt it). */
function pay(actor: Actor, amount: number, charge?: (amount: number, reason: string) => void, reason = 'Court payment'): number {
  let left = Math.max(0, Math.round(amount));
  const fromCash = Math.min(left, Math.max(0, actor.cash)); actor.cash -= fromCash; left -= fromCash;
  const fromBank = Math.min(left, Math.max(0, actor.bank)); actor.bank -= fromBank; left -= fromBank;
  if (charge && amount - left > 0) charge(amount - left, reason);
  return left;
}
const affords = (actor: Actor, amount: number) => Math.max(0, actor.cash) + Math.max(0, actor.bank) >= amount;

export interface CourtOutcome {
  ok: boolean; text: string; acquitted?: boolean; convicted?: boolean;
  released?: boolean; finePaid?: number; sentenceMinutes?: number;
}
export function resolveCourtChoice(actor: Actor, choice: CourtChoice, minutes: number,
  rng: () => number = Math.random,
  charge?: (amount: number, reason: string) => void): CourtOutcome {
  const c = actor.activeCourtCase;
  if (!c) return { ok: false, text: 'Adalat me koi active case nahi hai.' };
  const stars = c.wantedStars;
  let fine = c.fine, sentence = c.sentenceMinutes, acquitted = false, lawyerNote = '';

  if (choice === 'bail') {
    if (stars > 2) return { ok: false, text: `${stars}★ case non-bailable hai — lawyer lo ya guilty plead karo.` };
    const amount = bailAmount(c);
    if (!affords(actor, amount)) return { ok: false, text: `Bail ke liye ₹${amount.toLocaleString('en-IN')} chahiye (cash/bank kam hai).` };
    pay(actor, amount, charge, 'Adalat bail');
    actor.activeCourtCase = null; actor.onBail = true; actor.wanted = 0; delete actor.wantedState;
    actor.jailUntil = 0; actor.crimeFreeSince = minutes;
    for (const m of actor.crimeMemory || []) m.resolvedAt ??= minutes;
    return { ok: true, released: true, finePaid: amount, sentenceMinutes: 0,
      text: `Bail mil gayi — ₹${amount.toLocaleString('en-IN')} jama, tum Adalat se bahar ho. Dobara crime kiya to bail cancel ho sakti hai.` };
  }
  if (choice !== 'guilty') {
    const lawyer = LAWYERS[choice];
    if (!affords(actor, lawyer.fee)) return { ok: false, text: `${lawyer.name} ki fee ₹${lawyer.fee.toLocaleString('en-IN')} hai — cash/bank kam hai.` };
    pay(actor, lawyer.fee, charge, `${lawyer.name} fee`);
    const roll = rng();
    if (choice === 'lawyer1') {
      acquitted = roll < (stars <= 2 ? 0.15 : 0.05);
      fine = Math.round(c.fine * 0.7); sentence = Math.round(c.sentenceMinutes * 0.75);
    } else if (choice === 'lawyer2') {
      acquitted = stars <= 3 && roll < 0.7;
      fine = Math.round(c.fine * (stars <= 3 ? 0.7 : 0.8));
      sentence = Math.round(c.sentenceMinutes * (stars <= 3 ? 0.6 : 0.5));
    } else {
      acquitted = roll < 0.8;
      fine = Math.round(c.fine * 0.5); sentence = Math.round(c.sentenceMinutes * 0.5);
    }
    if (acquitted) {
      actor.activeCourtCase = null; actor.wanted = 0; delete actor.wantedState; actor.jailUntil = 0;
      actor.crimeFreeSince = minutes;
      for (const m of actor.crimeMemory || []) m.resolvedAt ??= minutes;
      return { ok: true, acquitted: true, released: true, finePaid: 0, sentenceMinutes: 0,
        text: `🎉 ${lawyer.name} ne case jeet liya — charges dropped, koi conviction nahi. Tum azaad ho.` };
    }
    lawyerNote = `${lawyer.name} acquittal nahi dila paya, lekin saza kam kar di. `;
  }
  // Conviction: guilty plea or lost defence.
  const unpaid = pay(actor, fine, charge, 'Court fine');
  if (unpaid > 0) actor.debt = (actor.debt || 0) + unpaid;
  actor.criminalConvictions = (actor.criminalConvictions || 0) + 1;
  actor.felonyDisqualified = true;
  actor.lastConvictionAt = minutes;
  actor.crimeFreeSince = minutes + sentence;
  actor.activeCourtCase = null; actor.onBail = false; actor.wanted = 0; delete actor.wantedState;
  actor.jailUntil = Math.max(minutes, c.arrestedAt + sentence);
  for (const m of actor.crimeMemory || []) m.resolvedAt ??= minutes;
  return { ok: true, convicted: true, released: actor.jailUntil <= minutes,
    finePaid: fine - unpaid, sentenceMinutes: sentence,
    text: `${lawyerNote}Convicted — fine ₹${fine.toLocaleString('en-IN')}${unpaid ? ` (₹${unpaid.toLocaleString('en-IN')} debt)` : ''}, custody ${Math.round(sentence / 60 * 10) / 10} game-hours. Record par conviction lag gaya.` };
}

export function courtJobBlock(actor: Actor, roleOrTitle: string): string | undefined {
  if (!actor.felonyDisqualified) return undefined;
  const key = roleOrTitle.toLowerCase();
  const blocked = (PUBLIC_TRUST_ROLES as string[]).includes(key)
    || /police|teacher|paramedic|firefighter|mayor|clerk|civic/.test(key);
  return blocked
    ? 'Criminal conviction ki wajah se sarkari/public-trust naukri band hai. 7 din crime-free rehkar Police app se ₹8,000 me record expunge karao.'
    : undefined;
}
export function candidacyBlock(actor: Actor): string | undefined {
  return actor.felonyDisqualified
    ? 'Criminal conviction ki wajah se Mayor election me candidacy file nahi kar sakte. Pehle record expunge karao.'
    : undefined;
}
export function expungementReadyAt(actor: Actor): number {
  const since = actor.crimeFreeSince ?? actor.lastConvictionAt ?? 0;
  return since + EXPUNGEMENT_CLEAN_DAYS * 1440;
}
export function expungeRecord(actor: Actor, minutes: number,
  charge?: (amount: number, reason: string) => void): CourtOutcome {
  if (!actor.felonyDisqualified && !(actor.criminalConvictions || 0))
    return { ok: false, text: 'Tumhara record pehle se saaf hai.' };
  if (actor.activeCourtCase || actor.wanted > 0 || actor.jailUntil > minutes)
    return { ok: false, text: 'Active case/wanted/custody khatm hone ke baad hi expungement hoga.' };
  const readyAt = expungementReadyAt(actor);
  if (minutes < readyAt) {
    const days = Math.ceil((readyAt - minutes) / 1440);
    return { ok: false, text: `Record saaf karne ke liye aur ${days} din crime-free rehna hoga.` };
  }
  if (!affords(actor, EXPUNGEMENT_FEE))
    return { ok: false, text: `High-Court expungement ke liye ₹${EXPUNGEMENT_FEE.toLocaleString('en-IN')} chahiye.` };
  pay(actor, EXPUNGEMENT_FEE, charge, 'High-Court record expungement');
  actor.criminalConvictions = 0; actor.felonyDisqualified = false; actor.onBail = false;
  delete actor.lastConvictionAt;
  return { ok: true, text: '✅ High Court ne record expunge kar diya — conviction saaf, sarkari naukri aur election candidacy phir khul gaye.' };
}
