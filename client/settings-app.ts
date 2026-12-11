import { aiSettingsHtml } from './ai-settings';

/**
 * Settings phone app, iOS 18 style: large title, profile/device header card
 * and grouped inset lists with coloured icon tiles, hairline separators and
 * toggle switches.
 *
 * This renderer is a pure function of its input — no clock, no randomness —
 * so the phone's 900ms rerender produces byte-identical markup while nothing
 * changed and the DOM (scroll position, a slider being dragged, the mute
 * switch) is left untouched. Persisted values (audio prefs, activity-label
 * mode, town speed, storage) are read by ui.ts from localStorage/state on
 * every render and fed in here, so a real change shows up on the next tick.
 *
 * Every control hook from the previous Settings page is preserved exactly:
 * data-audio music/effects/mute, data-activity-labels, data-action
 * invite/speed/help/delete-app/delete-gang-app with their data-* attributes.
 */

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export interface SettingsResident {
  id: string;
  name: string;
  online: boolean;
  isHost: boolean;
  /** Trusted internal markup from ui.ts avatar(). */
  avatarHtml: string;
}

export interface SettingsStorageApp {
  id: string;
  label: string;
  sizeLabel: string;
  color: string;
  /** Trusted internal markup from ui.ts icon(). */
  iconHtml: string;
  core: boolean;
  isGang: boolean;
}

export interface SettingsStorageSegment {
  cls: string;
  /** Percent of total storage, 0-100. */
  pct: number;
}

export interface SettingsStorageLegendRow {
  cls: string;
  label: string;
  valueLabel: string;
}

export interface SettingsAppInput {
  playerName: string;
  roomId: string;
  host: boolean;
  /** Normalised current town speed (0 = paused). */
  speed: number;
  speeds: readonly number[];
  sound: { music: number; effects: number; mute: boolean };
  activityMode: 'change' | 'always' | 'hidden';
  residents: SettingsResident[];
  aiStatus: string;
  aiEnabled: boolean;
  aiReason: string;
  phone: {
    model: string;
    os: string;
    ram: string;
    build: string;
    storageTotalLabel: string;
    rechargeLabel: string;
  };
  storage: {
    usedLabel: string;
    freeLabel: string;
    totalLabel: string;
    segments: SettingsStorageSegment[];
    legend: SettingsStorageLegendRow[];
    apps: SettingsStorageApp[];
  };
}

/** Small SF-Symbols-style line glyphs drawn inside coloured icon tiles. */
const GLYPHS: Record<string, string> = {
  phone: '<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M10 5h4M10 19h4"/>',
  invite: '<circle cx="9" cy="8" r="4"/><path d="M1 22v-2a8 8 0 0 1 16 0v2M17 4a4 4 0 0 1 0 8M20 16a7 7 0 0 1 3 6"/>',
  eye: '<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  vehicle: '<path d="M4 16 5.6 8.6A2 2 0 0 1 7.6 7h8.8a2 2 0 0 1 2 1.6L20 16M4 16h16M4 16v3m16-3v3"/><circle cx="7.5" cy="13.5" r="1" fill="currentColor" stroke="none"/><circle cx="16.5" cy="13.5" r="1" fill="currentColor" stroke="none"/>',
  mute: '<path d="M11 5 6 9H3v6h3l5 4ZM16 9l6 6m0-6-6 6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 3"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
};

const tile = (glyph: string, color: string) =>
  `<span class="ios-tile" style="--tile:${color}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[glyph] || GLYPHS.phone}</svg></span>`;

const group = (title: string, card: string, headingNote = '') =>
  `<section class="ios-group"><div class="section-heading ios-group-title"><h3>${esc(title)}</h3>${headingNote}</div>${card}</section>`;

