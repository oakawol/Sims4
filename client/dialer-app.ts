import type { Actor, WorldState } from '../shared/types';
import { building } from '../shared/world';
import { phoneNumberFor } from '../shared/dating';
import { residentScheduleSummary } from './nightlife-ui';
import { shiftAt } from '../shared/work';
import { medicalJourneyStatus } from './emergency-ui';
import './dialer-app.css';

/**
 * Google Phone / Google Dialer style Contacts hub.
 * Pure render + pure helpers; all side effects stay in ui.ts delegated
 * data-action handlers (emergency-call, open-chat, call-contact,
 * locate-resident, waypoint nightclub, social-influence ...).
 */
export type DialerTab = 'contacts' | 'recents' | 'keypad';
export const dialerUiState: { tab: DialerTab; query: string; number: string; expandedId: string } = {
  tab: 'contacts', query: '', number: '', expandedId: '',
};

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const clock = (minutes: number) => `${String(Math.floor(((minutes % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(Math.floor(((minutes % 60) + 60) % 60)).padStart(2, '0')}`;
const stamp = (at: number) => `Day ${Math.floor(at / 1440) + 1} · ${clock(at)}`;

export function contactRole(p: Actor, a: Actor): string {
  if (p.marriedTo === a.id) return 'Spouse';
  const rel = a.relationships[p.id]?.status || p.relationships[a.id]?.status;
  if (rel && /partner|dating|married/i.test(rel)) return 'Partner';
  if (p.rental?.landlordId === a.id) return 'Landlord';
  if (p.contactSources?.[a.id] === 'DilSe') return '♥ DilSe';
  if (p.workplaceMessages?.workplace === p.workplace && p.workplaceMessages?.coworkerIds.includes(a.id)) return 'Colleague';
  if (rel && !/stranger|acquaintance/i.test(rel)) return rel;
  return a.job || 'Neighbour';
}

export type Availability = 'free' | 'busy' | 'sleeping';
export function contactAvailability(a: Actor, minutes: number): Availability {
  if (/sleep|so raha|so rahi/i.test(a.activity || '')) return 'sleeping';
  if (a.online !== undefined) return a.online ? 'free' : 'sleeping';
  if (shiftAt(a, minutes)) return 'busy';
  return 'free';
}
const availabilityLabel = (a: Actor, minutes: number) => {
  const av = contactAvailability(a, minutes);
  return av === 'sleeping' ? 'Sleeping' : av === 'busy' ? 'At work · busy' : 'Free now';
};

export function contactSearchText(p: Actor, a: Actor): string {
  return [a.name, contactRole(p, a), a.job, building(a.home)?.name, building(a.zone)?.name, a.activity, a.zone, phoneNumberFor(a)]
    .filter(Boolean).join(' ').toLowerCase();
}
export function filterContacts(p: Actor, actors: Actor[], query: string): Actor[] {
  const q = query.trim().toLowerCase();
  const sorted = [...actors].sort((x, y) => x.name.localeCompare(y.name));
  if (!q) return sorted;
  return sorted.filter(a => q.split(/\s+/).every(word => contactSearchText(p, a).includes(word)));
}
export function groupContacts(actors: Actor[]): { letter: string; contacts: Actor[] }[] {
  const groups = new Map<string, Actor[]>();
  for (const a of [...actors].sort((x, y) => x.name.localeCompare(y.name))) {
    const letter = (a.name.trim()[0] || '#').toUpperCase();
    groups.set(letter, [...(groups.get(letter) || []), a]);
  }
  return [...groups.entries()].map(([letter, contacts]) => ({ letter, contacts }));
}
export function favouriteContacts(p: Actor, known: Actor[], limit = 8): Actor[] {
  const trust = (a: Actor) => a.relationships[p.id]?.trust ?? p.relationships[a.id]?.trust ?? 0;
  const score = (a: Actor) => (p.marriedTo === a.id ? 1000 : 0)
    + (/partner|dating/i.test(a.relationships[p.id]?.status || p.relationships[a.id]?.status || '') ? 800 : 0)
    + (p.rental?.landlordId === a.id ? 600 : 0) + trust(a);
  return [...known].sort((x, y) => score(y) - score(x) || x.name.localeCompare(y.name)).slice(0, limit);
}

