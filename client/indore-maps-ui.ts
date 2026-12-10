import type { Actor, Building, Point, WorldState } from '../shared/types';
import { TOWN } from '../shared/world';
import { resolveWaypoint, townNavigationView, townPoint, type Waypoint } from './navigation';
import { SECRET_ENTRANCE } from '../shared/underworld';
import { venueHours, venueOpen } from '../shared/nightlife';

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export type MapCategory = 'all' | 'food' | 'civic' | 'shops' | 'homes';
export const MAP_CATEGORIES: { id: MapCategory; label: string; icon: string }[] = [
  { id: 'all', label: 'All', icon: '◎' },
  { id: 'food', label: 'Food & Chai', icon: '☕' },
  { id: 'civic', label: 'Civic & Work', icon: '🏛' },
  { id: 'shops', label: 'Shops & Auto', icon: '🛍' },
  { id: 'homes', label: 'Homes', icon: '⌂' },
];

/** Ephemeral Indore Maps UI state: survives the ~900ms phone re-render. */
export const indoreMapsState = {
  query: '',
  category: 'all' as MapCategory,
  selectedId: '',
  zoom: 1,
  panX: TOWN.width / 2,
  panY: TOWN.height / 2,
  sheetExpanded: false,
  centred: false,
  followPlayer: true,
};
export function resetIndoreMapsState() {
  Object.assign(indoreMapsState, { query: '', category: 'all', selectedId: '', zoom: 1, panX: TOWN.width / 2, panY: TOWN.height / 2, sheetExpanded: false, centred: false, followPlayer: true });
}


export const MAP_DRAG_THRESHOLD_PX = 6;
export const isMapDrag = (dx:number,dy:number) => Math.hypot(dx,dy) > MAP_DRAG_THRESHOLD_PX;
export function clampMapPan(state:{panX:number;panY:number;zoom:number}) {
  const viewW=TOWN.width/state.zoom,viewH=TOWN.height/state.zoom;
  state.panX=Math.max(viewW/2,Math.min(TOWN.width-viewW/2,state.panX));
  state.panY=Math.max(viewH/2,Math.min(TOWN.height-viewH/2,state.panY));
  return state;
}
/** Drag pan: content follows the finger, correct on both axes despite
 *  the SVG slice aspect. Any real drag turns followPlayer off. */
export function panMapByDrag(state:typeof indoreMapsState,startPan:{x:number;y:number},dxPx:number,dyPx:number,rect:{width:number;height:number}) {
  if(!rect.width||!rect.height)return state;
  const scale=Math.max((TOWN.width/state.zoom)/rect.width,(TOWN.height/state.zoom)/rect.height);
  state.panX=startPan.x-dxPx*scale;state.panY=startPan.y-dyPx*scale;
  if(isMapDrag(dxPx,dyPx))state.followPlayer=false;
  return clampMapPan(state);
}
/** Wheel zoom around the cursor anchor (fractions of the viewport). */
export function zoomMapAt(state:typeof indoreMapsState,factor:number,anchor={x:.5,y:.5}) {
  const oldZoom=state.zoom,newZoom=Math.max(1,Math.min(3.5,+(oldZoom*factor).toFixed(3)));
  if(newZoom===oldZoom)return state;
  const viewW=TOWN.width/oldZoom,viewH=TOWN.height/oldZoom;
  const anchorWorld={x:state.panX+(anchor.x-.5)*viewW,y:state.panY+(anchor.y-.5)*viewH};
  state.zoom=newZoom;
  state.panX=anchorWorld.x-(anchor.x-.5)*(TOWN.width/newZoom);
  state.panY=anchorWorld.y-(anchor.y-.5)*(TOWN.height/newZoom);
  return clampMapPan(state);
}
export function followMapPlayer(state:typeof indoreMapsState,marker:Point) {
  if(state.followPlayer){state.panX=marker.x;state.panY=marker.y;clampMapPan(state);}
  return state;
}

