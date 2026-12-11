import type { WorkEmail } from '../shared/types';
import { typingBubbleVisible } from '../shared/typing-reveal';
import './work-email.css';

/**
 * Work Email — Gmail / Material You inspired inbox.
 * Search + filter chips, compliance strip, key-fact extraction,
 * quick-reply chips and draft preservation across ~900ms re-renders.
 */

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const clock = (minutes: number) => `${String(Math.floor((((minutes % 1440) + 1440) % 1440) / 60)).padStart(2, '0')}:${String(Math.floor(((minutes % 60) + 60) % 60)).padStart(2, '0')}`;

export type MailFilter = 'all' | 'unread' | 'action' | 'compliance' | 'rewards';

export const mailUiState: { query: string; filter: MailFilter } = { query: '', filter: 'all' };

export const COMPLIANCE_KINDS: WorkEmail['kind'][] = ['warning', 'fine', 'legal'];
export const REWARD_KINDS: WorkEmail['kind'][] = ['bonus', 'promotion', 'overtime'];

export function isComplianceMail(email: WorkEmail): boolean {
  return COMPLIANCE_KINDS.includes(email.kind);
}

export function needsAction(email: WorkEmail): boolean {
  return !!email.needsReply || email.overtime?.status === 'offered';
}

export function filterMail(emails: WorkEmail[], query: string, filter: MailFilter, readIds: Set<string>): WorkEmail[] {
  const q = query.trim().toLowerCase();
  return emails.filter(email => {
    if (filter === 'unread' && readIds.has(email.id)) return false;
    if (filter === 'action' && !needsAction(email)) return false;
    if (filter === 'compliance' && !isComplianceMail(email)) return false;
    if (filter === 'rewards' && !REWARD_KINDS.includes(email.kind)) return false;
    if (!q) return true;
    const hay = `${email.subject} ${email.body} ${email.kind} ${email.source === 'ai' ? 'ai manager' : 'manager'}`.toLowerCase();
    return q.split(/\s+/).every(word => hay.includes(word));
  });
}

/** Pull the facts a busy employee actually scans for: money, time, %, day. */
export function keyFacts(email: WorkEmail): string[] {
  const text = `${email.subject} ${email.body}`;
  const facts: string[] = [];
  const add = (fact: string) => { if (fact && !facts.includes(fact) && facts.length < 4) facts.push(fact); };
  if (email.overtime) add(`⏰ Overtime ${email.overtime.payMultiplier}x · ₹${email.overtime.dailyPay.toLocaleString('en-IN')}/day · ${email.overtime.status}`);
  for (const m of text.matchAll(/₹\s?[\d,]+(?:\.\d+)?(?:\s?\/\s?day)?/g)) add(`💰 ${m[0].replace(/\s+/g, '')}`);
  for (const m of text.matchAll(/\b\d{1,2}:\d{2}\s?(?:AM|PM)?\b/gi)) add(`🕒 ${m[0].toUpperCase()}`);
  for (const m of text.matchAll(/\b\d+(?:\.\d+)?\s?%/g)) add(`📊 ${m[0].replace(/\s/g, '')}`);
  for (const m of text.matchAll(/\bDay\s?\d+\b/gi)) add(`📅 ${m[0]}`);
  if (email.needsReply) add('✉️ Reply chahiye');
  return facts.slice(0, 4);
}

export function quickReplies(email: WorkEmail): string[] {
  if (email.overtime?.status === 'offered') return ['Theek hai, confirm hai.', 'Sorry, aaj nahi ho payega.'];
  if (isComplianceMail(email)) return ['Noted hai, aage se dhyaan rahega.', 'Kripya thoda detail bhej dijiye.'];
  if (REWARD_KINDS.includes(email.kind)) return ['Dhanyavaad! Bahut khushi hui.', 'Team ko bhi badhai dijiye.'];
  return ['Noted, dhanyavaad.', 'Theek hai, ho jayega.', 'Kal shift par milte hain.'];
}

const KIND_BADGE: Record<WorkEmail['kind'], string> = {
  welcome: '👋 Welcome', assignment: '📋 Assignment', warning: '⚠️ Warning', fine: '🧾 Fine',
  schedule: '🗓️ Schedule', rent: '🏠 Rent', reply: '↩️ Reply', legal: '⚖️ Legal',
  bonus: '🎁 Bonus', promotion: '📈 Promotion', remote: '🏠 Remote', overtime: '⏰ Overtime',
};

const FILTERS: { id: MailFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'action', label: '⭐ Action needed' },
  { id: 'compliance', label: '⚖️ Compliance' },
  { id: 'rewards', label: '🎁 Rewards' },
];

export interface MailRenderOpts {
  connected: boolean;
  drafts: Map<string, string>;
  pending: Set<string>;
  readIds: Set<string>;
  now?: number;
}