const valueRow = (label: string, value: string) =>
  `<div class="ios-row ios-value-row"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;

function profileCard(input: SettingsAppInput): string {
  const name = input.playerName.trim() || 'Resident';
  const initials = name.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase();
  return `<div class="ios-profile-card">
    <span class="ios-profile-avatar" aria-hidden="true">${esc(initials)}</span>
    <span class="ios-profile-copy"><strong>${esc(name)}</strong><small>${esc(input.phone.model)}</small><small>${esc(input.phone.os)}</small></span>
    <span class="ios-chevron" aria-hidden="true">›</span>
  </div>`;
}

function aboutGroup(input: SettingsAppInput): string {
  const { phone } = input;
  return group('About phone', `<div class="settings-card about-phone ios-group-card">
      <div class="about-phone-head ios-row"><span class="storage-app-icon" style="--app-color:#38bdf8" aria-hidden="true">${tile('phone', '#0a84ff')}</span><span class="ios-row-copy"><strong>${esc(phone.model)}</strong><small>Indore Mobile</small></span></div>
      <dl class="about-phone-grid">
        ${valueRow('Model', phone.model)}
        ${valueRow('System', phone.os)}
        ${valueRow('Memory', phone.ram)}
        ${valueRow('Storage', phone.storageTotalLabel)}
        ${valueRow('Build', phone.build)}
        ${valueRow('Mobile recharge', phone.rechargeLabel)}
      </dl></div>`);
}

function storageGroup(input: SettingsAppInput): string {
  const { storage } = input;
  const seg = ({ cls, pct }: SettingsStorageSegment) =>
    `<i class="${esc(cls)}" style="width:${Math.max(0, Math.min(100, pct))}%"></i>`;
  const rows = storage.apps.map(app => {
    const del = app.core ? '<small class="ios-row-value">System app</small>'
      : `<button type="button" class="btn ios-delete-btn" data-action="${app.isGang ? 'delete-gang-app' : 'delete-app'}" data-app="${esc(app.id)}" aria-label="Delete ${esc(app.label)} and free ${esc(app.sizeLabel)}">Delete</button>`;
    return `<div class="storage-app-row ios-row"><span class="storage-app-icon" style="--app-color:${esc(app.color)}" aria-hidden="true">${app.iconHtml}</span><span class="ios-row-copy"><strong>${esc(app.label)}</strong><small>${esc(app.sizeLabel)}</small></span>${del}</div>`;
  }).join('');
  return group('Storage', `<div class="settings-card phone-storage ios-group-card">
      <p class="storage-total"><strong>${esc(storage.usedLabel)}</strong> used of ${esc(storage.totalLabel)}</p>
      <div class="storage-bar" role="img" aria-label="${esc(storage.usedLabel)} used, ${esc(storage.freeLabel)} free">${storage.segments.map(seg).join('')}</div>
      <ul class="storage-legend">
        ${storage.legend.map(row => `<li><i class="${esc(row.cls)}"></i>${esc(row.label)}<strong>${esc(row.valueLabel)}</strong></li>`).join('')}
      </ul>
      <p class="ios-footnote">Downloading an app uses storage. Deleting an app frees it.</p>
      <div class="storage-apps">${rows}</div>
    </div>`, `<span>${esc(storage.freeLabel)} free</span>`);
}

function inviteGroup(input: SettingsAppInput): string {
  return group('Invite friends', `<div class="settings-card ios-group-card ios-invite-card"><small class="ios-eyebrow">INVITE YOUR FRIENDS</small><div class="invite-large"><span class="ios-invite-code">${esc(input.roomId)}</span><button type="button" class="icon-button ios-copy-btn" data-action="invite" aria-label="Copy invite code"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPHS.copy}</svg></button></div><p class="ios-footnote">Up to 4 residents. Share the server address and this code.</p></div>`);
}

function activityGroup(input: SettingsAppInput): string {
  const options = (['change', 'always', 'hidden'] as const).map(mode =>
    `<option value="${mode}" ${input.activityMode === mode ? 'selected' : ''}>${mode === 'change' ? 'Sirf change par, thodi der (recommended)' : mode === 'always' ? 'Hamesha dikhao' : 'Bilkul mat dikhao'}</option>`).join('');
  return group('Activity labels', `<div class="settings-card ios-group-card"><small class="ios-eyebrow">LOG KYA KAR RAHE HAIN — SIR KE UPAR WALA BOX</small><label class="ios-row ios-select-row">${tile('eye', '#30b0c7')}<span class="ios-row-copy"><strong>Show activity box</strong></span><span class="ios-select-wrap"><select data-activity-labels aria-label="Activity label mode">${options}</select><span class="ios-chevron" aria-hidden="true">›</span></span></label><p class="ios-footnote">Change par box 4 second dikh kar gayab ho jata hai. Kisi ko click/select karne par uska box hamesha dikhega.</p></div>`);
}

function audioGroup(input: SettingsAppInput): string {
  const { sound } = input;
  const slider = (key: 'music' | 'effects', label: string, glyph: string, color: string) =>
    `<label class="ios-row ios-slider-row">${tile(glyph, color)}<span class="ios-row-copy"><strong>${esc(label)}</strong><span class="ios-slider-line"><input type="range" min="0" max="100" value="${sound[key]}" data-audio="${key}" aria-label="${esc(label)}" style="--fill:${Math.max(0, Math.min(100, sound[key]))}%"><span class="ios-row-value">${sound[key]}%</span></span></span></label>`;
  return group('Music & sounds', `<div class="audio-controls ios-group-card">${slider('music', 'Music volume', 'music', '#fc3c44')}${slider('effects', 'Vehicle sound volume', 'vehicle', '#ff9f0a')}<label class="mute-audio ios-row ios-toggle-row">${tile('mute', '#8e8e93')}<span class="ios-row-copy"><strong>Mute all audio</strong></span><span class="ios-switch"><input type="checkbox" data-audio="mute" ${sound.mute ? 'checked' : ''} aria-label="Mute all audio"><i aria-hidden="true"></i></span></label></div>`);
}

function townClockGroup(input: SettingsAppInput): string {
  const buttons = [0, ...input.speeds].map(speed =>
    `<button type="button" class="btn ${input.speed === speed ? 'btn-primary ' : ''}ios-segment-btn" data-action="speed" data-speed="${speed}" aria-pressed="${input.speed === speed}" ${input.host ? '' : 'disabled'}>${speed === 0 ? 'Pause' : `${speed}×`}</button>`).join('');
  return group('Town clock', `<div class="ios-group-card ios-clock-card"><div class="ios-row ios-clock-row">${tile('clock', '#ff9f0a')}<span class="ios-row-copy"><strong>Town speed</strong><small>${input.host ? 'You are the host' : 'Host controls'}</small></span></div><div class="speed-controls ios-segmented" role="group" aria-label="Town speed">${buttons}</div><p class="muted small-text ios-footnote">Normal speed: 1 real minute = 1 game hour. Use the clock buttons to pick 1×, 3× or 5×. NPCs, travel and work follow the same speed. Pausing stops the town; conversations stay available.</p></div>`,
    `<span>${input.host ? 'You are the host' : 'Host controls'}</span>`);
}

function residentsGroup(input: SettingsAppInput): string {
  const rows = input.residents.map(resident =>
    `<div class="contact-row resident-row ios-row">${resident.avatarHtml}<span class="ios-row-copy"><strong>${esc(resident.name)}${resident.isHost ? ' <em class="ios-host-badge">HOST</em>' : ''}</strong><small>${resident.online ? 'In town' : 'Safely suspended'}</small></span><i class="status-dot ${resident.online ? 'online' : ''}"></i></div>`).join('');
  return group('Residents', `<div class="ios-group-card ios-residents-card">${rows}</div>`);
}

function aiStatusCard(input: SettingsAppInput): string {
  const title = input.aiStatus === 'connected' ? 'AI service responded'
    : input.aiStatus === 'fallback' ? 'An AI route used offline dialogue'
    : input.aiEnabled ? 'AI routes configured · awaiting connection'
    : 'Offline conversation mode';
  const body = input.aiStatus === 'fallback'
    ? input.aiReason || 'The AI service could not reply. Authored dialogue keeps conversations available.'
    : input.aiEnabled
      ? 'Each route connects independently. In-person chat uses Gemini 3.5 Flash Lite first, then Gemini 3.1 Flash Lite, then Z AI. DilSe and phone messages use Cloudflare Llama 3.3 70B first, then Cloudflare Llama 3.1 8B, then Gemini 3.5 Flash Lite, Gemini 3.1 Flash Lite and Z AI. Manager mail tries Kilo Auto first, then Z AI, then Gemini. Background work (NPC-to-NPC talk, thinking, news and town decisions) uses Kilo Auto. Each reply shows whether it used AI or authored dialogue.'
      : 'The town simulation and authored dialogue remain available. Server configuration: GEMINI_API_KEY (or GOOGLE_API_KEY) for in-person chat first (Gemini 3.5 then 3.1 Flash Lite) and as DilSe/phone fallback; CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN for DilSe and phone messages first (Llama 3.3 70B, then Llama 3.1 8B); ZAI_API_KEY as the last chat fallback and manager-mail fallback; KILO_API_KEY for background work and manager mail first. Missing providers retain authored dialogue.';
  return `<div class="settings-card ai-card ios-group-card ios-ai-status"><span class="${input.aiStatus === 'connected' ? 'live-dot' : 'offline-dot'}"></span><strong>${esc(title)}</strong><p>${esc(body)}</p></div>`;
}

export function settingsAppHtml(input: SettingsAppInput): string {
  return `<div class="ios-settings">
    <div class="app-intro ios-settings-head"><span class="eyebrow">SETTINGS</span><h2>Settings</h2><p>Your phone, storage, town speed and sound.</p></div>
    ${profileCard(input)}
    ${aboutGroup(input)}
    ${storageGroup(input)}
    ${inviteGroup(input)}
    ${activityGroup(input)}
    ${audioGroup(input)}
    ${townClockGroup(input)}
    ${residentsGroup(input)}
    ${aiStatusCard(input)}
    ${aiSettingsHtml()}
    <p class="muted small-text ios-footnote ios-settings-footnote">Empty towns save and pause. Your needs and bills suspend when you disconnect. Injuries, wanted status and jail are preserved.</p>
    <button type="button" class="btn btn-full ios-help-btn" data-action="help">How to play</button>
  </div>`;
}
