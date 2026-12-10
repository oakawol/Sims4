/**
 * DilSe dating app UI (Discover / Search / Matches / Chat / My Profile).
 * Plain HTML template strings; parent (client/ui.ts) delegates clicks for
 * data-action="dating-*" to handleDatingAction and submits for
 * data-form="dating-*" to handleDatingSubmit, and imports dating.css.
 * Ephemeral UI state lives in module state so 900ms phone re-renders keep it.
 */
import type { Actor, DatingMatch, WorldState } from '../shared/types';
import { typingBubbleVisible } from '../shared/typing-reveal';
import { fixProfileGender, genderedTemplate, gf } from '../shared/gender-grammar';
import {
  CALL_MEETUP_OPTIONS, CHAT_PROPOSAL_OPTIONS, callMeetupOption, DATING_VENUES, SUPER_LIKES_PER_DAY, availabilityLabel, callOptionIsOpen,
  datingArea, datingAvailability, datingCandidates, datingUnread, datingVenue, ensureDating,
  ensureProfile, phoneNumberFor, stageAtLeast, venueIsOpen,
  type DatingCandidate,
} from '../shared/dating';

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

type DatingTab = 'discover' | 'search' | 'matches' | 'profile';

interface DatingCtx {
  state: WorldState;
  player: Actor;
  send: (cmd: any) => void;
  toast: (t: string) => void;
  rerender: () => void;
  waypoint: (buildingId: string, x: number, y: number, label: string) => void;
  /** Open IndoreGram at a resident profile (shared insta bubble). */
  openGram?: (actorId: string, handle: string) => void;
}

export const datingUiState: {
  tab: DatingTab;
  searchQuery: string;
  searchFilter: string;
  matchId: string;
  meetupOpen: boolean;
  callOpen: boolean;
  promptIndex: Record<string, number>;
  confirmBlockId: string;
} = {
  tab: 'discover', searchQuery: '', searchFilter: 'all',
  matchId: '', meetupOpen: false, callOpen: false, promptIndex: {}, confirmBlockId: '',
};

const STAGES = ['matched', 'talking', 'crush', 'dating', 'partner'] as const;
const STAGE_LABEL: Record<string, string> = { matched: 'Matched', talking: 'Talking', crush: 'Crush', dating: 'Dating', partner: 'Partner' };
const LOOKING_LABEL: Record<string, string> = { casual: 'Casual', serious: 'Serious', vibe: 'Vibe Hangout' };

const clock = (at: number) => {
  const minute = ((Math.floor(at) % 1440) + 1440) % 1440;
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
};
const ago = (state: WorldState, at: number) => {
  const diff = Math.max(0, Math.floor(state.minutes - at));
  if (diff < 60) return `${Math.max(1, diff)}m`;
  if (diff < 1440) return `${Math.floor(diff / 60)}h`;
  return `${Math.floor(diff / 1440)}d`;
};

const flame = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2c.9 3.1-.7 4.9-2.1 6.7C8.4 10.6 7 12.4 7 14.8A5.1 5.1 0 0 0 12 20a5.1 5.1 0 0 0 5-5.2c0-1.7-.8-3.1-1.7-4.4-.3 1.1-1 1.9-1.9 2.4.5-3.4-.3-7.4-1.4-10.8Z"/></svg>';
const heart = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.9-9.7-9.6A5.6 5.6 0 0 1 12 6.2a5.6 5.6 0 0 1 9.7 5.2C19.5 16.1 12 21 12 21Z"/></svg>';
const cross = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const star = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9Z"/></svg>';
const rewindIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>';

const portrait = (actor: Actor, cls = '') =>
  `<span class="dilse-portrait ${cls}" role="img" aria-label="${esc(actor.name)}"><img data-actor-portrait="${esc(actor.id)}" alt="" hidden></span>`;

function statusPill(candidate: DatingCandidate) {
  const label = availabilityLabel(candidate.availability, candidate.isPlayer);
  const cls = candidate.isPlayer ? 'player' : candidate.availability === 'free' ? 'free' : candidate.availability === 'work' ? 'work' : 'away';
  return `<span class="dilse-pill dilse-pill-${cls}"><i></i>${esc(label)}</span>`;
}

function header(state: WorldState, player: Actor) {
  const unread = datingUnread(state, player.id);
  const tab = (id: DatingTab, label: string, badge = 0) =>
    `<button type="button" class="dilse-tab${datingUiState.tab === id && !datingUiState.matchId ? ' active' : ''}" data-action="dating-tab" data-tab="${id}">${label}${badge ? `<i class="dilse-badge">${badge}</i>` : ''}</button>`;
  return `<header class="dilse-head">
    <div class="dilse-logo">${flame}<span>Dil<em>Se</em></span></div>
    <span class="dilse-head-sub">Indore · 18+</span>
  </header>
  <nav class="dilse-tabs" aria-label="DilSe sections">
    ${tab('discover', 'Discover')}${tab('search', 'Search')}${tab('matches', 'Matches', unread)}${tab('profile', 'My Profile')}
  </nav>`;
}

