import { beforeEach, describe, expect, it } from 'vitest';
import type { WorkEmail } from '../shared/types';
import { filterMail, isComplianceMail, keyFacts, mailHtml, mailUiState, needsAction, quickReplies } from '../client/work-email-ui';

const mail = (over: Partial<WorkEmail>): WorkEmail => ({
  id: 'm1', playerId: 'p1', subject: 'Shift update', body: 'Kal 09:00 baje report karna.',
  at: 600, kind: 'schedule', source: 'authored', replies: [], ...over,
});

const EMAILS: WorkEmail[] = [
  mail({ id: 'm1', subject: 'Welcome aboard', body: 'Salary ₹585/day, shift 09:00–17:00.', kind: 'welcome' }),
  mail({ id: 'm2', subject: 'Attendance warning', body: 'Late aane par ₹200 fine lagega. 2% katoti hogi.', kind: 'warning', needsReply: true }),
  mail({ id: 'm3', subject: 'Saturday overtime', body: 'Overtime offer hai.', kind: 'overtime', overtime: { day: 5, week: 0, status: 'offered', payMultiplier: 1.5, dailyPay: 877 } }),
  mail({ id: 'm4', subject: 'Perfect week bonus', body: '₹300 bonus mila!', kind: 'bonus' }),
];

beforeEach(() => { mailUiState.query = ''; mailUiState.filter = 'all'; });

describe('work email search & filters', () => {
  it('search matches subject, body and kind', () => {
    expect(filterMail(EMAILS, 'overtime', 'all', new Set()).map(e => e.id)).toEqual(['m3']);
    expect(filterMail(EMAILS, 'fine', 'all', new Set()).map(e => e.id)).toEqual(['m2']);
    expect(filterMail(EMAILS, 'zzz', 'all', new Set())).toEqual([]);
  });
  it('filter chips: unread, action, compliance, rewards', () => {
    const read = new Set(['m1', 'm4']);
    expect(filterMail(EMAILS, '', 'unread', read).map(e => e.id)).toEqual(['m2', 'm3']);
    expect(filterMail(EMAILS, '', 'action', read).map(e => e.id)).toEqual(['m2', 'm3']);
    expect(filterMail(EMAILS, '', 'compliance', read).map(e => e.id)).toEqual(['m2']);
    expect(filterMail(EMAILS, '', 'rewards', read).map(e => e.id)).toEqual(['m3', 'm4']);
    expect(isComplianceMail(EMAILS[1])).toBe(true);
    expect(needsAction(EMAILS[2])).toBe(true);
    expect(needsAction(EMAILS[0])).toBe(false);
  });
});

describe('key facts & quick replies', () => {
  it('extracts money, time, percent and overtime facts', () => {
    expect(keyFacts(EMAILS[0]).join(' ')).toContain('₹585/day');
    expect(keyFacts(EMAILS[0]).join(' ')).toContain('09:00');
    expect(keyFacts(EMAILS[1]).join(' ')).toContain('₹200');
    expect(keyFacts(EMAILS[1]).join(' ')).toContain('2%');
    expect(keyFacts(EMAILS[1]).join(' ')).toContain('Reply chahiye');
    expect(keyFacts(EMAILS[2])[0]).toContain('Overtime 1.5x');
  });
  it('quick replies are contextual and gender-neutral', () => {
    expect(quickReplies(EMAILS[2])[0]).toContain('confirm');
    expect(quickReplies(EMAILS[1])[0]).toContain('dhyaan');
    expect(quickReplies(EMAILS[3])[0]).toContain('Dhanyavaad');
    for (const e of EMAILS) for (const r of quickReplies(e))
      expect(r).not.toMatch(/karunga|karungi|jaunga|jaungi|raha hoon|rahi hoon/);
  });
});

describe('gmail inbox rendering', () => {
  const opts = () => ({
    connected: true,
    drafts: new Map([['work-email:m2', 'Sorry sir, kal se time par aaunga.']]),
    pending: new Set<string>(),
    readIds: new Set(['m1']),
  });
  it('renders search, chips, compliance strip, unread and key facts', () => {
    const html = mailHtml(EMAILS, opts());
    expect(html).toContain('data-input="mail-search"');
    expect(html).toContain('data-action="mail-filter"');
    expect(html).toContain('3 unread');
    expect(html).toContain('compliance notice');
    expect(html).toContain('gm-keyfacts');
    expect(html).toContain('Action needed');
    expect(html).toContain('data-action="overtime-respond"');
    expect(html).toContain('Accept overtime · 1.5x pay');
  });
  it('draft is preserved in textarea with saved badge; quick chips carry text', () => {
    const html = mailHtml(EMAILS, opts());
    expect(html).toContain('Sorry sir, kal se time par aaunga.');
    expect(html).toContain('Draft saved');
    expect(html).toContain('data-action="mail-quick-reply"');
    expect(html).toContain('data-form="work-email"');
  });
  it('filter state narrows the list and keeps query value', () => {
    mailUiState.filter = 'compliance';
    mailUiState.query = 'warning';
    const html = mailHtml(EMAILS, opts());
    expect(html).toContain('value="warning"');
    expect(html).toContain('Attendance warning');
    expect(html).not.toContain('Welcome aboard');
  });
  it('empty inbox keeps the apply hint', () => {
    expect(mailHtml([], opts())).toContain('Apply for a job in WorkPlace');
  });
});
