import type { Actor, Building, Point, Vehicle, WorldState } from '../shared/types';
import { TOWN, building } from '../shared/world';
import { activeTaxiRide, taxiDriverText, taxiOtpOptions, taxiQuote, taxiVehicleMatchesTier, TAXI_TIERS, type TaxiQuote, type TaxiRide, type TaxiTierId } from '../shared/taxis';
import { vehicleSpeed } from '../shared/movement';
import { taxiStats } from '../shared/taxi-stats';
import { weatherForDay } from '../shared/town-life';
import { monsoonTaxiSurge, MONSOON_SURGE } from '../shared/seasons';
import { closestOnRoad, findPath } from '../shared/pathfinding';
import { medicalJourney, medicalJourneyStatus } from './emergency-ui';
import { gigPanelHtml } from './gig-ui';

/**
 * INDORE TAXI — Rapido/Ola/Uber-style ride app.
 * Vector town map on top (real TOWN.roads/buildings, pickup/drop pins,
 * roaming cabs, road route), "Where to?" search + quick chips, a short
 * smart/recent destination list (never the old 45-row dump), selectable
 * bike/auto/mini/premier tiers, one Book CTA, then a live tracking card
 * with OTP badge, driver portrait/rating/plate and Cancel/Nudge.
 * All payments, boarding and routes stay server validated.
 */

export type TaxiTier = TaxiTierId;

/** Ephemeral Taxi app UI state: survives the ~900ms phone re-render, the
 *  same pattern as foodUiState. Search focus/caret are preserved by the
 *  phone's form-aware content replacement (form[data-form] + input[name]). */
export const taxiUiState: {
  searchQuery: string;
  destinationId: string;
  tier: TaxiTier;
  nudgedRideId: string;
  mapZoom: number;
  mapPanX: number;
  mapPanY: number;
  mapFollow: boolean;
  mapViewW: number;
  mapViewH: number;
  lastRideId: string;
  /** Last wrong OTP pick (`rideId:otp`) so it stays marked red on retry. */
  otpWrong: string;
} = { searchQuery: '', destinationId: '', tier: 'mini', nudgedRideId: '',
  mapZoom: 1, mapPanX: 0, mapPanY: 0, mapFollow: true, mapViewW: 58, mapViewH: 34, lastRideId: '', otpWrong: '' };
export function resetTaxiUiState() {
  Object.assign(taxiUiState, { searchQuery: '', destinationId: '', tier: 'mini', nudgedRideId: '',
    mapZoom: 1, mapPanX: 0, mapPanY: 0, mapFollow: true, lastRideId: '' });
  routeCache = { key: '', pts: [] };
}
/** Drag-pan the taxi map: content follows the finger on both axes. */
export function panTaxiMapByDrag(startPan: { x: number; y: number }, dxPx: number, dyPx: number,
  rect: { width: number; height: number }) {
  if (!rect.width || !rect.height) return;
  taxiUiState.mapPanX = startPan.x - dxPx * taxiUiState.mapViewW / rect.width;
  taxiUiState.mapPanY = startPan.y - dyPx * taxiUiState.mapViewH / rect.height;
  if (Math.hypot(dxPx, dyPx) > 5) taxiUiState.mapFollow = false;
}
export function zoomTaxiMap(factor: number) {
  taxiUiState.mapZoom = Math.max(1, Math.min(3.5, +(taxiUiState.mapZoom * factor).toFixed(3)));
  if (taxiUiState.mapZoom > 1) taxiUiState.mapFollow = false;
}
export function recenterTaxiMap() {
  Object.assign(taxiUiState, { mapZoom: 1, mapPanX: 0, mapPanY: 0, mapFollow: true });
}

/* Fare multipliers live in shared TAXI_TIERS (backend); the UI only adds
 * presentation. Fares shown come from taxiQuote(..., tier) itself, so the
 * card price is exactly what booking reserves. */