function profileSetup(state: WorldState, player: Actor) {
  const profile = ensureProfile(state, player);
  return `<section class="dilse-setup">
    <div class="dilse-setup-flame">${flame}</div>
    <h2>DilSe par swagat hai, ${esc(player.name.split(' ')[0])}!</h2>
    <p>Apna profile banao — tabhi tum Discover mein dikh${gf(player.gender,'oge','ogi')} aur swipe kar pa${gf(player.gender,'oge','ogi')}. Log kaam ke time reply nahi karte, bilkul asli zindagi ki tarah.</p>
    ${profileForm(state, player, 'Profile live karo')}
    <p class="dilse-fineprint">Sirf adult, single residents dikhte hain. Block/Report kabhi bhi kar ${gf(player.gender,'sakte','sakti')} ho.</p>
  </section>`;
}

function profileForm(state: WorldState, player: Actor, submitLabel: string) {
  const profile = ensureProfile(state, player);
  const interest = (i: number) => esc(profile.interests[i] || '');
  const looking = (value: string, label: string) =>
    `<label class="dilse-chip-radio"><input type="radio" name="lookingFor" value="${value}"${profile.lookingFor === value ? ' checked' : ''}><span>${label}</span></label>`;
  const preference = (value: string, label: string) =>
    `<label class="dilse-chip-radio"><input type="radio" name="preference" value="${value}"${profile.preference === value ? ' checked' : ''}><span>${label}</span></label>`;
  return `<form class="dilse-form" data-form="dating-bio">
    <label>Bio<textarea name="bio" rows="3" maxlength="220" placeholder="Indore wala dil, chai aur lambi baatein pasand hain…">${esc(profile.bio)}</textarea></label>
    <div class="dilse-form-row">
      <label>Interest 1<input name="interest1" maxlength="24" value="${interest(0)}" placeholder="Poha-jalebi"></label>
      <label>Interest 2<input name="interest2" maxlength="24" value="${interest(1)}" placeholder="Chai"></label>
      <label>Interest 3<input name="interest3" maxlength="24" value="${interest(2)}" placeholder="Rajwada walks"></label>
    </div>
    <fieldset><legend>Looking for</legend><div class="dilse-chip-row">
      ${looking('casual', 'Casual')}${looking('serious', 'Serious')}${looking('vibe', 'Vibe Hangout')}
    </div></fieldset>
    <fieldset><legend>Show me</legend><div class="dilse-chip-row">
      ${preference('everyone', 'Everyone')}${preference('women', 'Women')}${preference('men', 'Men')}
    </div></fieldset>
    <button type="submit" class="dilse-btn dilse-btn-primary">${esc(submitLabel)}</button>
  </form>`;
}

function discoverCard(state: WorldState, player: Actor, candidate: DatingCandidate) {
  const { actor, profile } = candidate;
  const prompts = profile.prompts.length ? profile.prompts : [{ question: 'Looking for', answer: LOOKING_LABEL[profile.lookingFor] || 'Vibe Hangout' }];
  const index = Math.min(datingUiState.promptIndex[actor.id] || 0, prompts.length - 1);
  const prompt = prompts[index];
  const mine = ensureProfile(state, player);
  const today = Math.floor(state.minutes / 1440);
  const supersLeft = SUPER_LIKES_PER_DAY - (mine.superLikesDay === today ? mine.superLikesUsed : 0);
  return `<article class="dilse-card">
    <div class="dilse-card-photo">
      ${portrait(actor, 'dilse-portrait-big')}
      <div class="dilse-card-shade"></div>
      <div class="dilse-progress" role="tablist" aria-label="Profile prompts">
        ${prompts.map((_, i) => `<button type="button" class="${i === index ? 'on' : ''}" data-action="dating-prompt" data-id="${esc(actor.id)}" data-index="${i}" aria-label="Prompt ${i + 1}"></button>`).join('')}
      </div>
      ${statusPill(candidate)}
      ${candidate.isPlayer ? '<span class="dilse-player-badge">PLAYER</span>' : ''}
      <div class="dilse-card-info">
        <h2>${esc(actor.name)}${actor.age ? `<span>, ${actor.age}</span>` : ''}</h2>
        <p class="dilse-card-meta">${esc(actor.job)} · ${esc(candidate.area)} · ${candidate.distanceKm.toFixed(1)} km</p>
        <p class="dilse-bio">${esc(fixProfileGender(profile.bio, actor.gender))}</p>
        <div class="dilse-prompt"><small>${esc(prompt.question)}</small><strong>${esc(fixProfileGender(prompt.answer, actor.gender))}</strong></div>
        <div class="dilse-chips">
          <span class="dilse-chip dilse-chip-looking">${esc(LOOKING_LABEL[profile.lookingFor] || profile.lookingFor)}</span>
          ${profile.interests.map(i => `<span class="dilse-chip${mine.interests.includes(i) ? ' shared' : ''}">${esc(i)}</span>`).join('')}
        </div>
      </div>
    </div>
    <div class="dilse-actions">
      <button type="button" class="dilse-round dilse-round-rewind" data-action="dating-rewind" aria-label="Rewind last pass" title="Rewind last pass">${rewindIcon}</button>
      <button type="button" class="dilse-round dilse-round-pass" data-action="dating-swipe" data-kind="pass" data-id="${esc(actor.id)}" aria-label="Pass ${esc(actor.name)}">${cross}</button>
      <button type="button" class="dilse-round dilse-round-super" data-action="dating-swipe" data-kind="super" data-id="${esc(actor.id)}" aria-label="Super Like ${esc(actor.name)}" title="Super Like (${supersLeft} left today)">${star}<i>${supersLeft}</i></button>
      <button type="button" class="dilse-round dilse-round-like" data-action="dating-swipe" data-kind="like" data-id="${esc(actor.id)}" aria-label="Like ${esc(actor.name)}">${heart}</button>
    </div>
    <p class="dilse-hint">${esc(genderedTemplate(candidate.availability === 'work' ? `${actor.name.split(' ')[0]} kaam par hai — like shift ke baad dekhega/dekhegi.` : candidate.availability === 'sleep' ? `${actor.name.split(' ')[0]} so raha/rahi hai — uthne par request milegi.` : 'Right swipe matlab like. Match tabhi hoga jab woh bhi haan kahe.', actor.gender))}</p>
    <div class="dilse-safety">
      <button type="button" data-action="dating-block" data-id="${esc(actor.id)}">Block</button>
      <button type="button" data-action="dating-report" data-id="${esc(actor.id)}">Report</button>
    </div>
  </article>`;
}