const FOOD_IDS = new Set(['cafe', 'poha', 'sarafa', 'bar', 'pub', 'nightclub']);
const CIVIC_IDS = new Set(['multiplex','school','college','office', 'bank', 'police', 'hospital', 'firestation', 'election_bhavan', 'community_aid', 'mayor_house', 'utility', 'cleaner', 'road_depot', 'mandir', 'masjid']);
const SHOP_IDS = new Set(['grocer', 'showroom', 'garage', 'pharmacy', 'tailor', 'gunshop', 'petrol']);
export function mapCategoryOf(b: Building, player?: Actor): MapCategory {
  if (b.id === player?.home || b.kind === 'home' || b.kind === 'playerhome') return 'homes';
  if (FOOD_IDS.has(b.id) || ['cafe', 'poha', 'sarafa', 'bar', 'pub', 'nightlife'].includes(b.kind)) return 'food';
  if (CIVIC_IDS.has(b.id) || ['office', 'bank', 'police', 'hospital', 'firestation', 'election', 'aid', 'mayor_house'].includes(b.kind)) return 'civic';
  if (SHOP_IDS.has(b.id) || ['grocer', 'showroom', 'garage', 'pharmacy', 'tailor', 'gunshop', 'shop'].includes(b.kind)) return 'shops';
  return 'civic';
}
export const mapAreaOf = (b: Building) => b.y + b.h / 2 < 54 ? 'Rajwada' : 'Sarafa';
export const mapDistrictOf = (b: Building) => b.x>=160 ? 'Education & Multiplex · East Indore' : mapAreaOf(b) === 'Rajwada' ? 'Rajwada · North Indore' : 'Sarafa · South Indore';

export function filterMapPlaces(buildings: Building[], query: string, category: MapCategory, player?: Actor): Building[] {
  const q = query.trim().toLowerCase();
  return buildings.filter(b => {
    if (category !== 'all' && mapCategoryOf(b, player) !== category) return false;
    if (!q) return true;
    return b.name.toLowerCase().includes(q) || b.kind.replaceAll('_', ' ').includes(q)
      || mapAreaOf(b).toLowerCase().includes(q) || mapCategoryOf(b, player).includes(q);
  });
}

const MAJOR = new Set(['multiplex','school','college','rajwada', 'hospital', 'office', 'police', 'bank', 'cafe', 'sarafa', 'election_bhavan', 'mayor_house', 'community_aid', 'showroom', 'garage']);
export interface MapLabel { id: string; name: string; x: number; y: number; w: number; h: number }
/** Zoom-aware label decluttering with collision boxes: labels never overlap. */
export function declutterMapLabels(buildings: Building[], opts: {
  zoom: number; query?: string; category?: MapCategory; homeId?: string; selectedId?: string; waypointId?: string; player?: Actor;
}): MapLabel[] {
  const searching = !!(opts.query || '').trim();
  const filtered = filterMapPlaces(buildings, opts.query || '', opts.category || 'all', opts.player);
  const filteredIds = new Set(filtered.map(b => b.id));
  const fontSize = 3.4 / Math.max(1, opts.zoom * 0.85);
  const priority = (b: Building) =>
    b.id === opts.selectedId ? 0 : b.id === opts.waypointId ? 1 : b.id === opts.homeId ? 2
    : MAJOR.has(b.id) ? 3 : searching || opts.category !== 'all' ? 4 : 5;
  const candidates = buildings.filter(b => {
    if (b.id === opts.selectedId || b.id === opts.waypointId || b.id === opts.homeId) return true;
    if (searching) return filteredIds.has(b.id);
    if (opts.category && opts.category !== 'all') return filteredIds.has(b.id) && (MAJOR.has(b.id) || opts.zoom >= 1.6);
    if (opts.zoom >= 1.6) return true;
    return MAJOR.has(b.id);
  }).sort((a, b) => priority(a) - priority(b));
  const placed: MapLabel[] = [];
  for (const b of candidates) {
    const name = b.name.replace(/ · For Sale$/, '');
    const w = Math.max(8, name.length * fontSize * 0.58), h = fontSize * 1.5;
    const x = b.x + b.w / 2 - w / 2, y = b.y + b.h + 0.6;
    const collides = placed.some(l => x < l.x + l.w + 0.8 && x + w + 0.8 > l.x && y < l.y + l.h + 0.5 && y + h + 0.5 > l.y);
    if (!collides) placed.push({ id: b.id, name, x, y, w, h });
  }
  return placed;
}

export function placeOpenStatus(b: Building, minutes: number, player?: Actor): { open: boolean; label: string } {
  const minute = ((minutes % 1440) + 1440) % 1440;
  if (b.id === player?.home || b.kind === 'home' || b.kind === 'playerhome') return { open: true, label: 'Home · always open to you' };
  if (['hospital', 'police', 'firestation'].includes(b.id)) return { open: true, label: 'Open 24 hours' };
  if (venueHours(b.id)) return venueOpen(b.id, minutes)
    ? { open: true, label: `Open now · ${venueHours(b.id)}` }
    : { open: false, label: `Closed · opens ${venueHours(b.id)}` };
  const open = minute >= 360 && minute < 1320;
  return open ? { open: true, label: 'Open now · 06:00–22:00' } : { open: false, label: 'Closed · opens 06:00' };
}