const TIERS: { id: TaxiTier; label: string; icon: string; blurb: string; etaDelta: number }[] = [
  { id: 'bike', label: TAXI_TIERS.bike.label, icon: '🛵', blurb: '1 rider · sabse fast', etaDelta: -1 },
  { id: 'auto', label: TAXI_TIERS.auto.label, icon: '🛺', blurb: '3 riders · budget', etaDelta: 0 },
  { id: 'mini', label: TAXI_TIERS.mini.label, icon: '🚕', blurb: '4 riders · AC cab', etaDelta: 1 },
  { id: 'premier', label: TAXI_TIERS.premier.label, icon: '🚙', blurb: 'Premium SUV · top rated', etaDelta: 2 },
];
const tierOf = (id: string) => TIERS.find(t => t.id === id) || TIERS[2];

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const money = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`;
const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};
/** Ride OTP: backend value when it sends one, else a stable 4-digit code
 *  derived from the ride id (same code on every re-render / reconnect). */
export const taxiOtp = (ride: TaxiRide): string => {
  const sent = (ride as TaxiRide & { otp?: string | number }).otp;
  if (sent !== undefined && sent !== '') return String(sent).padStart(4, '0').slice(-4);
  return String(1000 + hash(ride.id) % 9000);
};
const driverRating = (driver?: Actor): string => {
  const sent = (driver as (Actor & { rating?: number }) | undefined)?.rating;
  if (Number.isFinite(sent)) return Number(sent).toFixed(1);
  return driver ? (4.6 + hash(driver.id) % 5 / 10).toFixed(1) : '4.8';
};
const plateOf = (vehicle?: Vehicle, ride?: TaxiRide): string => {
  const sent = (vehicle as (Vehicle & { plate?: string }) | undefined)?.plate
    || (ride as (TaxiRide & { plate?: string }) | undefined)?.plate;
  if (sent) return sent;
  const n = Number(vehicle?.id.match(/(\d+)$/)?.[1]) || (vehicle ? hash(vehicle.id) % 90 + 10 : 0);
  return vehicle ? `MP 09 TX ${1000 + n}` : 'MP 09 TX ----';
};

const PLACE_ICON: Record<string, string> = {
  hospital: '🏥', cafe: '🍽️', rajwada: '🏛️', college: '🎓', school: '🏫', office: '💼',
  police: '🚓', bank: '🏦', garage: '🔧', petrol: '⛽', multiplex: '🎬', mandir: '🛕',
  masjid: '🕌', bar: '🍸', pub: '🍺', nightclub: '🪩', grocer: '🛒', pharmacy: '💊',
  tailor: '🧵', poha: '💎', sarafa: '✨', showroom: '🚗', community_aid: '🤝',
};
const placeIcon = (place: Building, player: Actor) =>
  place.id === player.home ? '🏠' : PLACE_ICON[place.id]
  || (place.kind === 'shop' ? '🛍️' : place.kind === 'home' || place.kind === 'playerhome' ? '🏠' : '📍');
const placeLabel = (place: Building, player: Actor) =>
  place.id === player.home ? `${place.name} · Home` : place.name;

const destinationsOf = (player: Actor): Building[] =>
  TOWN.buildings.filter(place => place.id === player.home || !['home', 'playerhome'].includes(place.kind));

/* Quote + route caches: the phone re-renders every ~900ms, and taxiQuote /
 * findPath run real pathfinding — never redo them for an unchanged ask. */
const quoteCache = new Map<string, TaxiQuote>();
function cachedQuote(state: WorldState, player: Actor, destinationId: string, tier: TaxiTier = 'mini'): TaxiQuote {
  const key = [player.id, player.zone, Math.round(player.x), Math.round(player.y), destinationId, tier,
    Math.floor(state.minutes / 1440), player.vehicle || '', player.ridingVehicleId || '',
    player.taskUntil ? 1 : 0, player.jailUntil > state.minutes ? 1 : 0,
    player.hospitalUntil > state.minutes ? 1 : 0, player.needs.health < 30 ? 1 : 0].join(':');
  const hit = quoteCache.get(key);
  if (hit) return hit;
  const quote = taxiQuote(state, player, destinationId, tier);
  if (quoteCache.size > 60) quoteCache.clear();
  quoteCache.set(key, quote);
  return quote;
}
let routeCache: { key: string; pts: Point[] } = { key: '', pts: [] };
function cachedRoute(from: Point, to: Point): Point[] {
  const key = `${Math.round(from.x)},${Math.round(from.y)}>${Math.round(to.x)},${Math.round(to.y)}`;
  if (routeCache.key === key) return routeCache.pts;
  let pts: Point[] = [];
  try {
    pts = findPath('town', closestOnRoad(from), closestOnRoad(to), undefined, true);
    if (pts.length < 2) pts = [from, to];
  } catch { pts = [from, to]; }
  routeCache = { key, pts };
  return pts;
}

const pickupPoint = (player: Actor): Point =>
  player.zone === 'town' ? { x: player.x, y: player.y }
    : building(player.zone)?.door || { x: player.x, y: player.y };
const pickupLabel = (player: Actor): string =>
  player.zone === 'town' ? 'Current location · Rajwada / Sarafa side'
    : `${building(player.zone)?.name || player.zone} gate`;

interface MapSpec {
  pickup: Point; drop?: Point; dropLabel?: string;
  routeFrom?: Point; routeTo?: Point;
  assignedVehicleId?: string; etaPill: string; pillTone?: 'live' | 'wait';
}
/** Google-Maps-style vector layer: real road centrelines + building
 *  footprints clipped to a viewport fitted around pickup/drop/cab. */
function taxiMap(state: WorldState, spec: MapSpec): string {
  const cabs = state.vehicles.filter(v => v.companyId === 'taxi' && v.zone === 'town');
  const assigned = cabs.find(v => v.id === spec.assignedVehicleId);
  const focus = [spec.pickup, ...(spec.drop ? [spec.drop] : []), ...(assigned ? [assigned] : [])];
  let minX = Math.min(...focus.map(p => p.x)), maxX = Math.max(...focus.map(p => p.x));
  let minY = Math.min(...focus.map(p => p.y)), maxY = Math.max(...focus.map(p => p.y));
  const pad = 13;
  minX -= pad; maxX += pad; minY -= pad; maxY += pad;
  // Keep a minimum span and the 340x190 aspect so pins never hug the edge.
  const aspect = 340 / 190;
  let w = Math.max(58, maxX - minX), h = Math.max(34, maxY - minY);
  if (w / h < aspect) w = h * aspect; else h = w / aspect;
  let cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  // User pan/zoom (drag, wheel, +/- buttons); recenter resets to the fit.
  w /= taxiUiState.mapZoom; h /= taxiUiState.mapZoom;
  if (!taxiUiState.mapFollow) { cx += taxiUiState.mapPanX; cy += taxiUiState.mapPanY; }
  taxiUiState.mapViewW = w; taxiUiState.mapViewH = h;
  minX = cx - w / 2; minY = cy - h / 2; maxX = minX + w; maxY = minY + h;
  const sx = (x: number) => (x - minX) / w * 340;
  const sy = (y: number) => (y - minY) / h * 190;
  const scale = 340 / w;
  const inView = (p: Point, m = 6) => p.x > minX - m && p.x < maxX + m && p.y > minY - m && p.y < maxY + m;

  const buildingsSvg = TOWN.buildings
    .filter(b => b.x + b.w > minX && b.x < maxX && b.y + b.h > minY && b.y < maxY)
    .map(b => `<rect x="${sx(b.x).toFixed(1)}" y="${sy(b.y).toFixed(1)}" width="${Math.max(3, b.w * scale).toFixed(1)}" height="${Math.max(3, b.h * scale).toFixed(1)}" rx="2" fill="${spec.drop && Math.hypot(b.door.x - spec.drop.x, b.door.y - spec.drop.y) < 3 ? '#f6d9a8' : '#dde3d2'}" stroke="#c3cbb4" stroke-width=".7"/>`)
    .join('');
  const roadsSvg = TOWN.roads.map(road => {
    if (!road.points.some(p => inView(p, 34))) return '';
    const d = road.points.map(p => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
    const width = Math.max(2.6, road.width * scale);
    return `<polyline points="${d}" fill="none" stroke="#cfc9b8" stroke-width="${(width + 1.6).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<polyline points="${d}" fill="none" stroke="#ffffff" stroke-width="${width.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<polyline points="${d}" fill="none" stroke="#f2c94c" stroke-width=".9" stroke-dasharray="5 5" opacity=".5"/>`;
  }).join('');
  const route = spec.routeFrom && spec.routeTo ? cachedRoute(spec.routeFrom, spec.routeTo) : [];
  const routeSvg = route.length > 1
    ? `<polyline points="${route.map(p => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')}" fill="none" stroke="#ffffff" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>`
      + `<polyline points="${route.map(p => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')}" fill="none" stroke="#1a73e8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`
    : '';
  const cabsSvg = cabs.filter(v => inView(v)).map(v => {
    const mine = v.id === spec.assignedVehicleId;
    return `<g class="${mine ? 'taxi-cab-mine' : ''}"><circle cx="${sx(v.x).toFixed(1)}" cy="${sy(v.y).toFixed(1)}" r="${mine ? 13 : 10}" fill="${mine ? '#f7b500' : '#ffffff'}" stroke="${mine ? '#8a6100' : '#d9a400'}" stroke-width="1.6"/>`
      + `<text x="${sx(v.x).toFixed(1)}" y="${(sy(v.y) + 4).toFixed(1)}" text-anchor="middle" font-size="${mine ? 13 : 11}">🚕</text></g>`;
  }).join('');
  const dropSvg = spec.drop ? (() => {
    const x = sx(spec.drop.x), y = sy(spec.drop.y);
    const label = (spec.dropLabel || '').slice(0, 22);
    const labelX = Math.min(332, Math.max(8, x));
    return `<path d="M${x.toFixed(1)} ${y.toFixed(1)} c-6-7-9-11-9-16 a9 9 0 1 1 18 0 c0 5-3 9-9 16Z" fill="#e23744" stroke="#ffffff" stroke-width="1.6"/>`
      + `<circle cx="${x.toFixed(1)}" cy="${(y - 16).toFixed(1)}" r="3.6" fill="#ffffff"/>`
      + (label ? `<text x="${labelX.toFixed(1)}" y="${Math.max(11, y - 30).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#263238" stroke="#eef3e6" stroke-width="3" paint-order="stroke">${esc(label)}</text>` : '');
  })() : '';
  const pickupSvg = `<circle cx="${sx(spec.pickup.x).toFixed(1)}" cy="${sy(spec.pickup.y).toFixed(1)}" r="11" fill="#1ba672" opacity=".28" class="taxi-pickup-pulse"/>`
    + `<circle cx="${sx(spec.pickup.x).toFixed(1)}" cy="${sy(spec.pickup.y).toFixed(1)}" r="6" fill="#1ba672" stroke="#ffffff" stroke-width="2.4"/>`;
  const free = cabs.filter(v => !v.driver).length;
  return `<div class="taxi-map-wrap" data-taxi-map-viewport>
    <svg class="taxi-map" viewBox="0 0 340 190" role="img" aria-label="Live taxi map of Indore town">
      <rect width="340" height="190" fill="#e8f0e0"/>${buildingsSvg}${roadsSvg}${routeSvg}${cabsSvg}${dropSvg}${pickupSvg}
    </svg>
    <span class="taxi-map-brand"><i class="taxi-live-dot"></i>INDORE <b>TAXI</b></span>
    <span class="taxi-map-cabs">${cabs.length} cabs live${free ? ` · ${free} free` : ''}</span>
    <span class="taxi-eta-pill ${spec.pillTone === 'wait' ? 'wait' : ''}">${esc(spec.etaPill)}</span>
    <span class="taxi-map-controls">
      <button type="button" data-action="taxi-map-zoom-in" aria-label="Zoom in">+</button>
      <button type="button" data-action="taxi-map-zoom-out" aria-label="Zoom out">−</button>
      <button type="button" class="taxi-map-recenter${taxiUiState.mapFollow ? ' following' : ''}" data-action="taxi-map-recenter" aria-label="Re-center taxi map" aria-pressed="${taxiUiState.mapFollow}">◎</button>
    </span>
  </div>`;
}