function discoverHtml(state: WorldState, player: Actor) {
  const candidates = datingCandidates(state, player);
  if (!candidates.length) return `<section class="dilse-empty">
    <div class="dilse-setup-flame">${flame}</div>
    <h2>Abhi koi naya profile nahi</h2>
    <p>Jo log pending hain woh free hote hi jawab denge. Thodi der baad phir dekho, ya Search mein kisi ko dhoondho.</p>
    <button type="button" class="dilse-btn dilse-btn-primary" data-action="dating-tab" data-tab="search">Search kholo</button>
  </section>`;
  return discoverCard(state, player, candidates[0]);
}

function searchHtml(state: WorldState, player: Actor) {
  const filters: [string, string][] = [['all', 'All'], ['free', 'Free Now'], ['players', 'Players'], ['rajwada', 'Rajwada'], ['sarafa', 'Sarafa']];
  const results = datingCandidates(state, player, { query: datingUiState.searchQuery, filter: datingUiState.searchFilter }).slice(0, 30);
  return `<section class="dilse-search">
    <form class="dilse-search-form" data-form="dating-search">
      <input name="query" value="${esc(datingUiState.searchQuery)}" placeholder="Naam, kaam ya area dhoondho…" autocomplete="off" aria-label="Search DilSe">
      <button type="submit" class="dilse-btn dilse-btn-primary">Search</button>
    </form>
    <div class="dilse-filter-row" role="tablist" aria-label="Search filters">
      ${filters.map(([id, label]) => `<button type="button" class="${datingUiState.searchFilter === id ? 'active' : ''}" data-action="dating-filter" data-filter="${id}">${label}</button>`).join('')}
    </div>
    ${results.length ? results.map(candidate => {
      const { actor, profile } = candidate;
      return `<article class="dilse-row-card">
        ${portrait(actor)}
        <div class="dilse-row-main">
          <strong>${esc(actor.name)}${actor.age ? `, ${actor.age}` : ''}</strong>
          <small>${esc(actor.job)} · ${esc(candidate.area)} · ${candidate.distanceKm.toFixed(1)} km</small>
          <p>${esc(profile.bio)}</p>
          <div class="dilse-chips">${profile.interests.slice(0, 3).map(i => `<span class="dilse-chip">${esc(i)}</span>`).join('')}</div>
        </div>
        <div class="dilse-row-actions">
          ${statusPill(candidate)}
          <button type="button" class="dilse-mini dilse-mini-super" data-action="dating-swipe" data-kind="super" data-id="${esc(actor.id)}" aria-label="Super Like ${esc(actor.name)}">${star}</button>
          <button type="button" class="dilse-mini dilse-mini-like" data-action="dating-swipe" data-kind="like" data-id="${esc(actor.id)}" aria-label="Like ${esc(actor.name)}">${heart}</button>
          <button type="button" class="dilse-mini" data-action="dating-swipe" data-kind="pass" data-id="${esc(actor.id)}" aria-label="Pass ${esc(actor.name)}">${cross}</button>
        </div>
      </article>`;
    }).join('') : '<p class="dilse-muted">Is search mein koi nahi mila. Naam, kaam (jaise Barista) ya area (Rajwada / Sarafa / Narmada Tech) try karo.</p>'}
  </section>`;
}

