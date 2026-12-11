import type { Actor, WorldState } from '../shared/types';
import { building } from '../shared/world';
import { weatherForDay } from '../shared/town-life';
import { activeTaxiRide } from '../shared/taxis';
import './iphone-luxury.css';

/**
 * Luxury iPhone 16 Pro / iOS 18 shell helpers.
 * Pure render helpers: bespoke SVG app icons, Dynamic Island live
 * activity, home-screen widgets. Side effects stay in ui.ts through
 * the existing delegated data-action handlers (app / phone-home).
 */

const esc = (v: unknown) => String(v ?? '').replace(/[&<>\"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' }[c]!));
const money = (n = 0) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const clock = (minutes: number) => `${String(Math.floor(((minutes % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(Math.floor(((minutes % 60) + 60) % 60)).padStart(2, '0')}`;
const weekday = (minutes: number) => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][Math.floor(minutes / 1440) % 7];

/** Bespoke vector glyph per app — no two apps share an icon. */
export const APP_ICON_PATHS: Record<string, string> = {
  mail: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/><path d="M3 18.5 8.5 12M21 18.5 15.5 12" opacity=".55"/>',
  work: '<rect x="2.5" y="7" width="19" height="13" rx="3"/><path d="M8.5 7V5.2A2.2 2.2 0 0 1 10.7 3h2.6a2.2 2.2 0 0 1 2.2 2.2V7M2.5 12.5h19M10 12.5v2.4h4v-2.4"/>',
  map: '<path d="m3 6 6-2.5L15 6l6-2.5v14L15 20l-6-2.5L3 20Z"/><path d="M9 3.5v14M15 6v14"/><path d="M12 15.6c-2.1-2.5-3.1-3.9-3.1-5.5a3.1 3.1 0 1 1 6.2 0c0 1.6-1 3-3.1 5.5Z" fill="currentColor" stroke="none"/><circle cx="12" cy="10" r="1.25" fill="#fff" stroke="none"/>',
  travel: '<path d="M4.5 15.5 6 9.8A2 2 0 0 1 8 8.3h8a2 2 0 0 1 2 1.5l1.5 5.7"/><rect x="3" y="15" width="18" height="4.4" rx="1.6"/><path d="M7 12.6h10M5.8 17.2h.01M18.2 17.2h.01" stroke-width="2.4"/><path d="M6 19.4v1.6M18 19.4v1.6"/>',
  food: '<path d="M6 2.5v7a2.5 2.5 0 0 0 5 0v-7M8.5 2.5v19"/><path d="M18.5 21.5v-19c-3.4 1.8-4.6 6.4-3.4 9.4.6 1.6 2 2.4 3.4 2.4"/>',
  inventory: '<path d="M6 21v-9a6 6 0 0 1 12 0v9Z"/><path d="M9.5 6.5a2.5 2.5 0 0 1 5 0M6 14.5h12M9.5 21v-4.2a2.5 2.5 0 0 1 5 0V21"/>',
  house: '<path d="m3.5 11 8.5-7.5L20.5 11"/><path d="M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5M9.8 21v-6h4.4v6"/>',
  bank: '<path d="m2.5 8.5 9.5-5.5 9.5 5.5Z"/><path d="M4.5 11v7M9 11v7M15 11v7M19.5 11v7M2.5 21h19M2.5 18h19"/>',
  bills: '<path d="M6 2.8h12v18.4l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5Z"/><path d="M9 7.5h6M9 11h6M9 14.5h3.5"/>',
  news: '<path d="M4.5 4.5h13V19a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2Z"/><path d="M17.5 8h2v9a2 2 0 0 1-2 2M7.5 8.5h7M7.5 12h7M7.5 15.5h4"/>',
  contacts: '<path d="M5.5 3.5h3l1.7 4.6-2.4 1.9a13.5 13.5 0 0 0 6.2 6.2l1.9-2.4 4.6 1.7v3a2 2 0 0 1-2.2 2A17.5 17.5 0 0 1 3.5 5.7a2 2 0 0 1 2-2.2Z"/>',
  underworld: '<path d="M12 3a7.5 7.5 0 0 1 7.5 7.5c0 3-1.7 4.9-3.5 6v3.2a1.3 1.3 0 0 1-1.3 1.3h-5.4A1.3 1.3 0 0 1 8 19.7v-3.2c-1.8-1.1-3.5-3-3.5-6A7.5 7.5 0 0 1 12 3Z"/><circle cx="9" cy="11.5" r="1.6" fill="currentColor" stroke="none"/><circle cx="15" cy="11.5" r="1.6" fill="currentColor" stroke="none"/><path d="M10.2 17.8v2M13.8 17.8v2"/>',
  playstore: '<path d="M5 3.8v16.4c0 .8.9 1.3 1.6.9l13-8.2c.6-.4.6-1.4 0-1.8l-13-8.2C5.9 2.5 5 3 5 3.8Z"/><path d="M5 3.8 13.5 12 5 20.2M13.5 12l6.1-3.9M13.5 12l6.1 3.9" opacity=".6"/>',
  gangapp: '<path d="M8.5 21h7M9.8 17.5h4.4l-.7-3.2a3.6 3.6 0 1 0-3 0Z"/><path d="M10 10.8a2.6 2.6 0 1 1 4 0M12 3.2v2"/>',
  aid: '<path d="M12 20.5S4 15.6 4 9.8A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8 2.8c0 5.8-8 10.7-8 10.7Z"/><path d="M12 9.5v5M9.5 12h5"/>',
  election: '<path d="M4 12.5h16V20a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20Z"/><path d="M2.8 12.5h18.4M8 12.5V4.8a1.3 1.3 0 0 1 1.3-1.3h5.4A1.3 1.3 0 0 1 16 4.8v7.7M10 7.2l1.6 1.6L15 5.4"/>',
  chats: '<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2.1-5.2A8.5 8.5 0 1 1 21 11.5Z"/><circle cx="8.2" cy="11.5" r="1.05" fill="currentColor" stroke="none"/><circle cx="12" cy="11.5" r="1.05" fill="currentColor" stroke="none"/><circle cx="15.8" cy="11.5" r="1.05" fill="currentColor" stroke="none"/>',
  police: '<path d="M12 2.8 4.5 5.6v5.9c0 4.9 3.2 8 7.5 9.7 4.3-1.7 7.5-4.8 7.5-9.7V5.6Z"/><path d="m12 7 1.2 2.5 2.8.4-2 2 .5 2.8L12 13.4l-2.5 1.3.5-2.8-2-2 2.8-.4Z"/>',
  wardrobe: '<path d="M12 6.5a2 2 0 1 1 2-2"/><path d="M12 6.5v2.2M12 8.7 3.4 15a1.4 1.4 0 0 0 .9 2.5h15.4a1.4 1.4 0 0 0 .9-2.5Z"/>',
  pets: '<circle cx="6" cy="9.5" r="1.9"/><circle cx="10" cy="5.8" r="2"/><circle cx="14.6" cy="5.8" r="2"/><circle cx="18.4" cy="9.8" r="1.9"/><path d="M12.2 11.4c3.2 0 5.8 2.6 5.8 5.4 0 2-1.6 3.4-3.7 3.4-1 0-1.4-.3-2.1-.3s-1.1.3-2.1.3c-2.1 0-3.7-1.4-3.7-3.4 0-2.8 2.6-5.4 5.8-5.4Z"/>',
  car: '<path d="M3.5 16.5 5.4 10A2.4 2.4 0 0 1 7.7 8.3h8.6A2.4 2.4 0 0 1 18.6 10l1.9 6.5"/><path d="M3 16.5h18v2.6a1 1 0 0 1-1 1h-1.4a1 1 0 0 1-1-1v-1H6.4v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/><path d="M6.2 13.8h.01M17.8 13.8h.01" stroke-width="2.6"/>',
  indoregram: '<rect x="3" y="3" width="18" height="18" rx="5.2"/><circle cx="12" cy="12" r="4.1"/><circle cx="17.3" cy="6.7" r="1.05" fill="currentColor" stroke="none"/>',
  dating: '<path d="M12 21s-7.6-4.9-9.4-9.6C1.3 7.9 3.4 4.6 6.8 4.6c2 0 3.8 1.1 5.2 3 1.4-1.9 3.2-3 5.2-3 3.4 0 5.5 3.3 4.2 6.8C19.6 16.1 12 21 12 21Z"/><path d="M12 8.2c.5 1.7-.3 2.7-1.1 3.7-.8.9-1.4 1.8-1.4 3" opacity=".65"/>',
  settings: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
};

/** Apple-style gradient per app icon squircle. */
export const APP_ICON_GRADIENTS: Record<string, [string, string]> = {
  mail: ['#5ac8fa', '#1c6ef2'], work: ['#ffb340', '#f0761a'], map: ['#7ee787', '#1a9e4b'],
  travel: ['#ffe45c', '#f5a623'], food: ['#ff9a56', '#e23744'],
  inventory: ['#4fd1c5', '#177e70'], house: ['#f6c177', '#c96f2e'],
  bank: ['#63d68a', '#12805c'], bills: ['#f7c873', '#d97706'], news: ['#8ecae6', '#2563eb'],
  contacts: ['#7dd87d', '#1f9d4d'], underworld: ['#5b4a68', '#17101f'], playstore: ['#00d2ff', '#0f9d58'],
  gangapp: ['#a78bfa', '#5b21b6'], aid: ['#ff8fa3', '#e11d48'], election: ['#fbbf24', '#ea580c'],
  chats: ['#5eead4', '#0d9488'], police: ['#93c5fd', '#1e3a8a'], wardrobe: ['#f0abfc', '#a21caf'],
  pets: ['#fda4af', '#db2777'], car: ['#fca5a5', '#b91c1c'], indoregram: ['#feda75', '#d62976'],
  dating: ['#ff8fab', '#e11d48'], settings: ['#c7cbd1', '#6b7280'],
};

export function appIconSvg(appId: string): string {
  const path = APP_ICON_PATHS[appId] || APP_ICON_PATHS.map;
  const [from, to] = APP_ICON_GRADIENTS[appId] || ['#8ecae6', '#2563eb'];
  return `<span class="ios-app-icon" style="--icon-from:${from};--icon-to:${to}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${path}</svg></span>`;
}

export interface IslandActivity { kind: 'food' | 'taxi' | 'call' | 'idle'; label: string; app: string; emoji: string }

/** What the Dynamic Island is showing right now. */
export function dynamicIslandActivity(state: WorldState, player: Actor): IslandActivity {
  const foodOrder = (state.foodOrders || []).find(o => o.playerId === player.id && ['queued', 'preparing', 'delivering'].includes(o.status));
  // Stale tracking for a delivered/cancelled order must never keep the
  // island (or wallet pulse) showing food after delivery.
  const tracking = state.foodOrderTracking && state.foodOrderTracking.stage !== 'delivered'
    && (!foodOrder || state.foodOrderTracking.orderId === foodOrder.id) ? state.foodOrderTracking : undefined;
  if (foodOrder || tracking) {
    const eta = tracking ? ` · ~${Math.max(1, Math.round(tracking.etaMinutes))} min` : '';
    const status = foodOrder?.status || tracking!.stage;
    const label = status === 'delivering' || status === 'out_for_delivery' || status === 'arriving' ? 'Food aa raha hai'
      : status === 'preparing' ? 'Food ban raha hai' : 'Food order placed';
    return { kind: 'food', label: `${label}${eta}`, app: 'food', emoji: '🛵' };
  }
  const ride = (state.taxiRides || []).find(r => r.passengerId === player.id && activeTaxiRide(r));
  if (ride) return { kind: 'taxi', label: ride.stage === 'to_destination' || ride.stage === 'dropping_off' ? 'Taxi me ho' : 'Taxi aa rahi hai', app: 'travel', emoji: '🚕' };
  if (/call|phone par|baat kar/i.test(player.activity || '')) return { kind: 'call', label: 'Call chal rahi hai', app: 'contacts', emoji: '📞' };
  return { kind: 'idle', label: '', app: 'home', emoji: '' };
}

export function dynamicIslandHtml(state: WorldState, player: Actor): string {
  const island = dynamicIslandActivity(state, player);
  if (island.kind === 'idle') return `<span class="dynamic-island" aria-hidden="true"><i class="island-camera"></i></span>`;
  return `<button type="button" class="dynamic-island island-live island-${island.kind}" data-action="app" data-app="${island.app}" aria-label="${esc(island.label)}"><span class="island-emoji" aria-hidden="true">${island.emoji}</span><span class="island-label">${esc(island.label)}</span><i class="island-dot" aria-hidden="true"></i></button>`;
}

export function iosStatusBarHtml(state: WorldState, player: Actor): string {
  return `<div class="ios-statusbar"><span class="ios-clock">${clock(state.minutes)}</span>${dynamicIslandHtml(state, player)}<span class="ios-status-icons" aria-hidden="true"><span class="ios-5g">5G</span><svg class="ios-wifi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M3 10a13 13 0 0 1 18 0M6.2 13.6a8.4 8.4 0 0 1 11.6 0"/><circle cx="12" cy="17.6" r="1.3" fill="currentColor" stroke="none"/></svg><span class="ios-battery"><i></i></span></span></div>`;
}

/** Volatile text in the status bar: clock, island label AND its aria-label
 * (which embeds the same ETA text). If only these changed, the bar must be
 * patched in place — rebuilding it replays the island expand animation and
 * the whole black bar visibly refreshes every ETA minute. */
export function statusBarShape(html: string): string {
  return html
    .replace(/ios-clock">[^<]*</, 'ios-clock"><')
    .replace(/island-label">[^<]*</, 'island-label"><')
    .replace(/aria-label="[^"]*"/, 'aria-label=""');
}
export function statusBarText(html: string): { clock?: string; label?: string } {
  return {
    clock: html.match(/ios-clock">([^<]+)</)?.[1],
    label: html.match(/island-label">([^<]+)</)?.[1],
  };
}

const WEATHER_LABEL: Record<string, [string, string]> = {
  sunny: ['☀️', 'Clear'], cloudy: ['⛅', 'Cloudy'], rain: ['🌧️', 'Rain'], storm: ['⛈️', 'Storm'],
  fog: ['🌫️', 'Fog'], heat: ['🥵', 'Heatwave'], cold: ['🥶', 'Thand'],
};

/** Top two iOS smart widgets: weather/city + wallet/pulse. */
export function homeWidgetsHtml(state: WorldState, player: Actor): string {
  const weather = (state.townLife as any)?.weather || weatherForDay(Math.floor(state.minutes / 1440));
  const [emoji, label] = WEATHER_LABEL[weather.kind] || ['☀️', 'Clear'];
  const area = building(player.zone)?.name || 'Rajwada · Sarafa';
  const island = dynamicIslandActivity(state, player);
  const employed = !!player.job && player.job !== 'Unemployed';
  const pulse = island.kind !== 'idle' ? island.label : employed ? 'Shift ready' : 'Din shuru karo';
  const pulseApp = island.kind !== 'idle' ? island.app : employed ? 'work' : 'bank';
  return `<div class="ios-widgets">
    <div class="ios-widget widget-weather"><span class="widget-emoji" aria-hidden="true">${emoji}</span><strong>${Math.round(weather.tempC ?? 28)}°C · ${esc(label)}</strong><small>${esc(weekday(state.minutes))} · Day ${Math.floor(state.minutes / 1440) + 1}</small><small class="widget-area">📍 ${esc(area)}</small></div>
    <button type="button" class="ios-widget widget-wallet" data-action="app" data-app="${pulseApp}" aria-label="Wallet ${money(player.cash + player.bank)}"><small class="widget-eyebrow">WALLET</small><strong>${money(player.cash + player.bank)}</strong><small>Cash ${money(player.cash)} · Bank ${money(player.bank)}</small><small class="widget-pulse">${esc(pulse)}</small></button>
  </div>`;
}

export const DOCK_APPS = ['contacts', 'chats', 'map', 'mail'] as const;