function renderTaxiStats(state: WorldState): string {
  const stats = taxiStats(state), t = stats.today;
  const max = Math.max(1, ...stats.last7Days.map(d => d.rides));
  const medals = ['🥇', '🥈', '🥉'];
  return `<section class="taxi-stats" data-taxi-stats aria-label="Taxi statistics today">
    <div class="taxi-stats-head"><h3>📊 Aaj ki taxi report</h3><span>Day ${t.day + 1}</span></div>
    <div class="taxi-stat-grid">
      <div><strong data-taxi-passengers>${t.passengers}</strong><small>logon ne taxi li</small></div>
      <div><strong data-taxi-rides>${t.rides}</strong><small>rides complete</small></div>
      <div><strong>${money(t.earnings)}</strong><small>kamai</small></div>
      <div><strong>${money(t.avgFare)}</strong><small>avg fare</small></div>
      <div><strong>${t.avgWait} min</strong><small>avg wait</small></div>
      <div><strong data-taxi-cancelled>${t.cancelled}</strong><small>cancelled</small></div>
    </div>
    ${stats.cancelReasons.length ? `<p class="taxi-muted">Cancel wajah: ${stats.cancelReasons.map(r => `${esc(r.reason)} ×${r.count}`).join(' · ')}</p>` : ''}
    <h4>Driver leaderboard (aaj)</h4>
    ${stats.drivers.length ? stats.drivers.slice(0, 5).map((d, i) => `<p class="taxi-row"><span>${medals[i] || `${i + 1}.`} ${esc(d.name)}</span><b>${d.rides} rides · ${money(d.earnings)}</b></p>`).join('') : '<p class="taxi-muted">Aaj abhi koi ride complete nahi hui.</p>'}
    <h4>Pichhle 7 din</h4>
    <div class="taxi-chart" role="img" aria-label="Last 7 days taxi rides">${stats.last7Days.map(d => `<div class="taxi-bar"><i style="height:${Math.max(4, Math.round(d.rides / max * 100))}%"></i><b>${d.rides}</b><small>D${d.day + 1}</small></div>`).join('')}</div>
    <h4>Live taxis ${stats.queued ? `· ${stats.queued} queue me` : ''}</h4>
    ${stats.live.length ? stats.live.map(l => `<p class="taxi-row"><span>🚕 ${esc(l.vehicle)} · ${esc(l.driver)}</span><b>${esc(l.stage)}</b></p><p class="taxi-muted taxi-live-sub">${esc(l.passenger)} → ${esc(building(l.destinationId)?.name || l.destinationId)}</p>`).join('') : '<p class="taxi-muted">Abhi koi taxi ride chal nahi rahi.</p>'}
  </section>`;
}