function matchesHtml(state: WorldState, player: Actor) {
  const dating = ensureDating(state);
  const matches = dating.matches
    .filter(m => m.participantIds.includes(player.id)
      && (!m.blockedBy || (m.blockedBy !== player.id && !!m.endedReason)))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const activeMatches = matches.filter(m => !m.blockedBy);
  const pendingOut = dating.swipes.filter(s => s.fromId === player.id && s.status === 'pending');
  const pendingIn = dating.swipes.filter(s => s.toId === player.id && s.status === 'pending' && state.players[s.fromId]);
  const actorOf = (id: string) => state.players[id] || state.npcs[id];

  const carousel = activeMatches.length ? `<div class="dilse-carousel">
    ${activeMatches.map(match => {
      const other = actorOf(match.participantIds.find(id => id !== player.id)!);
      if (!other) return '';
      const unread = match.unreadBy[player.id] || 0;
      return `<button type="button" class="dilse-match-bubble" data-action="dating-open-chat" data-id="${esc(match.id)}">
        <span class="dilse-ring">${portrait(other)}${unread ? `<i class="dilse-badge">${unread}</i>` : ''}</span>
        <small>${esc(other.name.split(' ')[0])}</small>
      </button>`;
    }).join('')}
  </div>` : '';

  const queue = (pendingOut.length || pendingIn.length) ? `<section class="dilse-queue">
    <h3>Queue</h3>
    ${pendingIn.map(swipe => {
      const from = actorOf(swipe.fromId);
      if (!from) return '';
      return `<article class="dilse-queue-row">${portrait(from)}
        <div><strong>${esc(from.name)}</strong><small>ne tumhe ${swipe.kind === 'super' ? 'Super Like' : 'like'} kiya · ${ago(state, swipe.at)} pehle</small></div>
        <button type="button" class="dilse-btn dilse-btn-small dilse-btn-primary" data-action="dating-respond-like" data-id="${esc(swipe.id)}" data-accept="1">Match</button>
        <button type="button" class="dilse-btn dilse-btn-small" data-action="dating-respond-like" data-id="${esc(swipe.id)}" data-accept="0">No</button>
      </article>`;
    }).join('')}
    ${pendingOut.map(swipe => {
      const to = actorOf(swipe.toId);
      if (!to) return '';
      const availability = datingAvailability(state, to);
      const status = genderedTemplate(state.players[to.id] ? 'Unke right swipe ka intezaar'
        : availability === 'work' ? 'At work — shift ke baad dekhega/dekhegi'
        : availability === 'sleep' ? 'Sleeping — uthne par dekhega/dekhegi'
        : 'Phone check karte hi jawab milega', to.gender);
      return `<article class="dilse-queue-row dilse-queue-pending">${portrait(to)}
        <div><strong>${esc(to.name)}</strong><small>${swipe.kind === 'super' ? 'Super Like' : 'Like'} bheja · ${esc(status)}</small></div>
        <span class="dilse-pending-dot" aria-label="Pending"></span>
      </article>`;
    }).join('')}
  </section>` : '';

  const chats = matches.length ? `<section class="dilse-chat-list">
    ${matches.map(match => {
      const other = actorOf(match.participantIds.find(id => id !== player.id)!);
      if (!other) return '';
      const revealed = match.messages.filter(m => !m.aiPending); const last = revealed[revealed.length - 1]; const typing = match.messages.some(m => m.aiPending && m.fromId !== player.id && typingBubbleVisible(m.pendingSince || 0, Date.now()));
      const unread = match.unreadBy[player.id] || 0;
      const availability = datingAvailability(state, other);
      return `<button type="button" class="dilse-chat-row" data-action="dating-open-chat" data-id="${esc(match.id)}">
        ${portrait(other)}
        <span class="dilse-chat-main">
          <strong>${esc(other.name)} <em class="dilse-stage-tag">${match.endedReason && match.blockedBy !== player.id
            ? match.endedReason === 'reported' ? 'Reported + blocked you' : match.endedReason === 'blocked' ? 'Blocked you' : 'Unmatched you'
            : esc(STAGE_LABEL[match.stage])}</em></strong>
          <small>${typing ? 'typing…' : last ? esc(last.text) : 'Match ho gaya! Pehla message bhejo.'}</small>
        </span>
        <span class="dilse-chat-side">
          <small>${last ? ago(state, last.at) : ''}</small>
          ${unread ? `<i class="dilse-badge">${unread}</i>` : `<small class="dilse-presence">${esc(availabilityLabel(availability, !!state.players[other.id]))}</small>`}
        </span>
      </button>`;
    }).join('')}
  </section>` : `<section class="dilse-empty"><h2>Abhi koi match nahi</h2><p>Discover mein right swipe karo. Jo kaam par hain, woh shift ke baad jawab denge.</p></section>`;

  return `${carousel}${queue}${chats}`;
}

