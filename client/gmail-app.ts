import type { WorkEmail } from '../shared/types';
import { typingBubbleVisible } from '../shared/typing-reveal';
import './gmail-app.css';

/**
 * Flagship Gmail Mobile (dark Material You) work-email app.
 * Pure render + pure helpers; reply/overtime side effects stay in
 * ui.ts via the existing data-form="work-email" submit handler and
 * data-action="overtime-respond" buttons.
 */
export type GmailFilter = 'all' | 'unread' | 'shifts' | 'contracts';
export const gmailUiState: {
  query: string; filter: GmailFilter; selectedId: string;
  starred: Set<string>; archived: Set<string>;
} = { query: '', filter: 'all', selectedId: '', starred: new Set(), archived: new Set() };

const esc = (v: unknown) => String(v ?? '').replace(/[&<>\"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' }[c]!));
const clock = (minutes: number) => `${String(Math.floor(((minutes % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(Math.floor(((minutes % 60) + 60) % 60)).padStart(2, '0')}`;
const stamp = (at: number) => `Day ${Math.floor(at / 1440) + 1} · ${clock(at)}`;

export type EmailCategory = 'shift' | 'contract' | 'hr';
export function emailCategory(email: WorkEmail): EmailCategory {
  if (['welcome', 'legal', 'promotion'].includes(email.kind)) return 'contract';
  if (['warning', 'fine', 'bonus'].includes(email.kind)) return 'hr';
  return 'shift';
}
const CATEGORY_LABEL: Record<EmailCategory, string> = { shift: 'Shift', contract: 'Contract', hr: 'HR' };

export function senderOf(email: WorkEmail): { name: string; monogram: string; color: string } {
  return emailCategory(email) === 'contract'
    ? { name: 'Narmada Tech · HR', monogram: 'HR', color: '#059669' }
    : { name: 'Manager · Narmada Tech', monogram: 'M', color: '#2563eb' };
}

export function filterEmails(emails: WorkEmail[], query: string, filter: GmailFilter, readIds: ReadonlySet<string>, archived: ReadonlySet<string> = gmailUiState.archived): WorkEmail[] {
  const q = query.trim().toLowerCase();
  return emails.filter(email => {
    if (archived.has(email.id)) return false;
    if (filter === 'unread' && readIds.has(email.id)) return false;
    if (filter === 'shifts' && emailCategory(email) !== 'shift') return false;
    if (filter === 'contracts' && emailCategory(email) === 'shift') return false;
    if (!q) return true;
    const hay = `${email.subject} ${email.body} ${senderOf(email).name} ${CATEGORY_LABEL[emailCategory(email)]}`.toLowerCase();
    return q.split(/\s+/).every(word => hay.includes(word));
  });
}

/** Structured key-policy facts pulled out of the email body. */
export interface EmailKeyFacts { pay?: string; shift?: string; homeDays?: string; uniform?: string }
export function emailKeyFacts(email: WorkEmail): EmailKeyFacts {
  const body = email.body || '';
  const facts: EmailKeyFacts = {};
  const pay = body.match(/₹\s?[\d,]+(?:\.\d+)?\s*(?:\/\s*day|per day|daily)/i) || body.match(/₹\s?[\d,]+/);
  if (pay) {
    const tasks = body.match(/up to\s+(\d+)\s+(?:paid\s+)?tasks/i);
    const min = body.match(/(\d+)\s+(?:tasks?\s+)?(?:minimum|expected|min\b)/i);
    facts.pay = `${pay[0].replace(/\s+/g, '')}${tasks ? ` · up to ${tasks[1]} tasks` : ''}${min ? ` (${min[1]} min)` : ''}`;
  }
  const shift = body.match(/\b([01]?\d|2[0-3]):([0-5]\d)\s*[–—-]\s*([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (shift) facts.shift = `${shift[1].padStart(2, '0')}:${shift[2]}–${shift[3].padStart(2, '0')}:${shift[4]}`;
  const home = body.match(/(\d+)\s*\/\s*(\d+)\s*(?:home|laptop|WFH)?\s*days?\s*(?:used)?/i)
    || body.match(/(?:home laptop|WFH)[^.\n]{0,40}?(\d+)\s*(?:days?|din)/i);
  if (home && home[2]) facts.homeDays = `${home[1]}/${home[2]} days used · ${Math.max(0, Number(home[2]) - Number(home[1]))} left`;
  else if (home) facts.homeDays = `${home[1]} home days / week`;
  if (/uniform|dress code|office shirt/i.test(body)) {
    const cost = body.match(/uniform[^.\n]{0,60}?₹\s?([\d,]+)/i) || body.match(/₹\s?(300)\b[^.\n]{0,40}?(?:tailor|uniform|shirt)/i);
    const fine = body.match(/fine[^.\n]{0,40}?₹\s?([\d,]+)/i) || body.match(/[-−]₹\s?([\d,]+)[^.\n]{0,30}?fine/i);
    facts.uniform = `Office shirt & ID${cost ? ` (₹${cost[1]})` : ''}${fine ? ` · −₹${fine[1]} fine if missing` : ''}`;
  }
  return facts;
}

export function gmailQuickReplies(email: WorkEmail): string[] {
  if (email.overtime?.status === 'offered') return ['Saturday overtime accept karta/karti hoon, reporting time par aaunga/aaungi.', 'Sorry sir/ma’am, is Saturday overtime nahi kar paunga/paungi.'];
  if (emailCategory(email) === 'contract') return ['Contract mil gaya, dhanyavaad. Main kal se reporting karunga/karungi.', 'Contract ke terms samajh aa gaye, koi sawaal hoga to poochhunga/poochhungi.'];
  if (email.kind === 'warning' || email.kind === 'fine') return ['Samajh gaya/gayi sir/ma’am, aage se dhyaan rakhunga/rakhungi.', 'Sorry for the mistake, aaj hi sudhaar kar dunga/dungi.'];
  return ['Reporting to office now!', 'Using a home laptop day today.', 'Shift tasks completed, updating progress.'];
}

function snippet(email: WorkEmail): string {
  const text = (email.body || '').replace(/\s+/g, ' ').trim();
  return text.length > 110 ? `${text.slice(0, 110)}…` : text;
}

export interface GmailRenderOptions {
  playerName: string; connected: boolean; readIds: ReadonlySet<string>;
  drafts: ReadonlyMap<string, string>; pending: ReadonlySet<string>;
}

const FILTERS: { id: GmailFilter; label: string }[] = [
  { id: 'all', label: 'All Mail' }, { id: 'unread', label: 'Unread' },
  { id: 'shifts', label: 'Shift Briefs' }, { id: 'contracts', label: 'Contracts & HR' },
];

function searchBar(opts: GmailRenderOptions, unread: number): string {
  const initial = esc((opts.playerName.trim()[0] || 'A').toUpperCase());
  return `<div class="gmail-searchbar">
    <button type="button" class="gmail-icon-btn" data-action="phone-home" aria-label="Back to phone home">←</button>
    <input type="search" data-input="gmail-search" value="${esc(gmailUiState.query)}" placeholder="Search in mail" aria-label="Search in mail" autocomplete="off">
    ${gmailUiState.query ? '<button type="button" class="gmail-icon-btn" data-action="gmail-clear-search" aria-label="Clear search">✕</button>' : ''}
    <span class="gmail-avatar" aria-hidden="true">${initial}</span>
  </div>
  <div class="gmail-chips" role="tablist" aria-label="Mail filters">${FILTERS.map(f =>
    `<button type="button" role="tab" aria-selected="${gmailUiState.filter === f.id}" class="gmail-chip${gmailUiState.filter === f.id ? ' active' : ''}" data-action="gmail-filter" data-filter="${f.id}">${f.label}${f.id === 'unread' && unread ? ` <b>${unread}</b>` : ''}</button>`).join('')}
  </div>`;
}

function inboxRow(email: WorkEmail, opts: GmailRenderOptions): string {
  const sender = senderOf(email), unread = !opts.readIds.has(email.id), starred = gmailUiState.starred.has(email.id);
  return `<article class="gmail-row${unread ? ' unread' : ''}" data-email-id="${esc(email.id)}">
    <span class="gmail-sender-avatar" style="--sender:${sender.color}" aria-hidden="true">${sender.monogram}</span>
    <button type="button" class="gmail-row-main" data-action="gmail-open" data-id="${esc(email.id)}" aria-label="Open email: ${esc(email.subject)}">
      <span class="gmail-row-top"><strong>${esc(sender.name)}</strong><time>${stamp(email.at)}</time></span>
      <span class="gmail-subject">${esc(email.subject)}</span>
      <span class="gmail-snippet">${esc(snippet(email))}</span>
    </button>
    <span class="gmail-row-side">
      <button type="button" class="gmail-star${starred ? ' starred' : ''}" data-action="gmail-star" data-id="${esc(email.id)}" aria-label="${starred ? 'Unstar' : 'Star'} email" aria-pressed="${starred}">${starred ? '★' : '☆'}</button>
      <span class="gmail-label label-${emailCategory(email)}">${CATEGORY_LABEL[emailCategory(email)]}</span>
      ${unread ? '<i class="gmail-unread-dot" aria-label="Unread"></i>' : ''}
    </span>
  </article>`;
}

function keyFactsGrid(email: WorkEmail): string {
  const f = emailKeyFacts(email);
  const cells: [string, string][] = [];
  if (f.pay) cells.push(['💰 Pay & Quota', f.pay]);
  if (f.shift) cells.push(['⏰ Shift Hours', f.shift]);
  if (f.homeDays) cells.push(['🏠 Home Laptop', f.homeDays]);
  if (f.uniform) cells.push(['👔 Uniform', f.uniform]);
  if (!cells.length) return '';
  return `<div class="gmail-keyfacts" aria-label="Key details">${cells.map(([k, v]) => `<div><small>${k}</small><strong>${esc(v)}</strong></div>`).join('')}</div>`;
}

function threadView(email: WorkEmail, opts: GmailRenderOptions): string {
  const sender = senderOf(email), starred = gmailUiState.starred.has(email.id);
  const unread = !opts.readIds.has(email.id);
  const paragraphs = (email.body || '').split(/\n{2,}|\n/).map(p => p.trim()).filter(Boolean)
    .map(p => `<p>${esc(p)}</p>`).join('');
  const replies = (email.replies || []).map(reply => reply.pending
    ? `<div class="gmail-reply gmail-reply-pending"><small>Manager</small>${typingBubbleVisible(reply.pendingSince || 0, Date.now()) ? '<div class="typing-bubble" role="status" aria-label="Manager is writing a reply"><i></i><i></i><i></i><span>Manager is writing…</span></div>' : ''}</div>`
    : `<div class="gmail-reply ${reply.from === 'player' ? 'from-player' : 'from-manager'}"><small>${reply.from === 'player' ? 'You' : 'Manager'} · ${clock(reply.at)}</small><p>${esc(reply.text)}</p></div>`).join('');
  const overtime = email.overtime
    ? email.overtime.status === 'offered'
      ? `<div class="gmail-overtime"><strong>🌙 Saturday overtime · 1.5x pay</strong><div class="button-pair"><button type="button" class="btn btn-primary" data-action="overtime-respond" data-email-id="${esc(email.id)}" data-accept="1">Accept overtime · 1.5x pay</button><button type="button" class="btn" data-action="overtime-respond" data-email-id="${esc(email.id)}" data-accept="0">Decline</button></div></div>`
      : `<p class="gmail-overtime-status" role="status">Saturday overtime: ${esc(email.overtime.status)}${email.overtime.status === 'accepted' ? ' — aaj har task par 1.5x pay milega.' : ''}</p>`
    : '';
  const pending = opts.pending.has(email.id);
  return `<article class="gmail-thread work-email" data-email-id="${esc(email.id)}">
    <div class="gmail-thread-bar">
      <button type="button" class="gmail-icon-btn" data-action="gmail-back" aria-label="Back to inbox">←</button>
      <span class="gmail-thread-actions">
        <button type="button" class="gmail-icon-btn gmail-star${starred ? ' starred' : ''}" data-action="gmail-star" data-id="${esc(email.id)}" aria-label="${starred ? 'Unstar' : 'Star'} email" aria-pressed="${starred}">${starred ? '★' : '☆'}</button>
        <button type="button" class="gmail-icon-btn" data-action="gmail-archive" data-id="${esc(email.id)}" aria-label="Archive email">🗑️</button>
        <button type="button" class="gmail-icon-btn gmail-unread-btn" data-action="gmail-toggle-unread" data-id="${esc(email.id)}" aria-label="Mark as ${unread ? 'read' : 'unread'}">${unread ? 'Read' : 'Unread'}</button>
      </span>
    </div>
    <h2 class="gmail-thread-subject">${esc(email.subject)}</h2>
    <div class="gmail-thread-labels"><span class="gmail-label">Inbox</span><span class="gmail-label label-${emailCategory(email)}">Work / ${CATEGORY_LABEL[emailCategory(email)]}</span></div>
    <div class="gmail-sender-row">
      <span class="gmail-sender-avatar" style="--sender:${sender.color}" aria-hidden="true">${sender.monogram}</span>
      <span class="gmail-sender-meta"><strong>${esc(sender.name)}</strong><small>to me ⌄ · ${esc(opts.playerName)} &lt;${esc(opts.playerName.toLowerCase().replace(/\s+/g, '.'))}@indore.in&gt;</small></span>
      <time>${stamp(email.at)}</time>
    </div>
    ${keyFactsGrid(email)}
    <div class="gmail-body email-body">${paragraphs}</div>
    ${overtime}
    ${replies}
    <div class="gmail-quick-replies" aria-label="Quick replies">${gmailQuickReplies(email).map(text =>
      `<button type="button" class="gmail-quick-chip" data-action="gmail-quick" data-id="${esc(email.id)}" data-text="${esc(text)}">${esc(text)}</button>`).join('')}</div>
    <form class="gmail-composer" data-form="work-email" data-recipient="${esc(email.id)}">
      <input type="hidden" name="emailId" value="${esc(email.id)}">
      <label>Reply to manager<textarea name="text" maxlength="1200" rows="3" required ${pending ? 'readonly' : ''} placeholder="Reply…" aria-label="Reply to ${esc(email.subject)}">${esc(opts.drafts.get('work-email:' + email.id) || '')}</textarea></label>
      <button type="submit" class="gmail-send" ${!opts.connected || pending ? 'disabled' : ''}>${pending ? 'Sending reply…' : 'Send Reply ➤'}</button>
    </form>
  </article>`;
}

export function gmailHtml(emails: WorkEmail[], opts: GmailRenderOptions): string {
  const unread = emails.filter(e => !opts.readIds.has(e.id) && !gmailUiState.archived.has(e.id)).length;
  const selected = emails.find(e => e.id === gmailUiState.selectedId && !gmailUiState.archived.has(e.id));
  if (selected) return `<div class="gmail-app">${threadView(selected, opts)}</div>`;
  const visible = filterEmails(emails, gmailUiState.query, gmailUiState.filter, opts.readIds);
  const list = visible.length
    ? visible.map(email => inboxRow(email, opts)).join('')
    : `<div class="gmail-empty"><span aria-hidden="true">📭</span><strong>${emails.length ? 'Koi email nahi mila' : 'Inbox khaali hai'}</strong><p>${emails.length ? 'Search ya filter badal kar dekho.' : 'Apply for a job in WorkPlace to receive your contract, shift requirements and manager emails.'}</p></div>`;
  return `<div class="gmail-app">${searchBar(opts, unread)}
    ${!opts.connected ? '<p class="gmail-offline" role="status" data-email-connection>Reconnect to send a reply. Your draft is saved.</p>' : ''}
    <div class="gmail-inbox">${list}</div></div>`;
}