/** Top 4-5 destinations only: search matches, else recent rides first,
 *  then time-of-day smart picks. Never the full building list. */
function suggestedDestinations(state: WorldState, player: Actor): { place: Building; tag: string }[] {
  const all = destinationsOf(player).filter(place => place.id !== player.zone);
  const query = taxiUiState.searchQuery.trim().toLowerCase();
  if (query) {
    return all
      .map(place => {
        const name = place.name.toLowerCase();
        const score = name.startsWith(query) ? 0 : name.includes(query) ? 1
          : place.id.includes(query) || place.kind.includes(query) ? 2 : 9;
        return { place, score };
      })
      .filter(row => row.score < 9)
      .sort((a, b) => a.score - b.score || a.place.name.localeCompare(b.place.name))
      .slice(0, 5)
      .map(row => ({ place: row.place, tag: 'Search result' }));
  }
  const picked = new Map<string, string>();
  const recent = [...(state.taxiRides || [])]
    .filter(ride => ride.passengerId === player.id)
    .sort((a, b) => b.bookedAt - a.bookedAt);
  for (const ride of recent) if (!picked.has(ride.destinationId)) picked.set(ride.destinationId, 'Recent ride');
  const hour = Math.floor(((state.minutes % 1440) + 1440) % 1440 / 60);
  const smart = hour < 10 ? [player.workplace, 'office', 'college', 'cafe']
    : hour < 17 ? ['cafe', 'rajwada', 'poha', 'hospital']
    : hour < 22 ? ['cafe', 'rajwada', 'multiplex', player.home]
    : [player.home, 'cafe', 'rajwada'];
  for (const id of [...smart, player.home, 'cafe', 'rajwada', 'hospital', 'college', 'office'])
    if (id && !picked.has(id)) picked.set(id, 'Smart pick');
  return [...picked]
    .map(([id, tag]) => ({ place: all.find(place => place.id === id), tag }))
    .filter((row): row is { place: Building; tag: string } => !!row.place)
    .slice(0, 5);
}