export function mailHtml(emails: WorkEmail[], opts: MailRenderOpts): string {
  const { query, filter } = mailUiState;
  const shown = filterMail(emails, query, filter, opts.readIds);
  const unread = emails.filter(e => !opts.readIds.has(e.id)).length;
  const compliance = emails.filter(e => isComplianceMail(e) && !opts.readIds.has(e.id)).length;
  const chips = FILTERS.map(f => {
    const count = f.id === 'all' ? emails.length
      : f.id === 'unread' ? unread
      : f.id === 'action' ? emails.filter(needsAction).length
      : f.id === 'compliance' ? emails.filter(isComplianceMail).length
      : emails.filter(e => REWARD_KINDS.includes(e.kind)).length;
    return `<button type="button" class="gm-chip${filter === f.id ? ' gm-chip-active' : ''}" data-action="mail-filter" data-filter="${f.id}" aria-pressed="${filter === f.id}">${f.label}${count ? ` <b>${count}</b>` : ''}</button>`;
  }).join('');
  const rows = shown.map((email, index) => {
    const isUnread = !opts.readIds.has(email.id);
    const draft = opts.drafts.get('work-email:' + email.id) || '';
    const facts = keyFacts(email);
    const replies = (email.replies || []).map(reply => reply.pending
      ? `<div class="email-reply email-reply-pending"><small>Manager</small>${typingBubbleVisible(reply.pendingSince || 0, opts.now ?? Date.now()) ? '<div class="typing-bubble" role="status" aria-label="Manager is writing a reply"><i></i><i></i><i></i><span>Manager is writing…</span></div>' : ''}</div>`
      : `<div class="email-reply"><small>${reply.from === 'player' ? 'You' : 'Manager'} · ${clock(reply.at)}</small><p>${esc(reply.text)}</p></div>`).join('');
    const overtime = email.overtime
      ? email.overtime.status === 'offered'
        ? `<div class="button-pair"><button type="button" class="btn btn-primary" data-action="overtime-respond" data-email-id="${esc(email.id)}" data-accept="1">Accept overtime · 1.5x pay</button><button type="button" class="btn" data-action="overtime-respond" data-email-id="${esc(email.id)}" data-accept="0">Decline</button></div>`
        : `<p class="muted small-text" role="status">Saturday overtime: ${esc(email.overtime.status)}${email.overtime.status === 'accepted' ? ' — aaj har task par 1.5x pay milega.' : ''}</p>`
      : '';
    const quick = quickReplies(email).map(text =>
      `<button type="button" class="gm-quick-chip" data-action="mail-quick-reply" data-email-id="${esc(email.id)}" data-text="${esc(text)}">${esc(text)}</button>`).join('');
    return `<details class="work-email gm-row${isUnread ? ' gm-unread' : ''}${isComplianceMail(email) ? ' gm-compliance' : ''}" data-email-id="${esc(email.id)}" ${index === 0 && !query && filter === 'all' ? 'open' : ''}>
      <summary>
        <span class="gm-avatar" aria-hidden="true">${email.source === 'ai' ? '🤖' : '🧑‍💼'}</span>
        <span class="gm-row-main">
          <span class="gm-row-top"><strong>${esc(email.subject)}</strong><time>Day ${Math.floor(email.at / 1440) + 1} · ${clock(email.at)}</time></span>
          <small class="gm-snippet">${esc(email.body.slice(0, 110))}${email.body.length > 110 ? '…' : ''}</small>
          <span class="gm-badges"><span class="gm-kind">${KIND_BADGE[email.kind]}</span>${needsAction(email) ? '<span class="gm-action-badge">⭐ Action needed</span>' : ''}${draft ? '<span class="gm-draft-badge">✏️ Draft saved</span>' : ''}</span>
        </span>
        ${isUnread ? '<span class="gm-unread-dot" aria-label="Unread"></span>' : ''}
      </summary>
      <div class="gm-body">
        ${facts.length ? `<div class="gm-keyfacts" aria-label="Key facts">${facts.map(f => `<span>${esc(f)}</span>`).join('')}</div>` : ''}
        <p class="email-body">${esc(email.body)}</p>
        <small class="gm-source">${email.source === 'ai' ? 'AI manager' : 'Authored manager'} · Day ${Math.floor(email.at / 1440) + 1} ${clock(email.at)}</small>
        ${overtime}${replies}
        <div class="gm-quick" aria-label="Quick replies">${quick}</div>
        <form data-form="work-email" data-recipient="${esc(email.id)}"><input type="hidden" name="emailId" value="${esc(email.id)}">
          <label>Reply to manager<textarea name="text" maxlength="1200" rows="3" required ${opts.pending.has(email.id) ? 'readonly' : ''} aria-label="Reply to ${esc(email.subject)}" placeholder="Reply likho… draft apne aap save hota hai">${esc(draft)}</textarea></label>
          ${draft ? '<small class="gm-draft-note" role="status">✏️ Draft saved — bhejne par hi jayega</small>' : ''}
          <button type="submit" class="btn btn-primary btn-full" ${!opts.connected || opts.pending.has(email.id) ? 'disabled' : ''}>${opts.pending.has(email.id) ? 'Sending reply…' : 'Send reply'}</button>
        </form>
      </div>
    </details>`;
  }).join('');
  return `<section class="gm-inbox" data-gm-inbox>
    <div class="gm-head"><span class="gm-eyebrow">WORK EMAIL</span><h2>📧 Inbox${unread ? ` <span class="gm-unread-count">${unread} unread</span>` : ''}</h2></div>
    <label class="gm-search"><span aria-hidden="true">🔍</span><input type="search" data-input="mail-search" value="${esc(query)}" placeholder="Search mail — subject, fine, overtime…" aria-label="Search work email" maxlength="60">${query ? '<button type="button" class="gm-search-clear" data-action="mail-clear-search" aria-label="Clear search">✕</button>' : ''}</label>
    <div class="gm-chips" role="group" aria-label="Mail filters">${chips}</div>
    ${compliance ? `<div class="gm-compliance-strip" role="alert">⚖️ ${compliance} compliance notice${compliance > 1 ? 's' : ''} unread — warning/fine/legal mail pehle padho.</div>` : ''}
    ${!opts.connected ? '<p class="muted" role="status" data-email-connection>Reconnect to send a reply. Your draft is saved.</p>' : ''}
    ${emails.length
      ? shown.length ? `<div class="gm-list">${rows}</div>` : '<p class="gm-empty">Is search/filter me koi mail nahi mili.</p>'
      : '<div class="tip-card"><p>Apply for a job in WorkPlace to receive your contract, shift requirements and manager emails.</p></div>'}
  </section>`;
}