const categoryTag = (b: Building, player: Actor) =>
  b.id === player.home ? 'Your home' : MAP_CATEGORIES.find(c => c.id === mapCategoryOf(b, player))!.label;
const buildingFill = (b: Building, player: Actor) =>
  b.id === player.home ? '#f6c9a8' : b.id === 'rajwada' || b.id === 'sarafa' ? '#b7dfae'
  : mapCategoryOf(b, player) === 'food' ? '#f7ddba' : mapCategoryOf(b, player) === 'shops' ? '#f3e3b3'
  : mapCategoryOf(b, player) === 'homes' ? '#e8ddcb' : '#d7e3f4';
const facingAngle = (facing: string) => ({ north: -90, up: -90, south: 90, down: 90, west: 180, left: 180, east: 0, right: 0 } as Record<string, number>)[facing] ?? 90;

export function indoreMapsHtml(state: WorldState, player: Actor, activeWaypoint?: Waypoint): string {
  const ui = indoreMapsState;
  const marker = townPoint(player) || { x: TOWN.width / 2, y: TOWN.height / 2 };
  if (!ui.centred) { ui.panX = marker.x; ui.panY = marker.y; ui.centred = true; }
  followMapPlayer(ui, marker);
  const waypoint = resolveWaypoint(activeWaypoint, state, player);
  const target = waypoint && townPoint(waypoint);
  const nav = waypoint ? townNavigationView(state, player, waypoint) : undefined;
  const route = nav?.route || [];
  const viewW = TOWN.width / ui.zoom, viewH = TOWN.height / ui.zoom;
  const vx = Math.max(0, Math.min(TOWN.width - viewW, ui.panX - viewW / 2));
  const vy = Math.max(0, Math.min(TOWN.height - viewH, ui.panY - viewH / 2));
  const filtered = filterMapPlaces(TOWN.buildings, ui.query, ui.category, player);
  const filteredIds = new Set(filtered.map(b => b.id));
  const labels = declutterMapLabels(TOWN.buildings, {
    zoom: ui.zoom, query: ui.query, category: ui.category,
    homeId: player.home, selectedId: ui.selectedId, waypointId: waypoint?.buildingId, player,
  });
  const fontSize = 3.4 / Math.max(1, ui.zoom * 0.85);
  const roads = TOWN.roads.map(r => {
    const pts = r.points.map(pt => `${pt.x},${pt.y}`).join(' ');
    return `<polyline points="${pts}" fill="none" stroke="#ffffff" stroke-width="${r.width + 0.9}" stroke-linejoin="round" stroke-linecap="round"/><polyline points="${pts}" fill="none" stroke="${r.width >= 6 ? '#f7c873' : '#eef1f4'}" stroke-width="${r.width}" stroke-linejoin="round" stroke-linecap="round"/>`;
  }).join('');
  const parks = TOWN.buildings.filter(b => b.id === 'rajwada').map(b =>
    `<rect x="${b.x - 2}" y="${b.y - 2}" width="${b.w + 4}" height="${b.h + 4}" rx="3" fill="#a8dba8"/>`).join('')
    + TOWN.trees.map(t => `<circle cx="${t.x}" cy="${t.y}" r="0.9" fill="#8fce8f" opacity=".75"/>`).join('');
  const buildings = TOWN.buildings.map(b => {
    const dim = (ui.query.trim() || ui.category !== 'all') && !filteredIds.has(b.id);
    return `<g data-action="map-select" data-id="${esc(b.id)}" role="button" aria-label="${esc(b.name)}" class="imaps-building${dim ? ' dim' : ''}${b.id === ui.selectedId ? ' selected' : ''}" style="cursor:pointer">
      <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="1" fill="${buildingFill(b, player)}" stroke="${b.id === ui.selectedId ? '#1a73e8' : '#c3cbd6'}" stroke-width="${b.id === ui.selectedId ? 0.9 : 0.45}"/></g>`;
  }).join('');
  const busStopArt = TOWN.busStops.map(stop=>`<g class="imaps-bus-stop" aria-label="${esc(stop.name)}"><circle cx="${stop.x}" cy="${stop.y}" r="1.7" fill="#facc15" stroke="#854d0e" stroke-width="0.4"/><text x="${stop.x}" y="${stop.y+0.9}" font-size="2.2" text-anchor="middle" pointer-events="none">🚌</text></g>`).join('');
  const labelArt = labels.map(l =>
    `<text x="${l.x + l.w / 2}" y="${l.y + l.h * 0.78}" font-size="${fontSize}" text-anchor="middle" class="imaps-label" pointer-events="none">${esc(l.name)}</text>`).join('');
  const hazards = (state.incidents || []).filter(i => i.zone === 'town' && !/resolved|closed|done/i.test(i.status || ''))
    .map(i => `<g class="imaps-hazard" aria-label="Incident"><circle cx="${i.x}" cy="${i.y}" r="2.2" fill="#ea4335"/><text x="${i.x}" y="${i.y + 1.1}" font-size="3" text-anchor="middle" fill="#fff" pointer-events="none">!</text></g>`).join('')
    + ((state.townLife?.roadworks as any)?.potholes || []).map((p: Point) =>
      `<g class="imaps-roadwork" aria-label="Roadwork"><circle cx="${p.x}" cy="${p.y}" r="2" fill="#f9ab00"/><text x="${p.x}" y="${p.y + 1.1}" font-size="2.8" text-anchor="middle" fill="#fff" pointer-events="none">⚠</text></g>`).join('');
  const routeArt = route.length > 1
    ? `<polyline data-map-route points="${route.map(pt => pt.x + ',' + pt.y).join(' ')}" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/><polyline points="${route.map(pt => pt.x + ',' + pt.y).join(' ')}" fill="none" stroke="#1a73e8" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round"/>` : '';
  const homeBuilding = TOWN.buildings.find(b => b.id === player.home);
  const homeArt = homeBuilding ? `<g class="imaps-home" aria-label="Your home"><circle cx="${homeBuilding.door.x}" cy="${homeBuilding.door.y}" r="2.6" fill="#f2994a" stroke="#fff" stroke-width="0.7"/><text x="${homeBuilding.door.x}" y="${homeBuilding.door.y + 1.15}" font-size="3.1" text-anchor="middle" fill="#fff" pointer-events="none">⌂</text></g>` : '';
  const pinArt = target ? `<g data-map-waypoint class="imaps-pin" aria-label="Destination"><path d="M ${target.x} ${target.y} c -2.6 -3.4 -3.4 -5 -3.4 -7 a 3.4 3.4 0 1 1 6.8 0 c 0 2 -0.8 3.6 -3.4 7 Z" fill="#ea4335" stroke="#fff" stroke-width="0.6"/><circle cx="${target.x}" cy="${target.y - 7}" r="1.45" fill="#fbbc04"/></g>` : '';
  const secretArt = player.underworldAccess || player.gangCareer
    ? `<text data-map-underworld x="${SECRET_ENTRANCE.x}" y="${SECRET_ENTRANCE.y - 1}" font-size="5" text-anchor="middle" aria-label="Underworld secret gate">💀</text>` : '';
  const angle = facingAngle(player.facing);
  const playerArt = `<g class="imaps-gps" aria-label="You are here">
    <path d="M ${marker.x} ${marker.y} L ${marker.x + 7} ${marker.y - 3.4} A 7.8 7.8 0 0 1 ${marker.x + 7} ${marker.y + 3.4} Z" fill="#1a73e8" opacity=".22" transform="rotate(${angle} ${marker.x} ${marker.y})"/>
    <circle cx="${marker.x}" cy="${marker.y}" r="3.4" fill="#1a73e8" opacity=".28" class="imaps-pulse"/>
    <circle cx="${marker.x}" cy="${marker.y}" r="1.9" fill="#1a73e8" stroke="#fff" stroke-width="0.85"/></g>`;

  const chips = MAP_CATEGORIES.map(c =>
    `<button type="button" class="imaps-chip${ui.category === c.id ? ' active' : ''}" data-action="map-category" data-id="${c.id}" aria-pressed="${ui.category === c.id}"><span aria-hidden="true">${c.icon}</span>${esc(c.label)}</button>`).join('');
  const searchResults = ui.query.trim() ? `<div class="imaps-results" role="listbox" aria-label="Search results">${
    filtered.length ? filtered.slice(0, 8).map(b => `<button type="button" class="imaps-result" data-action="map-select" data-id="${esc(b.id)}"><span class="imaps-result-pin" aria-hidden="true">📍</span><span><strong>${esc(b.name)}</strong><small>${esc(categoryTag(b, player))} · ${esc(mapDistrictOf(b))}</small></span></button>`).join('')
    : '<p class="imaps-no-results">No places found in Indore.</p>'}</div>` : '';

  const selected = TOWN.buildings.find(b => b.id === ui.selectedId);
  const distanceTo = (b: Building) => Math.hypot(b.door.x - marker.x, b.door.y - marker.y);
  let sheet: string;
  if (selected) {
    const status = placeOpenStatus(selected, state.minutes, player);
    const steps = Math.round(distanceTo(selected));
    const targeting = waypoint?.buildingId === selected.id;
    sheet = `<section class="imaps-sheet imaps-place" aria-label="${esc(selected.name)}">
      <button type="button" class="imaps-sheet-close" data-action="map-close-place" aria-label="Close place card">✕</button>
      <span class="imaps-place-tag">${esc(categoryTag(selected, player))}</span>
      <h3>${esc(selected.name)}</h3>
      <p class="imaps-place-district">${esc(mapDistrictOf(selected))}</p>
      <p class="imaps-place-meta"><span class="imaps-status ${status.open ? 'open' : 'closed'}">${esc(status.label)}</span>
      <span>${steps} steps · ${Math.max(1, Math.round(steps / 12))} min walk</span></p>
      <div class="imaps-actions">
        <button type="button" class="imaps-directions" data-action="waypoint" data-id="${esc(selected.id)}">➤ Directions</button>
        ${targeting
          ? '<button type="button" class="imaps-secondary" data-action="clear-waypoint">Clear Pin</button>'
          : `<button type="button" class="imaps-secondary" data-action="book-taxi" data-destination-id="${esc(selected.id)}">🚕 Call Taxi</button>`}
      </div></section>`;
  } else {
    const routeSummary = waypoint
      ? `<span class="imaps-route-summary" data-map-destination>Route to ${esc(waypoint.label)}${nav?.distance ? ` · ${Math.round(nav.distance)} steps` : ''}</span>
         <button type="button" class="imaps-clear" data-action="clear-waypoint">Clear</button>`
      : '<span class="imaps-route-summary">Where to in Indore?</span>';
    const explore = ui.sheetExpanded ? `<div class="imaps-explore">${filtered.map(b =>
      `<button type="button" class="imaps-result" data-action="map-select" data-id="${esc(b.id)}"><span class="imaps-result-pin" aria-hidden="true">${b.id === player.home ? '⌂' : '📍'}</span><span><strong>${esc(b.name)}</strong><small>${esc(categoryTag(b, player))} · ${Math.round(distanceTo(b))} steps</small></span></button>`).join('') || '<p class="imaps-no-results">No places in this category.</p>'}</div>` : '';
    sheet = `<section class="imaps-sheet" aria-label="Explore Indore">
      <div class="imaps-sheet-row">
        <button type="button" class="imaps-home-pill" data-action="waypoint" data-id="${esc(player.home)}">⌂ Home</button>
        ${routeSummary}
      </div>
      <button type="button" class="imaps-explore-toggle" data-action="map-explore" aria-expanded="${ui.sheetExpanded}">
        Explore Indore (${filtered.length} places) <span aria-hidden="true">${ui.sheetExpanded ? '▾' : '▴'}</span></button>
      ${explore}</section>`;
  }

  return `<div class="imaps" data-indore-maps>
    <div class="imaps-viewport" data-imaps-viewport>
      <svg viewBox="${vx} ${vy} ${viewW} ${viewH}" preserveAspectRatio="xMidYMid slice" aria-label="Indore Maps">
        <rect x="0" y="0" width="${TOWN.width}" height="${TOWN.height}" fill="#eef3ea"/>
        ${parks}${roads}${buildings}${busStopArt}${hazards}${routeArt}${homeArt}${pinArt}${secretArt}${playerArt}${labelArt}
      </svg>
      <form class="imaps-search" data-form="indore-maps-search" role="search">
        <span class="imaps-search-icon" aria-hidden="true">⌕</span>
        <input name="query" type="search" value="${esc(ui.query)}" placeholder="Search Indore Maps..." aria-label="Search Indore Maps" autocomplete="off" data-imaps-search>
        ${ui.query ? '<button type="button" class="imaps-search-clear" data-action="map-clear-search" aria-label="Clear search">✕</button>' : ''}
      </form>
      <div class="imaps-chips" role="group" aria-label="Place categories">${chips}</div>
      ${searchResults}
      <div class="imaps-controls">
        <button type="button" data-action="map-zoom-in" aria-label="Zoom in">+</button>
        <button type="button" data-action="map-zoom-out" aria-label="Zoom out">−</button>
        <button type="button" class="imaps-recenter${ui.followPlayer ? ' following' : ''}" data-action="map-recenter" aria-label="Re-center and follow my location" aria-pressed="${ui.followPlayer}">◎</button>
      </div>
    </div>
    ${sheet}
  </div>`;
}