function nearestCabEta(state: WorldState, from: Point, tier: TaxiTierId): number | undefined {
  // Only vehicles of this tier's kind count (Bike = motorcycle, Auto =
  // auto-rickshaw...), at that vehicle's real speed, uncapped: the old
  // any-cab estimate capped at 15 min hid an 88-minute pickup.
  const cabs = state.vehicles.filter(v => v.companyId === 'taxi' && v.zone === 'town' && taxiVehicleMatchesTier(v, tier));
  if (!cabs.length) return undefined;
  const free = cabs.filter(v => !v.driver);
  const pool = free.length ? free : cabs;
  return Math.max(1, Math.ceil(Math.min(...pool.map(v =>
    Math.hypot(v.x - from.x, v.y - from.y) / (vehicleSpeed(v.kind) * .8)))));
}

function trackingCard(state: WorldState, player: Actor, ride: TaxiRide, unavailable: boolean): string {
  const driver = state.npcs[ride.driverId || ''];
  const vehicle = state.vehicles.find(v => v.id === ride.vehicleId);
  const onboard = ride.boardedAt !== undefined;
  const statuses: Record<TaxiRide['stage'], string> = {
    queued: 'Waiting for a free taxi and a rested driver',
    collecting_driver: 'Your driver is walking to the taxi',
    to_pickup: 'Your taxi is driving to the pickup bay',
    waiting_pickup: taxiDriverText(driver, 'Taxi aa gayi hai. Driver OTP pooch raha/rahi hai — sahi wala chuno, phir ride shuru hogi.'),
    to_destination: ride.stopRequested ? 'Your driver is finding a safe place to stop' : 'You are on the way',
    dropping_off: 'Parking safely for drop-off',
    completed: 'Arrived', cancelled: 'Cancelled', failed: 'Trip ended',
  };
  const eta = Math.max(0, Math.ceil(ride.deadline - state.minutes));
  const arrivalEta = ride.etaMinutes ?? eta;
  const canBoard = !unavailable && (ride.stage === 'waiting_pickup' || ride.stage === 'to_pickup') && !!vehicle
    && ((player.zone === 'town' && (Math.hypot(player.x - vehicle.x, player.y - vehicle.y) <= 8
      || Math.hypot(player.x - ride.pickup.x, player.y - ride.pickup.y) <= 8)) || player.zone === ride.pickup.buildingId)
    && !player.vehicle && player.needs.health >= 30 && player.jailUntil <= state.minutes && player.hospitalUntil <= state.minutes;
  const drop = building(ride.destinationId);
  const rideTier = tierOf(String((ride as TaxiRide & { tier?: string }).tier || taxiUiState.tier));
  const steps = ['Booked', 'Driver assigned', 'Arriving', 'On trip'];
  const stepIndex = ride.stage === 'queued' ? 0
    : ride.stage === 'collecting_driver' ? 1
    : ride.stage === 'to_pickup' || ride.stage === 'waiting_pickup' ? 2 : 3;
  const nudged = taxiUiState.nudgedRideId === ride.id;
  const map = taxiMap(state, {
    pickup: ride.pickup,
    drop: ride.dropoff,
    dropLabel: drop?.name || ride.destinationId,
    routeFrom: onboard ? (vehicle || ride.pickup) : (vehicle || ride.pickup),
    routeTo: onboard ? ride.dropoff : ride.pickup,
    assignedVehicleId: ride.vehicleId,
    etaPill: ride.stage === 'waiting_pickup' ? '🚕 Taxi aa gayi · pickup bay'
      : onboard ? `~${Math.max(1, arrivalEta)} min me drop`
      : `Driver ~${Math.max(1, arrivalEta)} min door`,
    pillTone: ride.stage === 'queued' ? 'wait' : 'live',
  });
  return `<div class="taxi-app">${map}
  <section class="taxi-sheet taxi-tracking" data-taxi-ride="${esc(ride.id)}" aria-label="Your taxi">
    <div class="taxi-track-head">
      <div><h3>${onboard ? 'Trip chal rahi hai' : taxiDriverText(driver, 'Driver aa raha/rahi hai')}</h3>
      <p role="status" data-taxi-status>${statuses[ride.stage]}</p></div>
      ${onboard ? '' : `<span class="taxi-otp" data-taxi-otp title="Boarding par driver ko ye OTP batao"><small>OTP</small><b>${taxiOtp(ride)}</b></span>`}
    </div>
    <ol class="taxi-steps">${steps.map((label, i) =>
      `<li class="${i <= stepIndex ? 'done' : ''}"><i></i><span>${label}</span></li>`).join('')}</ol>
    <div class="taxi-route-line">
      <span class="taxi-dot pickup"></span><p><small>Pickup bay</small><strong>${esc(building(ride.pickup.buildingId || '')?.name || 'Marked pickup bay')}</strong></p>
      <span class="taxi-dot drop"></span><p><small>Drop</small><strong>${esc(drop?.name || ride.destinationId)}</strong></p>
      <span class="taxi-fare-chip">${rideTier.icon} ${rideTier.label} · ${money(ride.fare)} reserved</span>
    </div>
    <div class="taxi-driver-row">
      <span class="taxi-driver-portrait" role="img" aria-label="${esc(driver?.name || 'Your driver')}">
        <span aria-hidden="true">${esc((driver?.name || 'D').trim().charAt(0).toUpperCase())}</span>
        ${driver ? `<img data-actor-portrait="${esc(driver.id)}" alt="" hidden>` : ''}
      </span>
      <div class="taxi-driver-main">
        <strong>${esc(driver?.name || 'Driver assign ho raha hai')}</strong>
        <small>${driver ? `${driverRating(driver)} ★ · Taxi driver` : 'Free cab milte hi driver assign hoga'}</small>
      </div>
      <span class="taxi-plate" data-taxi-plate>${esc(plateOf(vehicle, ride))}<small>${esc(vehicle?.name || 'City taxi')}</small></span>
    </div>
    ${onboard
      ? `<p class="taxi-muted">Your driver handles the journey. The car stops safely before you get out.</p>
         <div class="taxi-actions">${ride.stopRequested ? '' : `<button type="button" class="taxi-btn ghost" data-action="taxi-stop" ${unavailable ? 'disabled' : ''}>Request a safe stop</button>`}
         <button type="button" class="taxi-btn ghost" data-action="taxi-nudge" ${unavailable || nudged ? 'disabled' : ''}>${nudged ? '✓ Nudged' : '📣 Nudge driver'}</button></div>`
      : `<p class="taxi-muted">${ride.stage === 'waiting_pickup'
          ? (canBoard
            ? `${esc(driver?.name || 'Driver')}: "OTP batao, phir chalte hain." Neeche 4 options me se apna OTP (${taxiOtp(ride)}) chuno.`
            : taxiDriverText(driver, `Taxi pickup bay par khadi hai (${eta} game min wait karegi). Paas jao — driver OTP poochega/poochegi, phir yahi 4 options aayenge.`))
          : `Taxi arriving in about ${arrivalEta} game minutes. Walk to the pickup marker; your car will stop in a safe bay. Cancellation before boarding returns your full fare.`}</p>
         <div class="taxi-actions">
           <button type="button" class="taxi-btn ghost" data-action="taxi-pickup-waypoint">📍 Show pickup bay</button>
           <button type="button" class="taxi-btn ghost" data-action="taxi-nudge" ${unavailable || nudged ? 'disabled' : ''}>${nudged ? '✓ Nudged' : '📣 Nudge driver'}</button>
         </div>
         ${ride.stage === 'waiting_pickup' ? `<div class="taxi-otp-ask" data-taxi-otp-ask>
           <p>🚕 <strong>${esc(driver?.name || 'Driver')}</strong> ${taxiDriverText(driver, 'OTP pooch raha/rahi hai')} — apna OTP chuno:</p>
           <div class="taxi-otp-options" role="group" aria-label="Choose your OTP">
             ${taxiOtpOptions(ride).map(option => `<button type="button" class="taxi-otp-option${taxiUiState.otpWrong === `${ride.id}:${option}` ? ' wrong' : ''}"
               data-action="taxi-otp" data-otp="${option}" data-taxi-otp-option="${option}" ${canBoard ? '' : 'disabled'}>${option}</button>`).join('')}
           </div>
           ${taxiUiState.otpWrong.startsWith(`${ride.id}:`) ? `<p class="taxi-otp-retry" role="status">${taxiDriverText(driver, '❌ Wrong OTP — driver wait kar raha/rahi hai, sahi wala dobara chuno.')}</p>` : ''}
         </div>` : ''}
         <button type="button" class="taxi-btn danger" data-action="taxi-cancel" ${unavailable ? 'disabled' : ''}>Cancel taxi · full refund</button>`}
  </section>${renderTaxiStats(state)}</div>`;
}