function chatHtml(state: WorldState, player: Actor, match: DatingMatch) {
  const otherId = match.participantIds.find(id => id !== player.id)!;
  const other = state.players[otherId] || state.npcs[otherId];
  if (!other) return '<p class="dilse-muted">Ye chat ab available nahi hai.</p>';
  const availability = datingAvailability(state, other);
  const stageIndex = STAGES.indexOf(match.stage);
  const ended = !!match.blockedBy;
  const meetup = match.meetup;
  const venue = meetup ? datingVenue(meetup.venueId) : undefined;

  const receipts = (message: DatingMatch['messages'][number]) => {
    if (message.fromId !== player.id) return '';
    if (match.pendingReply && message.status === 'delivered')
      return `<small class="dilse-receipt">Delivered · ${availability === 'work' ? 'At work' : availability === 'sleep' ? 'Sleeping' : 'Busy'}</small>`;
    return `<small class="dilse-receipt">${message.status === 'seen' || message.seenBy.includes(otherId) ? 'Seen' : 'Delivered'} · ${clock(message.at)}</small>`;
  };

  return `<section class="dilse-chat">
    <div class="dilse-chat-head">
      <button type="button" class="dilse-back" data-action="dating-close-chat" aria-label="Back to matches">‹</button>
      ${portrait(other)}
      <div>
        <strong>${esc(other.name)}${state.players[otherId] ? ' <em class="dilse-stage-tag">Player</em>' : ''}</strong>
        <small>${esc(other.job)} · ${esc(datingArea(state, other))} · ${esc(availabilityLabel(availability, !!state.players[otherId]))}</small>
      </div>
    </div>
    <div class="dilse-stage-bar" aria-label="Relationship stage ${esc(STAGE_LABEL[match.stage])}">
      ${STAGES.map((stage, i) => `<span class="${i <= stageIndex ? 'on' : ''}"><i></i><small>${STAGE_LABEL[stage]}</small></span>`).join('')}
    </div>
    ${ended ? `<div class="dilse-meetup-banner"><strong>${esc(other.name.split(' ')[0])} ne ${match.endedReason === 'reported' ? 'tumhe report + block kar diya hai' : match.endedReason === 'blocked' ? 'tumhe block kar diya hai' : 'unmatch kar diya hai'}.</strong><span>Chat band ho gayi hai. Izzat se baat karne par hi DilSe par match bante hain.</span></div>` : ''}
    ${!ended && meetup?.status === 'proposed' && meetup.proposedBy !== player.id ? `<div class="dilse-meetup-banner">
      <strong>${esc(other.name.split(' ')[0])} ka plan: ${esc(meetup.venueName)}</strong>
      <span>${esc(venue?.blurb || '')} · lagbhag ₹${meetup.cost}</span>
      <div><button type="button" class="dilse-btn dilse-btn-small dilse-btn-primary" data-action="dating-respond-date" data-id="${esc(match.id)}" data-accept="1">Haan, chalte hain</button>
      <button type="button" class="dilse-btn dilse-btn-small" data-action="dating-respond-date" data-id="${esc(match.id)}" data-accept="0">Abhi nahi</button></div>
    </div>` : ''}
    ${!ended && meetup?.status === 'accepted' ? `<div class="dilse-meetup-banner dilse-meetup-live">
      <strong>Meetup pakka: ${esc(meetup.venueName)}</strong>
      <span>${esc(genderedTemplate(meetup.arrivedAt ? `${other.name.split(' ')[0]} pahunch gaya/gayi hai aur intezaar kar raha/rahi hai.` : `${other.name.split(' ')[0]} ${meetup.travelMode === 'taxi' ? 'taxi se' : meetup.travelMode === 'own vehicle' ? 'apni gaadi se' : 'paidala'} aa raha/rahi hai${meetup.etaMinutes ? ` · ETA ~${meetup.etaMinutes} min` : ''}. Tum bhi pahuncho!`, other.gender))}</span>
      <div><button type="button" class="dilse-btn dilse-btn-small dilse-btn-primary" data-action="dating-waypoint" data-id="${esc(meetup.buildingId || meetup.venueId)}">Map waypoint lagao</button>
      ${!meetup.effectApplied ? `<button type="button" class="dilse-btn dilse-btn-small" data-action="dating-meetup-interact" data-id="${esc(match.id)}">${meetup.kind === 'hug' ? 'Gale lago' : meetup.kind === 'kiss' ? 'Kiss karo' : meetup.kind === 'makeout' ? 'Makeout' : meetup.kind === 'intimate' ? 'Private time' : 'Hangout shuru karo'}</button>` : ''}</div>
      <small>Paas pahunch kar E bhi daba ${gf(player.gender,'sakte','sakti')} ho.</small>
    </div>` : ''}
    ${ended ? '' : (() => {
      const hasNumber = player.contacts?.includes(otherId);
      if (!hasNumber) return `<div class="dilse-number-bar"><span>${esc(other.name.split(' ')[0])} apni marzi se number, Insta ya photo de ${gf(other.gender,'sakta','sakti')} hai — maang ke dekho.</span><span class="dilse-ask-row"><button type="button" class="dilse-btn dilse-btn-small dilse-btn-primary" data-action="dating-ask-number" data-id="${esc(match.id)}">Number maango</button><button type="button" class="dilse-btn dilse-btn-small" data-action="dating-ask-insta" data-id="${esc(match.id)}">Insta maango</button><button type="button" class="dilse-btn dilse-btn-small" data-action="dating-ask-photo" data-id="${esc(match.id)}">Photo maango</button>${state.players[otherId] ? `<button type="button" class="dilse-btn dilse-btn-small" data-action="dating-share-number" data-id="${esc(match.id)}">Apna number do</button>` : ''}</span></div>`;
      return `<div class="dilse-number-bar"><span>📞 ${esc(phoneNumberFor(other))} · Contacts mein hai</span><button type="button" class="dilse-btn dilse-btn-small dilse-btn-primary" data-action="dating-call-toggle" data-id="${esc(match.id)}">${datingUiState.callOpen ? 'Call band karo' : 'Call karo'}</button></div>
      ${datingUiState.callOpen ? `<div class="dilse-call-drawer"><h3>📞 ${esc(other.name.split(' ')[0])} ko call — plan chuno</h3>
        ${CALL_MEETUP_OPTIONS.map(option => {
          const stageOk = stageAtLeast(match.stage, option.minStage);
          const open = callOptionIsOpen(option, state.minutes);
          return `<button type="button" class="dilse-venue" data-action="dating-call-meetup" data-id="${esc(match.id)}" data-option="${esc(option.id)}" ${stageOk && open ? '' : 'disabled'}>
            <span><strong>${esc(option.label)}</strong><small>${esc(option.blurb)}</small></span>
            <em>${option.cost ? `₹${option.cost}` : 'Free'}${!stageOk ? ` · ${option.minStage === 'dating' ? 'Dating' : 'Crush'} stage chahiye` : !open ? ' · Band hai' : ''}</em>
          </button>`;
        }).join('')}
        <small class="dilse-muted">${esc(genderedTemplate('Woh haan kare to paidala / gaadi / taxi se khud aayega/aayegi, ETA milega, aur jagah par intezaar karega/karegi. Mana karna bhi uska haq hai.', other.gender))}</small>
      </div>` : ''}`;
    })()}
    <div class="dilse-messages" role="log" aria-label="Chat with ${esc(other.name)}">
      ${match.messages.some(m => !m.aiPending) ? match.messages.filter(m => !m.aiPending).map(message => {
        const photo = message.kind === 'photo' && message.photo
          ? `<figure class="dilse-photo-bubble"><img data-gram-photo-json="${esc(encodeURIComponent(JSON.stringify(message.photo)))}" data-gram-photo="${esc(message.id)}" alt="Photo by ${esc(other.name)}" loading="lazy"><figcaption>${esc(other.name.split(' ')[0])} ki photo</figcaption></figure>` : '';
        const insta = message.kind === 'insta' && message.instaHandle
          ? `<button type="button" class="dilse-share-card dilse-insta-card" data-action="dating-open-gram" data-id="${esc(message.fromId)}" data-handle="${esc(message.instaHandle)}"><span class="dilse-share-icon" aria-hidden="true">◎</span><span><strong>@${esc(message.instaHandle)}</strong><small>IndoreGram profile kholo</small></span><em>›</em></button>` : '';
        const number = message.kind === 'number' && message.phoneNumber
          ? `<div class="dilse-share-card"><span class="dilse-share-icon" aria-hidden="true">☎</span><span><strong>${esc(message.phoneNumber)}</strong><small>Contacts mein add ho gaya</small></span></div>` : '';
        return `<div class="dilse-msg ${message.fromId === player.id ? 'mine' : 'theirs'}${photo ? ' dilse-msg-photo' : ''}">
          ${photo}<p>${esc(message.text)}</p>${insta}${number}${receipts(message)}
        </div>`;
      }).join('') : '<p class="dilse-muted dilse-center">Match ho gaya! Ek achha sa pehla message bhejo.</p>'}
      ${match.messages.some(m => m.aiPending && m.fromId !== player.id && typingBubbleVisible(m.pendingSince || 0, Date.now())) ? '<div class="dilse-msg theirs dilse-typing" role="status" aria-label="Typing"><i></i><i></i><i></i></div>' : ''}
      ${match.pendingReply ? `<p class="dilse-pending-note">${esc(genderedTemplate(`${other.name.split(' ')[0]} ${availability === 'work' ? 'kaam par hai' : availability === 'sleep' ? 'so raha/rahi hai' : 'busy hai'} — free hote hi late reply aayega.`, other.gender))}</p>` : ''}
    </div>
    ${!ended && datingUiState.meetupOpen ? `<div class="dilse-meetup-drawer dilse-action-menu">
      <h3>📍 ${esc(other.name.split(' ')[0])} ke saath plan</h3>
      ${(['location','plan','close'] as const).map(group => `
        <p class="dilse-menu-group">${group === 'location' ? 'Location' : group === 'plan' ? 'Bahir chalein' : 'Nazdeeki — sirf dono ki marzi se'}</p>
        ${CHAT_PROPOSAL_OPTIONS.filter(o => o.group === group).map(o => {
          const call = callMeetupOption(o.id);
          const stageOk = !call || stageAtLeast(match.stage, call.minStage);
          const open = !call || callOptionIsOpen(call, state.minutes);
          return `<button type="button" class="dilse-venue" data-action="dating-chat-proposal" data-id="${esc(match.id)}" data-option="${esc(o.id)}" ${stageOk && open ? '' : 'disabled'}>
            <span><strong>${esc(o.label)}</strong><small>${esc(o.blurb)}</small></span>
            <em>${call?.cost ? `₹${call.cost}` : 'Free'}${!stageOk ? ` · ${call!.minStage === 'dating' ? 'Dating' : call!.minStage === 'crush' ? 'Crush' : 'Talking'} stage chahiye` : !open ? ' · Band hai' : ''}</em>
          </button>`;
        }).join('')}`).join('')}
      <small class="dilse-muted">Plan bhejte hi ${esc(other.name.split(' ')[0])} khud decide karega/karegi — haan, na, ya doosra plan. Haan ho to paidala / gaadi / taxi se khud aakar intezaar karega/karegi.</small>
    </div>` : ''}
    ${ended ? '' : `<form class="dilse-composer" data-form="dating-chat" data-id="${esc(match.id)}">
      <button type="button" class="dilse-meetup-toggle" data-action="dating-meetup-toggle" aria-label="Plan meetup" title="Plan meetup">📍</button>
      <input name="text" maxlength="600" placeholder="Message likho…" autocomplete="off" aria-label="Message ${esc(other.name)}" required>
      <button type="submit" class="dilse-send" aria-label="Send message">➤</button>
    </form>
    <div class="dilse-safety">
      <button type="button" data-action="dating-unmatch" data-id="${esc(match.id)}">Unmatch</button>
      <button type="button" data-action="dating-block" data-id="${esc(otherId)}">Block</button>
      <button type="button" data-action="dating-report" data-id="${esc(otherId)}">Report</button>
    </div>`}
  </section>`;
}

