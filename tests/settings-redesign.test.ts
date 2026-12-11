import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AI_MODEL_ROUTES, aiSettingsHtml } from '../client/ai-settings';
import { settingsAppHtml, type SettingsAppInput } from '../client/settings-app';

const input = (over: Partial<SettingsAppInput> = {}): SettingsAppInput => ({
  playerName: 'Aviral Sharma',
  roomId: 'IND123',
  host: true,
  speed: 3,
  speeds: [1, 3, 5],
  sound: { music: 25, effects: 60, mute: true },
  activityMode: 'always',
  residents: [
    { id: 'p1', name: 'Aviral Sharma', online: true, isHost: true, avatarHtml: '<span class="avatar"></span>' },
    { id: 'p2', name: 'Meera <b>Patel</b>', online: false, isHost: false, avatarHtml: '<span class="avatar"></span>' },
  ],
  aiStatus: 'connected',
  aiEnabled: true,
  aiReason: '',
  phone: {
    model: 'Indore Mobile X1 Pro',
    os: 'IndoreOS 15 (Android 15)',
    ram: '8 GB RAM',
    build: 'IX1P.2026.12.09',
    storageTotalLabel: '64 GB',
    rechargeLabel: 'Active until Day 9',
  },
  storage: {
    usedLabel: '20 GB',
    freeLabel: '44 GB',
    totalLabel: '64 GB',
    segments: [
      { cls: 'seg-apps', pct: 10 },
      { cls: 'seg-media', pct: 4 },
      { cls: 'seg-system', pct: 21 },
      { cls: 'seg-other', pct: 1 },
    ],
    legend: [
      { cls: 'seg-apps', label: 'Apps', valueLabel: '6 GB' },
      { cls: 'seg-media', label: 'Photos & media', valueLabel: '2.4 GB' },
      { cls: 'seg-system', label: 'System', valueLabel: '13.5 GB' },
      { cls: 'seg-other', label: 'Other', valueLabel: '914 MB' },
      { cls: 'seg-free', label: 'Free', valueLabel: '44 GB' },
    ],
    apps: [
      { id: 'settings', label: 'Settings', sizeLabel: '68 MB', color: '#c9cbd0', iconHtml: '<svg class="icon"></svg>', core: true, isGang: false },
      { id: 'bank', label: 'Bank', sizeLabel: '32 MB', color: '#d1eaa6', iconHtml: '<svg class="icon"></svg>', core: false, isGang: false },
      { id: 'malwa_app', label: 'Malwa app', sizeLabel: '88 MB', color: '#7c3aed', iconHtml: '<svg class="icon"></svg>', core: false, isGang: true },
    ],
  },
  ...over,
});