function bookingSheet(state: WorldState, player: Actor, unavailable: boolean, connected: boolean): string {
  const suggestions = suggestedDestinations(state, player);
  const all = destinationsOf(player);
  // Selected destination persists across re-renders; fall back to Home
  // (or the top suggestion when already home) on first open.
  let selected = all.find(place => place.id === taxiUiState.destinationId && place.id !== player.zone)
    || all.find(place => place.id === player.home && place.id !== player.zone)
    || suggestions[0]?.place
    || all.find(place => place.id !== player.zone);
  if (selected) taxiUiState.destinationId = selected.id;
  const tier = tierOf(taxiUiState.tier);
  const quote = selected ? cachedQuote(state, player, selected.id, tier.id) : undefined;
  const fare = quote?.ready ? quote.fare : 0;
  const affordable = !!quote?.ready && player.cash + player.bank >= fare;
  const pickup = pickupPoint(player);
  const cabEta = nearestCabEta(state, pickup, tier.id);
  const last = (state.taxiRides || [])
    .filter(item => item.passengerId === player.id && !activeTaxiRide(item) && item.stage !== 'completed')
    .sort((a, b) => b.stageAt - a.stageAt)[0];
  const lastOutcome = last && state.minutes - last.stageAt < 240
    ? `<p class="taxi-outcome" role="status" data-taxi-outcome>${esc(last.failure || 'Your last taxi booking ended.')}${last.refundedAt !== undefined ? ` ${money(last.fare)} refunded.` : ''}</p>` : '';
  const chips: { id: string; label: string; icon: string }[] = [
    { id: player.home, label: 'Home', icon: '🏠' },
    { id: player.workplace, label: 'Work', icon: '💼' },
    { id: 'hospital', label: 'Hospital', icon: '🏥' },
    { id: 'rajwada', label: 'Rajwada', icon: '🏛️' },
    { id: 'cafe', label: 'Aangan', icon: '🍽️' },
    { id: 'college', label: 'College', icon: '🎓' },
  ].filter((chip, i, rows) => chip.id && building(chip.id) && chip.id !== player.zone
    && rows.findIndex(row => row.id === chip.id) === i);
  const map = taxiMap(state, {
    pickup,
    drop: selected?.door,
    dropLabel: selected?.name,
    routeFrom: pickup,
    routeTo: selected?.door,
    etaPill: cabEta ? `🚕 Cab ~${cabEta} min door` : 'Cabs busy · queue lagegi',
    pillTone: cabEta ? 'live' : 'wait',
  });
  const wx = weatherForDay(Math.floor(state.minutes / 1440));
  const surge = wx.kind === 'rain'
    ? `<p class="taxi-problem" role="status" data-taxi-surge>🌧️ Monsoon Surge x1.35 — baarish me Mini/Premier cab demand zyada hai, fare me surge shamil hai. Bike/Auto par surge nahi.</p>`
    : wx.taxiFareMultiplier > 1
    ? `<p class="taxi-problem" role="status" data-taxi-surge>Surge pricing x${wx.taxiFareMultiplier} — demand zyada hai, fare me surge shamil hai.</p>` : '';
  const problem = !connected ? 'Reconnect to book a taxi.'
    : state.speed <= 0 ? 'Resume the town to book a taxi.'
    : unavailable ? 'Abhi taxi book nahi ho sakti — pehle recover / current task finish karo.'
    : quote && !quote.ready ? quote.reason
    : quote?.ready && !affordable ? `${tier.label} fare ${money(fare)} hai — cash + bank kam hai.`
    : '';
  return `<div class="taxi-app">${map}
  <section class="taxi-sheet" aria-label="Book a taxi" data-taxi-booking>
    <h3 class="taxi-sheet-title">Kahan jaana hai?</h3>
    ${lastOutcome}
    <div class="taxi-where">
      <span class="taxi-dot pickup"></span>
      <p class="taxi-from"><small>Pickup</small><strong>${esc(pickupLabel(player))}</strong></p>
      <span class="taxi-where-line"></span>
      <span class="taxi-dot drop"></span>
      <form class="taxi-search" data-form="taxi-search" role="search">
        <input name="query" type="search" value="${esc(taxiUiState.searchQuery)}"
          placeholder="Where to? Hospital, Aangan, Rajwada…" aria-label="Search destination"
          autocomplete="off" data-input="taxi-search">
        ${taxiUiState.searchQuery ? '<button type="button" data-action="taxi-clear-search" aria-label="Clear search">✕</button>' : ''}
      </form>
    </div>
    <div class="taxi-chips" role="group" aria-label="Quick destinations">${chips.map(chip =>
      `<button type="button" data-action="taxi-dest" data-destination-id="${esc(chip.id)}"
        class="${selected?.id === chip.id ? 'active' : ''}" aria-pressed="${selected?.id === chip.id}">${chip.icon} ${chip.label}</button>`).join('')}</div>
    <div class="taxi-suggestions" role="listbox" aria-label="Suggested destinations">
      ${suggestions.length ? suggestions.map(({ place, tag }) => {
        const rowQuote = cachedQuote(state, player, place.id, tier.id);
        const active = selected?.id === place.id;
        return `<button type="button" role="option" aria-selected="${active}"
          class="taxi-suggestion ${active ? 'active' : ''}" data-action="taxi-dest"
          data-destination-id="${esc(place.id)}" data-taxi-suggestion="${esc(place.id)}">
          <span class="taxi-suggestion-icon" aria-hidden="true">${placeIcon(place, player)}</span>
          <span class="taxi-suggestion-main"><strong>${esc(placeLabel(place, player))}</strong>
          <small>${esc(tag)}${rowQuote.ready ? ` · ${Math.ceil(rowQuote.distance)} road steps` : ` · ${esc(rowQuote.reason)}`}</small></span>
          <span class="taxi-suggestion-fare">${rowQuote.ready ? money(rowQuote.fare) : '—'}</span>
        </button>`;
      }).join('') : '<p class="taxi-muted">Is search me koi jagah nahi mili — naam dobara try karo.</p>'}
    </div>
    <div class="taxi-tiers" role="radiogroup" aria-label="Choose ride type">${TIERS.map(option => {
      const optionQuote = selected ? cachedQuote(state, player, selected.id, option.id) : undefined;
      const optionFare = optionQuote?.ready ? optionQuote.fare : 0;
      const optionEta = nearestCabEta(state, pickup, option.id);
      const active = tier.id === option.id;
      return `<button type="button" role="radio" aria-checked="${active}"
        class="taxi-tier ${active ? 'active' : ''}" data-action="taxi-tier" data-tier="${option.id}">
        <span class="taxi-tier-icon" aria-hidden="true">${option.icon}</span>
        <span class="taxi-tier-main"><strong>${option.label}</strong><small>${option.blurb}</small></span>
        <span class="taxi-tier-meta"><b>${optionQuote?.ready ? money(optionFare) : '—'}</b><small>${optionEta ? `~${optionEta} min` : 'ETA —'}</small></span>
      </button>`;
    }).join('')}</div>
    ${surge}
    ${problem ? `<p class="taxi-problem" role="status">${esc(problem)}</p>` : ''}
    <div data-taxi-destination="${esc(selected?.id || '')}">
      <button type="button" class="taxi-book-cta" data-action="book-taxi"
        data-destination-id="${esc(selected?.id || '')}" data-tier="${tier.id}"
        ${selected && affordable && !unavailable ? '' : 'disabled'}
        aria-label="Book ${tier.label} taxi to ${esc(selected?.name || 'destination')}">
        Book ${tier.label}${selected ? ` to ${esc(placeLabel(selected, player))}` : ''}${quote?.ready ? ` · ${money(fare)}` : ''}
      </button>
    </div>
    <p class="taxi-muted">Fare cash, phir bank se reserve hota hai. Boarding se pehle cancel = full refund, missed pickup par bhi auto-refund. ${money(25)} base + ${money(3)} per started 10 road steps (Mini); Bike/Auto saste, Premier premium — card par jo fare hai wahi reserve hoga.</p>
  </section>${renderTaxiStats(state)}</div>`;
}