function profileHtml(state: WorldState, player: Actor) {
  const profile = ensureProfile(state, player);
  const today = Math.floor(state.minutes / 1440);
  const supersLeft = SUPER_LIKES_PER_DAY - (profile.superLikesDay === today ? profile.superLikesUsed : 0);
  return `<section class="dilse-profile">
    <div class="dilse-profile-card">
      ${portrait(player, 'dilse-portrait-big')}
      <div class="dilse-card-shade"></div>
      <div class="dilse-card-info">
        <h2>${esc(player.name)}${player.age ? `<span>, ${player.age}</span>` : ''}</h2>
        <p class="dilse-card-meta">${esc(player.job)} · ${esc(datingArea(state, player))}</p>
        <p class="dilse-bio">${esc(profile.bio || 'Bio abhi khaali hai.')}</p>
        <div class="dilse-chips">
          <span class="dilse-chip dilse-chip-looking">${esc(LOOKING_LABEL[profile.lookingFor])}</span>
          ${profile.interests.map(i => `<span class="dilse-chip">${esc(i)}</span>`).join('')}
        </div>
      </div>
    </div>
    <p class="dilse-muted">Aaj ke Super Likes bache: <strong>${supersLeft}/${SUPER_LIKES_PER_DAY}</strong> · Blocked: ${profile.blockedIds.length}${profile.accountWarnings ? ` · ⚠ Account warnings: <strong>${profile.accountWarnings}</strong>` : ''}</p>
    ${profileForm(state, player, 'Profile save karo')}
  </section>`;
}