/* ---- T9 keypad ---- */
const T9: Record<string, string> = { a: '2', b: '2', c: '2', d: '3', e: '3', f: '3', g: '4', h: '4', i: '4', j: '5', k: '5', l: '5', m: '6', n: '6', o: '6', p: '7', q: '7', r: '7', s: '7', t: '8', u: '8', v: '8', w: '9', x: '9', y: '9', z: '9' };
export const t9Digits = (name: string) => name.toLowerCase().split('').map(c => T9[c] || (/\d/.test(c) ? c : '')).join('');
export function t9Matches(number: string, known: Actor[]): Actor[] {
  const digits = number.replace(/\D/g, '');
  if (!digits) return [];
  return known.filter(a => t9Digits(a.name).includes(digits) || phoneNumberFor(a).replace(/\D/g, '').includes(digits))
    .sort((x, y) => x.name.localeCompare(y.name)).slice(0, 6);
}
export type EmergencyKind = 'police' | 'ambulance' | 'fire';
export function emergencyForNumber(number: string): EmergencyKind | undefined {
  const digits = number.replace(/\D/g, '');
  return digits === '100' ? 'police' : digits === '108' ? 'ambulance' : digits === '101' ? 'fire' : undefined;
}
export function dialerKeyPress(number: string, key: string): string {
  if (key === 'backspace') return number.slice(0, -1);
  if (!/^[0-9*#]$/.test(key) || number.length >= 15) return number;
  return number + key;
}

/* ---- Recents ---- */
export interface RecentItem { id: string; kind: 'chat' | 'emergency' | 'plan'; label: string; detail: string; at: number; actorId?: string }
export function recentItems(s: WorldState, p: Actor, actors: Actor[]): RecentItem[] {
  const byId = new Map(actors.map(a => [a.id, a]));
  const items: RecentItem[] = [];
  const latestChat = new Map<string, WorldState['messages'][number]>();
  for (const m of s.messages || []) {
    const other = m.from === p.id ? m.to : m.to === p.id ? m.from : '';
    if (other && byId.has(other)) latestChat.set(other, m);
  }
  for (const [other, m] of latestChat) items.push({
    id: `chat-${other}`, kind: 'chat', actorId: other, at: m.at,
    label: byId.get(other)!.name, detail: `${m.from === p.id ? '↗ You: ' : '↙ '}${m.text}`,
  });
  for (const c of s.emergencyCalls || []) if (c.callerId === p.id) items.push({
    id: `emg-${c.id}`, kind: 'emergency', at: c.at,
    label: c.service === 'police' ? '🚔 100 · Police' : '🚑 108 · Ambulance',
    detail: c.status === 'resolved' ? 'Resolved' : c.status === 'queued' ? 'Queued for an available crew' : 'Responding',
  });
  for (const plan of s.socialPlans || []) if (plan.hostId === p.id || plan.guestId === p.id) {
    const other = plan.hostId === p.id ? plan.guestId : plan.hostId;
    items.push({
      id: `plan-${plan.id}`, kind: 'plan', actorId: byId.has(other) ? other : undefined, at: plan.startedAt,
      label: `${plan.kind.replace('_', ' ')} · ${byId.get(other)?.name || 'Hangout'}`,
      detail: `${building(plan.buildingId)?.name || 'Rajwada gardens'} · ${plan.phase}`,
    });
  }
  for (const inv of s.invitations || []) if (inv.toId === p.id || inv.fromId === p.id) {
    const other = inv.fromId === p.id ? inv.toId : inv.fromId;
    items.push({
      id: `inv-${inv.id}`, kind: 'plan', actorId: byId.has(other) ? other : undefined, at: inv.createdAt,
      label: `${inv.kind} · ${byId.get(other)?.name || 'Invitation'}`, detail: inv.status,
    });
  }
  return items.sort((x, y) => y.at - x.at).slice(0, 30);
}

/* ---- Render ---- */
const portrait = (a: Actor, cls = '') => `<span class="dialer-avatar ${cls}"><img data-actor-portrait="${esc(a.id)}" alt="" hidden></span>`;

function emergencyStrip(s: WorldState, p: Actor, targetName?: string): string {
  const chip = (service: 'police' | 'ambulance', label: string) => {
    const call = s.emergencyCalls?.find(c => c.callerId === p.id && c.service === service && c.status !== 'resolved');
    const incident = service === 'ambulance' && call ? s.incidents.find(i => i.id === call.incidentId) : undefined;
    const status = incident ? medicalJourneyStatus(incident)
      : call ? (call.status === 'queued' ? 'Queued' : 'Responding') : '';
    return `<button type="button" class="dialer-chip dialer-chip-emg" data-action="emergency-call" data-service="${service}" title="${esc(status || label)}">${label}${status ? `<small>${esc(status)}</small>` : ''}</button>`;
  };
  return `<div class="dialer-chips" role="group" aria-label="Emergency and quick actions">
    ${chip('police', '🚔 100 · Police')}${chip('ambulance', '🚑 108 · Ambulance')}
    <button type="button" class="dialer-chip dialer-chip-emg" data-action="dialer-fire" title="Fire station helpline">🚒 101 · Fire</button>
    <button type="button" class="dialer-chip" data-action="waypoint" data-id="nightclub">🍸 Bars &amp; Nightclub</button>
  </div>${targetName ? `<p class="dialer-note">Emergency call for ${esc(targetName)} (nearby).</p>` : ''}`;
}

function contactCard(s: WorldState, p: Actor, a: Actor, known: boolean): string {
  const av = contactAvailability(a, s.minutes);
  const expanded = dialerUiState.expandedId === a.id;
  const rel = a.relationships[p.id] || p.relationships[a.id];
  const home = building(a.home)?.name || 'Town';
  const place = building(a.zone)?.name || 'Town streets';
  const drawer = expanded ? `<div class="dialer-drawer">
      <p>${esc(a.activity)} · ${esc(place)}</p>
      <p>${esc(residentScheduleSummary(a, s.minutes))}${known ? ` · 📞 ${esc(phoneNumberFor(a))}` : ''}</p>
      ${rel ? `<div class="dialer-meter" aria-label="Trust ${Math.round(rel.trust)} of 100"><span>Trust ${Math.round(rel.trust)}</span><i><b style="width:${Math.max(0, Math.min(100, rel.trust))}%"></b></i><span>♥ ${Math.round(rel.affection)}</span></div>` : ''}
      <div class="dialer-actions">
        ${known ? `<button type="button" data-action="open-chat" data-id="${esc(a.id)}">💬 Message</button>
        <button type="button" data-action="call-contact" data-id="${esc(a.id)}">📞 Voice Call</button>` : `<button type="button" data-action="select-person" data-id="${esc(a.id)}">Say hello</button>`}
        <button type="button" data-action="locate-resident" data-id="${esc(a.id)}">📍 Locate on Map</button>
        ${known ? `<button type="button" data-action="social-influence" data-social="hangout" data-id="${esc(a.id)}">Invite Hangout</button>` : ''}
      </div>
      ${known && p.contactSources?.[a.id] === 'DilSe' ? `<button type="button" class="dialer-dilse-call" data-action="call-contact" data-id="${esc(a.id)}">📞 ${esc(phoneNumberFor(a))} · Call karke plan banao</button>` : ''}
    </div>` : '';
  return `<article class="dialer-contact${expanded ? ' expanded' : ''}">
    <div class="dialer-row">
      <button type="button" class="dialer-row-main" data-action="dialer-expand" data-id="${esc(a.id)}" aria-expanded="${expanded}">
        <span class="dialer-ring ring-${av}">${portrait(a)}</span>
        <span class="dialer-row-text"><strong>${esc(a.name)}${a.online ? '<i class="person-online"></i>' : ''}</strong>
        <small><em class="dialer-role">${esc(contactRole(p, a))}</em> ${esc(home)} · ${esc(availabilityLabel(a, s.minutes))}</small></span>
      </button>
      ${known ? `<button type="button" class="dialer-icon-btn" data-action="open-chat" data-id="${esc(a.id)}" aria-label="Message ${esc(a.name)}">💬</button>
      <button type="button" class="dialer-icon-btn" data-action="call-contact" data-id="${esc(a.id)}" aria-label="Call ${esc(a.name)}">📞</button>`
      : `<button type="button" class="dialer-icon-btn" data-action="locate-resident" data-id="${esc(a.id)}" aria-label="Find ${esc(a.name)}">📍</button>`}
    </div>${drawer}</article>`;
}

function contactsTab(s: WorldState, p: Actor, known: Actor[], others: Actor[]): string {
  const q = dialerUiState.query;
  const favs = !q.trim() && known.length ? `<section aria-label="Favourites"><div class="dialer-heading"><h3>Favourites</h3></div>
    <div class="dialer-favs">${favouriteContacts(p, known).map(a => `<button type="button" class="dialer-fav" data-action="open-chat" data-id="${esc(a.id)}">
      <span class="dialer-ring ring-${contactAvailability(a, s.minutes)}">${portrait(a, 'lg')}</span>
      <small>${esc(a.name.split(' ')[0])}</small></button>`).join('')}</div></section>` : '';
  const list = known.length ? groupContacts(known).map(g =>
    `<div class="dialer-letter" aria-hidden="true">${esc(g.letter)}</div>${g.contacts.map(a => contactCard(s, p, a, true)).join('')}`).join('')
    : `<div class="dialer-empty"><strong>${q ? 'No contacts match.' : 'Every friendship starts somewhere.'}</strong>
       <p>${q ? 'Try a name, job, house or place.' : 'Say hello, have a few conversations and build trust before asking for a number.'}</p></div>`;
  const around = others.length ? `<div class="dialer-heading"><h3>Around the mohalla</h3><span>${others.length} neighbours</span></div>
    ${others.map(a => contactCard(s, p, a, false)).join('')}` : '';
  return `${favs}<div class="dialer-heading"><h3>Contacts</h3><span>${known.length}</span></div>${list}${around}
    <p class="dialer-tip">Get to know neighbours in person — they share their number once they trust you.</p>`;
}

function recentsTab(s: WorldState, p: Actor, actors: Actor[]): string {
  const items = recentItems(s, p, actors);
  if (!items.length) return `<div class="dialer-empty"><strong>No recent calls yet.</strong><p>Chats, emergency calls and hangout plans will show up here.</p></div>`;
  return items.map(item => {
    const a = item.actorId ? actors.find(x => x.id === item.actorId) : undefined;
    const inner = `${a ? `<span class="dialer-ring ring-${contactAvailability(a, s.minutes)}">${portrait(a)}</span>` : '<span class="dialer-avatar dialer-avatar-plain">☎</span>'}
      <span class="dialer-row-text"><strong>${esc(item.label)}</strong><small>${esc(item.detail)}</small></span>
      <time>${esc(stamp(item.at))}</time>`;
    return a
      ? `<button type="button" class="dialer-recent" data-action="open-chat" data-id="${esc(a.id)}">${inner}</button>`
      : `<div class="dialer-recent">${inner}</div>`;
  }).join('');
}

function keypadTab(p: Actor, known: Actor[]): string {
  const number = dialerUiState.number;
  const emergency = emergencyForNumber(number);
  const matches = t9Matches(number, known);
  const keys: [string, string][] = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['*', ''], ['0', '+'], ['#', '']];
  return `<div class="dialer-number" aria-live="polite">${esc(number) || '<span>Enter number</span>'}
      ${number ? '<button type="button" class="dialer-backspace" data-action="dialer-key" data-key="backspace" aria-label="Backspace">⌫</button>' : ''}</div>
    ${emergency ? `<p class="dialer-note dialer-note-emg">${emergency === 'police' ? '🚔 Police emergency' : emergency === 'ambulance' ? '🚑 Ambulance emergency' : '🚒 Fire helpline'} — tap Call.</p>` : ''}
    ${matches.length ? `<div class="dialer-t9">${matches.map(a => `<button type="button" data-action="open-chat" data-id="${esc(a.id)}">${portrait(a)}<span><strong>${esc(a.name)}</strong><small>${esc(contactRole(p, a))} · ${esc(phoneNumberFor(a))}</small></span></button>`).join('')}</div>` : ''}
    <div class="dialer-keypad">${keys.map(([k, sub]) => `<button type="button" data-action="dialer-key" data-key="${k}" aria-label="Key ${k}"><strong>${k}</strong><small>${sub}</small></button>`).join('')}</div>
    <button type="button" class="dialer-call" data-action="dialer-call" ${number ? '' : 'disabled'}>📞 Call${number ? ` ${esc(number)}` : ''}</button>`;
}

export function dialerHtml(s: WorldState, p: Actor, actors: Actor[], opts: { socialHtml?: string; emergencyTargetName?: string } = {}): string {
  const knownAll = actors.filter(a => p.contacts.includes(a.id));
  const othersAll = actors.filter(a => !knownAll.includes(a));
  const known = filterContacts(p, knownAll, dialerUiState.query);
  const others = filterContacts(p, othersAll, dialerUiState.query);
  const tab = dialerUiState.tab;
  const body = tab === 'recents' ? recentsTab(s, p, actors)
    : tab === 'keypad' ? keypadTab(p, knownAll)
    : `${opts.socialHtml || ''}${contactsTab(s, p, known, others)}`;
  const tabBtn = (id: DialerTab, icon: string, label: string) =>
    `<button type="button" class="${tab === id ? 'active' : ''}" data-action="dialer-tab" data-tab="${id}" aria-pressed="${tab === id}"><span>${icon}</span>${label}</button>`;
  return `<section class="dialer" aria-label="Contacts">
    <form class="dialer-search" data-form="dialer-search" role="search">
      <span aria-hidden="true">🔍</span>
      <input type="search" name="q" data-input="dialer-search" value="${esc(dialerUiState.query)}"
        placeholder="Search contacts, jobs, houses &amp; places..." aria-label="Search contacts" autocomplete="off">
      ${dialerUiState.query ? '<button type="button" data-action="dialer-clear-search" aria-label="Clear search">✕</button>' : ''}
      <span class="dialer-voice" aria-hidden="true">🎙</span>
    </form>
    ${emergencyStrip(s, p, opts.emergencyTargetName)}
    <div class="dialer-body">${body}</div>
    <nav class="dialer-tabs" aria-label="Dialer">${tabBtn('recents', '🕘', 'Recents')}${tabBtn('contacts', '👥', 'Contacts')}${tabBtn('keypad', '⌨', 'Keypad')}</nav>
  </section>`;
}