/** Taxi app owns the controls; all payments, boarding and routes are server validated. */
export function renderTaxi(state: WorldState, player: Actor, connected = true): string {
  const medical = medicalJourney(state, player);
  if (medical || player.medicalIncidentId) {
    const medic = state.npcs[medical?.responderId || ''];
    const ambulance = state.vehicles.find(vehicle => vehicle.id === medical?.vehicleId);
    const hospital = building('hospital');
    const map = taxiMap(state, {
      pickup: ambulance && ambulance.zone === 'town' ? ambulance : pickupPoint(player),
      drop: hospital?.door,
      dropLabel: hospital?.name,
      routeFrom: ambulance && ambulance.zone === 'town' ? ambulance : pickupPoint(player),
      routeTo: hospital?.door,
      assignedVehicleId: medical?.vehicleId,
      etaPill: '🚑 Ambulance on the way',
    });
    return `<div class="taxi-app">${map}
    <section class="taxi-sheet taxi-tracking" data-medical-journey aria-label="Your ambulance">
      <div class="taxi-track-head"><div><h3>🚑 Your ambulance</h3>
      <p role="status" data-medical-status>${esc(medical ? medicalJourneyStatus(medical) : 'Medical assistance is in progress')}</p></div></div>
      <p>${esc(hospital?.name || 'Hospital')}${medic ? `<br><small>Medic: ${esc(medic.name)}</small>` : ''}${ambulance ? `<br><small>${esc(ambulance.name)} · ${esc(plateOf(ambulance))}</small>` : ''}</p>
      <p class="taxi-muted">The medic handles pickup, the ambulance journey and admission for treatment.</p>
      ${!connected ? '<p role="status">Reconnecting to your medical crew…</p>' : state.speed <= 0 ? '<p role="status">Resume the town to continue medical transport.</p>' : ''}
    </section></div>`;
  }
  const unavailable = !connected || player.online === false || state.speed <= 0
    || (player.intoxication?.blackoutUntil || 0) > state.minutes;
  const ride = state.taxiRides?.find(item => item.passengerId === player.id && activeTaxiRide(item));
  // Ride cleared/changed: drop the stale route + pan/zoom so the booking
  // map re-fits around the player instead of the finished trip.
  if ((ride?.id || '') !== taxiUiState.lastRideId) {
    taxiUiState.lastRideId = ride?.id || '';
    routeCache = { key: '', pts: [] };
    recenterTaxiMap();
  }
  if (ride) return trackingCard(state, player, ride, unavailable);
  const sheet=bookingSheet(state, player, unavailable, connected); return sheet.slice(0,sheet.lastIndexOf('</div>')) + gigPanelHtml(state, player, 'taxi') + '</div>';
}