export function datingHtml(state: WorldState, player: Actor): string {
  ensureDating(state);
  const profile = ensureProfile(state, player);
  if (!profile.optIn) return `<div class="dilse">${header(state, player)}${profileSetup(state, player)}</div>`;
  let body: string;
  const match = datingUiState.matchId
    ? state.dating?.matches.find(m => m.id === datingUiState.matchId && m.participantIds.includes(player.id)
        && (!m.blockedBy || (m.blockedBy !== player.id && !!m.endedReason)))
    : undefined;
  if (datingUiState.matchId && !match) datingUiState.matchId = '';
  if (match) body = chatHtml(state, player, match);
  else if (datingUiState.tab === 'search') body = searchHtml(state, player);
  else if (datingUiState.tab === 'matches') body = matchesHtml(state, player);
  else if (datingUiState.tab === 'profile') body = profileHtml(state, player);
  else body = discoverHtml(state, player);
  return `<div class="dilse">${header(state, player)}${body}</div>`;
}

export function handleDatingAction(action: string, dataset: DOMStringMap, ctx: DatingCtx) {
  const { send, toast, rerender } = ctx;
  switch (action) {
    case 'dating-tab':
      datingUiState.tab = (dataset.tab as DatingTab) || 'discover';
      datingUiState.matchId = ''; datingUiState.meetupOpen = false; datingUiState.callOpen = false;
      rerender(); break;
    case 'dating-prompt':
      if (dataset.id) datingUiState.promptIndex[dataset.id] = Number(dataset.index || 0);
      rerender(); break;
    case 'dating-filter':
      datingUiState.searchFilter = dataset.filter || 'all'; rerender(); break;
    case 'dating-swipe':
      if (dataset.id && dataset.kind) send({ type: 'datingSwipe', targetId: dataset.id, kind: dataset.kind });
      break;
    case 'dating-rewind': send({ type: 'datingRewind' }); break;
    case 'dating-respond-like':
      if (dataset.id) send({ type: 'datingRespondLike', swipeId: dataset.id, accept: dataset.accept === '1' });
      break;
    case 'dating-open-chat':
      datingUiState.matchId = dataset.id || ''; datingUiState.meetupOpen = false; datingUiState.callOpen = false;
      if (datingUiState.matchId) send({ type: 'datingRead', matchId: datingUiState.matchId });
      rerender(); break;
    case 'dating-close-chat':
      datingUiState.matchId = ''; datingUiState.tab = 'matches'; rerender(); break;
    case 'dating-meetup-toggle':
      datingUiState.meetupOpen = !datingUiState.meetupOpen; rerender(); break;
    case 'dating-chat-proposal':
      if (dataset.id && dataset.option) {
        send({ type: 'datingChatProposal', matchId: dataset.id, optionId: dataset.option });
        datingUiState.meetupOpen = false;
      }
      break;
    case 'dating-propose-date':
      if (dataset.id && dataset.venue) {
        send({ type: 'datingProposeDate', matchId: dataset.id, venueId: dataset.venue });
        datingUiState.meetupOpen = false;
      }
      break;
    case 'dating-ask-number': {
      if (dataset.id) {
        const match = ctx.state.dating?.matches.find(m => m.id === dataset.id);
        const otherId = match?.participantIds.find(id => id !== ctx.player.id);
        const other = otherId ? ctx.state.players[otherId] || ctx.state.npcs[otherId] : undefined;
        send({ type: 'datingChat', matchId: dataset.id, text: `Kya tum apna number ${gf(other?.gender, 'doge', 'dogi')}? Call par baat karke plan banayenge.` });
      }
      break;
    }
    case 'dating-ask-insta':
      if (dataset.id) send({ type: 'datingChat', matchId: dataset.id, text: 'Tumhara Insta / IndoreGram id kya hai? Follow karna hai.' });
      break;
    case 'dating-ask-photo':
      if (dataset.id) send({ type: 'datingChat', matchId: dataset.id, text: 'Apni ek photo bhejogi/bhejoge? Dekhna hai tumhe.' });
      break;
    case 'dating-open-gram':
      if (dataset.id && ctx.openGram) ctx.openGram(dataset.id, dataset.handle || '');
      else toast('IndoreGram app kholo aur handle search karo.');
      break;
    case 'dating-share-number':
      if (dataset.id) send({ type: 'datingShareNumber', matchId: dataset.id });
      break;
    case 'dating-call-toggle':
      datingUiState.callOpen = !datingUiState.callOpen; rerender(); break;
    case 'dating-call-meetup':
      if (dataset.id && dataset.option) {
        send({ type: 'datingCallMeetup', matchId: dataset.id, optionId: dataset.option });
        datingUiState.callOpen = false;
      }
      break;
    case 'dating-meetup-interact':
      if (dataset.id) send({ type: 'datingMeetupInteract', matchId: dataset.id });
      break;
    case 'dating-respond-date':
      if (dataset.id) send({ type: 'datingRespondDate', matchId: dataset.id, accept: dataset.accept === '1' });
      break;
    case 'dating-waypoint': {
      const venue = dataset.id ? datingVenue(dataset.id) : undefined;
      // buildingId (home/cafe/...) waypoints directly; venue ids map via catalogue.
      if (dataset.id) ctx.waypoint(venue?.id || dataset.id, 0, 0, venue?.name || 'Meetup');
      break;
    }
    case 'dating-unmatch':
      if (dataset.id) { send({ type: 'datingUnmatch', matchId: dataset.id }); datingUiState.matchId = ''; datingUiState.tab = 'matches'; }
      break;
    case 'dating-block':
      if (dataset.id) { send({ type: 'datingBlock', targetId: dataset.id }); datingUiState.matchId = ''; }
      break;
    case 'dating-report':
      if (dataset.id) { send({ type: 'datingReport', targetId: dataset.id }); datingUiState.matchId = ''; toast('Report bhej di gayi. Profile block bhi ho gaya hai.'); }
      break;
    default: break;
  }
}

export function handleDatingSubmit(form: HTMLFormElement, ctx: DatingCtx) {
  const data = new FormData(form);
  if (form.dataset.form === 'dating-chat') {
    const text = String(data.get('text') || '').trim();
    if (text && form.dataset.id) {
      ctx.send({ type: 'datingChat', matchId: form.dataset.id, text });
      form.reset();
    }
  } else if (form.dataset.form === 'dating-bio') {
    ctx.send({
      type: 'datingUpdateBio',
      bio: String(data.get('bio') || ''),
      interests: [data.get('interest1'), data.get('interest2'), data.get('interest3')].map(v => String(v || '').trim()).filter(Boolean),
      lookingFor: String(data.get('lookingFor') || 'vibe'),
      preference: String(data.get('preference') || 'everyone'),
    });
    datingUiState.tab = 'discover';
    ctx.toast('DilSe profile live hai!');
  } else if (form.dataset.form === 'dating-search') {
    datingUiState.searchQuery = String(data.get('query') || '').trim();
    ctx.rerender();
  }
}