describe('Settings iOS redesign', () => {
  it('renders the profile/device header card and About phone rows', () => {
    const html = settingsAppHtml(input());
    expect(html).toContain('ios-profile-card');
    expect(html).toContain('Aviral Sharma');
    expect(html).toContain('Indore Mobile X1 Pro');
    expect(html).toContain('IndoreOS 15 (Android 15)');
    for (const text of ['About phone', 'Model', 'System', 'Memory', '8 GB RAM', 'Storage', '64 GB', 'Build', 'IX1P.2026.12.09', 'Mobile recharge', 'Active until Day 9', 'Indore Mobile'])
      expect(html, text).toContain(text);
  });

  it('keeps storage bar, legend and delete hooks exactly', () => {
    const html = settingsAppHtml(input());
    expect(html).toContain('<span>44 GB free</span>');
    expect(html).toContain('<strong>20 GB</strong> used of 64 GB');
    expect(html).toContain('aria-label="20 GB used, 44 GB free"');
    for (const cls of ['seg-apps', 'seg-media', 'seg-system', 'seg-other', 'seg-free'])
      expect(html, cls).toContain(cls);
    expect(html).toContain('Downloading an app uses storage. Deleting an app frees it.');
    expect(html).toContain('System app');
    expect(html).toContain('data-action="delete-app" data-app="bank" aria-label="Delete Bank and free 32 MB"');
    expect(html).toContain('data-action="delete-gang-app" data-app="malwa_app" aria-label="Delete Malwa app and free 88 MB"');
  });

  it('keeps invite, activity-label and help hooks with persisted selection', () => {
    const html = settingsAppHtml(input());
    expect(html).toContain('INVITE YOUR FRIENDS');
    expect(html).toContain('IND123');
    expect(html).toContain('data-action="invite" aria-label="Copy invite code"');
    expect(html).toContain('Up to 4 residents. Share the server address and this code.');
    expect(html).toContain('data-activity-labels aria-label="Activity label mode"');
    expect(html).toContain('<option value="change" >Sirf change par, thodi der (recommended)</option>');
    expect(html).toContain('<option value="always" selected>Hamesha dikhao</option>');
    expect(html).toContain('<option value="hidden" >Bilkul mat dikhao</option>');
    expect(html).toContain('Change par box 4 second dikh kar gayab ho jata hai.');
    expect(html).toContain('data-action="help">How to play</button>');
    expect(html).toContain('Empty towns save and pause.');
  });

  it('renders audio sliders and the iOS mute toggle with saved values', () => {
    const html = settingsAppHtml(input());
    expect(html).toContain('Music &amp; sounds');
    expect(html).toContain('<input type="range" min="0" max="100" value="25" data-audio="music" aria-label="Music volume"');
    expect(html).toContain('<input type="range" min="0" max="100" value="60" data-audio="effects" aria-label="Vehicle sound volume"');
    expect(html).toContain('ios-switch');
    expect(html).toContain('<input type="checkbox" data-audio="mute" checked');
    expect(html).toContain('Mute all audio');
    const unmuted = settingsAppHtml(input({ sound: { music: 0, effects: 100, mute: false } }));
    expect(unmuted).toContain('<input type="checkbox" data-audio="mute" ');
    expect(unmuted).not.toContain('data-audio="mute" checked');
  });

  it('renders town-clock segmented control, host gating and residents', () => {
    const html = settingsAppHtml(input());
    expect(html).toContain('You are the host');
    for (const speed of [0, 1, 3, 5])
      expect(html, `speed ${speed}`).toContain(`data-action="speed" data-speed="${speed}"`);
    expect(html).toContain('data-speed="3" aria-pressed="true"');
    expect(html).toContain('btn-primary ios-segment-btn');
    expect(html).not.toContain('disabled>Pause');
    expect(html).toContain('Normal speed: 1 real minute = 1 game hour.');
    const guest = settingsAppHtml(input({ host: false, speed: 0 }));
    expect(guest).toContain('Host controls');
    expect(guest).toContain('data-speed="0" aria-pressed="true" disabled>Pause');
    expect(html).toContain('HOST');
    expect(html).toContain('In town');
    expect(html).toContain('Safely suspended');
    expect(html).toContain('status-dot online');
    // Resident names are escaped, never raw markup.
    expect(html).toContain('Meera &lt;b&gt;Patel&lt;/b&gt;');
    expect(html).not.toContain('Meera <b>Patel</b>');
  });

  it('is deterministic, so 900ms rerenders leave the DOM untouched', () => {
    expect(settingsAppHtml(input())).toBe(settingsAppHtml(input()));
    expect(aiSettingsHtml()).toBe(aiSettingsHtml());
  });

  it('keeps the AI status card text for every state', () => {
    expect(settingsAppHtml(input())).toContain('AI service responded');
    const fallback = settingsAppHtml(input({ aiStatus: 'fallback', aiReason: 'Route down.' }));
    expect(fallback).toContain('An AI route used offline dialogue');
    expect(fallback).toContain('Route down.');
    expect(settingsAppHtml(input({ aiStatus: 'disabled', aiEnabled: true })))
      .toContain('AI routes configured · awaiting connection');
    expect(settingsAppHtml(input({ aiStatus: 'disabled', aiEnabled: false })))
      .toContain('Offline conversation mode');
  });

  it('renders every AI routing row with ordered model pills, no telemetry', () => {
    const html = settingsAppHtml(input());
    expect(html).toContain('AI models');
    expect(html).toContain('Kaunsa model, kis kaam ke liye');
    expect(html).toContain('Har feature ke models order me likhe hain');
    expect(html.match(/ai-route-row/g)).toHaveLength(AI_MODEL_ROUTES.length);
    for (const route of AI_MODEL_ROUTES) {
      expect(html, route.feature).toContain(route.feature);
      expect(html, route.detail).toContain(route.detail);
      let cursor = html.indexOf(route.feature);
      for (const model of route.models) {
        const at = html.indexOf(model, cursor);
        expect(at, `${route.feature} -> ${model}`).toBeGreaterThan(cursor);
        cursor = at;
      }
    }
    const pills = html.match(/ai-model-pill/g) || [];
    expect(pills).toHaveLength(AI_MODEL_ROUTES.reduce((sum, route) => sum + route.models.length, 0));
    expect(html.match(/ai-model-first/g)).toHaveLength(AI_MODEL_ROUTES.length);
    expect(html).not.toMatch(/neuron|latency|quota/i);
  });

  it('wires the stylesheet and renderer into ui.ts', () => {
    const ui = readFileSync(new URL('../client/ui.ts', import.meta.url), 'utf8');
    expect(ui).toContain("import { settingsAppHtml } from './settings-app';");
    expect(ui).toContain("import './settings-app.css';");
    expect(ui).toContain('sound: soundPreferences()');
    expect(ui).toContain('activityMode: readActivityLabelMode()');
    const css = readFileSync(new URL('../client/settings-app.css', import.meta.url), 'utf8');
    expect(css).toContain('.phone-content.app-settings');
    expect(css).toContain('.ios-switch input:checked + i');
    expect(css).toContain('.ai-model-pill');
  });
});
