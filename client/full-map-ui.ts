import type { Actor, Point, WorldState } from '../shared/types';
import { TOWN } from '../shared/world';
import { GANGS } from '../shared/gang-world';
import { SECRET_ENTRANCE } from '../shared/underworld';
import type { Waypoint } from './navigation';
import {
  buildMapPlaces, categoryIcon, categoryLabel, declutterLabels, districtFor, districtWatermarks,
  etaLabel, fullMapState, FULL_MAP_CATEGORIES, headingDegrees, nearestBuildingId, openStatus,
  RADAR_LAYERS, radarMarkers, roadNameLabels, searchMapPlaces, subtitleFor, visibleRadar,
  type FullMapCategory, type MapPlace, type RadarLayer,
} from './full-map-logic';
import './full-map.css';

const esc = (value: unknown) => String(value ?? '')
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export interface FullMapCallbacks {
  zoom(factor: number): void;
  reset(): void;
  fit(): void;
  close(): void;
  center(point: Point): void;
  select(place: MapPlace): void;
  clearPin(): void;
  callTaxi(place: MapPlace, buildingId: string): void;
}
export interface FullMapViewData {
  state: WorldState;
  player: Actor;
  playerTown: Point;
  waypoint?: Waypoint;
  route: Point[];
  routeDistance?: number;
  project(point: Point): Point;
  zoom: number;
  viewport: { width: number; height: number };
}

/**
 * M full-screen map overlay. The DOM is built ONCE and mutated in place
 * (pooled label/marker nodes, text/class updates), so search focus, caret,
 * query, category, selection and radar toggles survive scene re-renders.
 * Camera zoom/pan persistence lives in fullMapState + the scene.
 */
export class FullMapUi {
  readonly element: HTMLElement;
  private input: HTMLInputElement;
  private clearSearch: HTMLButtonElement;
  private subtitle: HTMLElement;
  private results: HTMLElement;
  private chips = new Map<FullMapCategory, HTMLButtonElement>();
  private radarButtons = new Map<RadarLayer, HTMLButtonElement>();
  private card: HTMLElement;
  private tooltip: HTMLElement;
  private gps: HTMLElement;
  private gpsCone: HTMLElement;
  private routeGlow: SVGPolylineElement;
  private routeCore: SVGPolylineElement;
  private routeSvg: SVGSVGElement;
  private labelLayer: HTMLElement;
  private markerLayer: HTMLElement;
  private dimLayer: HTMLElement;
  private roadLayer: HTMLElement;
  private districtLayer: HTMLElement;
  private labelPool = new Map<string, HTMLButtonElement>();
  private markerPool = new Map<string, HTMLElement>();
  private dimPool = new Map<string, HTMLElement>();
  private roadPool = new Map<string, HTMLElement>();
  private districtPool = new Map<string, HTMLElement>();
  private places: MapPlace[] = [];
  private placesKey = '';
  private pinPlace?: MapPlace;
  private data?: FullMapViewData;
  private resultsKey = '';
  private cardKey = '';
  private lastWaypointKey = '';
  private matchesCache: { key: string; matches: MapPlace[] } = { key: '', matches: [] };
  private radarCache: { state?: WorldState; at: number; markers: ReturnType<typeof radarMarkers>['markers']; counts: ReturnType<typeof radarMarkers>['counts'] } =
    { at: 0, markers: [], counts: { incidents: 0, vehicles: 0, people: 0, transit: 0 } };

  constructor(private cb: FullMapCallbacks) {
    const ui = fullMapState;
    this.element = document.createElement('section');
    this.element.className = 'fmap';
    this.element.hidden = true;
    this.element.setAttribute('aria-label', 'Indore Maps full-screen map');
    this.element.innerHTML = `
      <div class="fmap-district-layer" aria-hidden="true"></div>
      <div class="fmap-road-layer" aria-hidden="true"></div>
      <svg class="fmap-route" aria-hidden="true">
        <polyline class="fmap-route-glow" fill="none"></polyline>
        <polyline class="fmap-route-core" fill="none"></polyline>
      </svg>
      <div class="fmap-dim-layer" aria-hidden="true"></div>
      <div class="fmap-marker-layer"></div>
      <div class="fmap-label-layer"></div>
      <div class="fmap-gps" aria-label="You are here"><span class="fmap-gps-cone"></span><span class="fmap-gps-pulse"></span><span class="fmap-gps-dot"></span></div>
      <header class="fmap-title">
        <strong>INDORE MAPS</strong>
        <span class="fmap-subtitle"></span>
      </header>
      <div class="fmap-search-wrap">
        <form class="fmap-search" role="search">
          <span class="fmap-search-icon" aria-hidden="true">⌕</span>
          <input type="search" placeholder="Search places, bus stops, roads…" aria-label="Search Indore Maps"
            autocomplete="off" value="${esc(ui.query)}">
          <button type="button" class="fmap-search-clear" aria-label="Clear search" hidden>✕</button>
        </form>
        <div class="fmap-chips" role="group" aria-label="Place categories"></div>
        <div class="fmap-results" role="listbox" aria-label="Search results" hidden></div>
      </div>
      <button type="button" class="fmap-close" aria-label="Close map (M / Esc)">✕</button>
      <aside class="fmap-radar" aria-label="Radar layers">
        <strong>RADAR</strong>
      </aside>
      <nav class="fmap-zoom" aria-label="Map zoom controls">
        <button type="button" data-fmap="zoom-in" aria-label="Zoom in">+</button>
        <button type="button" data-fmap="zoom-out" aria-label="Zoom out">−</button>
        <button type="button" data-fmap="recenter" aria-label="Re-center on my location" title="My location">◎</button>
        <button type="button" data-fmap="fit" aria-label="Fit whole town">Fit town</button>
        <button type="button" data-fmap="reset" aria-label="Reset map view">Reset</button>
      </nav>
      <article class="fmap-card" aria-label="Selected place" hidden></article>
      <div class="fmap-tooltip" role="tooltip" hidden></div>
      <p class="fmap-hint">Drag to explore · Scroll to zoom · Tap a place for a pin · M / Esc to close</p>`;
    const q = <T extends HTMLElement>(sel: string) => this.element.querySelector<T>(sel)!;
    this.input = q('input');
    this.clearSearch = q('.fmap-search-clear');
    this.subtitle = q('.fmap-subtitle');
    this.results = q('.fmap-results');
    this.card = q('.fmap-card');
    this.tooltip = q('.fmap-tooltip');
    this.gps = q('.fmap-gps');
    this.gpsCone = q('.fmap-gps-cone');
    this.routeSvg = q('.fmap-route') as unknown as SVGSVGElement;
    this.routeGlow = q('.fmap-route-glow') as unknown as SVGPolylineElement;
    this.routeCore = q('.fmap-route-core') as unknown as SVGPolylineElement;
    this.labelLayer = q('.fmap-label-layer');
    this.markerLayer = q('.fmap-marker-layer');
    this.dimLayer = q('.fmap-dim-layer');
    this.roadLayer = q('.fmap-road-layer');
    this.districtLayer = q('.fmap-district-layer');

    const chipsEl = q('.fmap-chips');
    for (const c of FULL_MAP_CATEGORIES) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'fmap-chip'; b.dataset.category = c.id;
      b.innerHTML = `<span aria-hidden="true">${esc(c.icon)}</span>${esc(c.label)}`;
      b.addEventListener('click', () => {
        fullMapState.category = c.id; this.resultsKey = ''; this.refreshChrome();
        if (this.data) this.update(this.data);
      });
      this.chips.set(c.id, b); chipsEl.append(b);
    }
    const radarEl = q('.fmap-radar');
    for (const layer of RADAR_LAYERS) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = `fmap-radar-toggle fmap-radar-${layer.id}`;
      b.dataset.layer = layer.id;
      b.innerHTML = `<span class="fmap-radar-swatch" aria-hidden="true">${esc(layer.icon)}</span>${esc(layer.label)}<b class="fmap-radar-count"></b>`;
      b.addEventListener('click', () => {
        fullMapState.radar[layer.id] = !fullMapState.radar[layer.id];
        this.refreshChrome();
        if (this.data) this.update(this.data);
      });
      this.radarButtons.set(layer.id, b); radarEl.append(b);
    }

    this.input.addEventListener('input', () => {
      fullMapState.query = this.input.value;
      fullMapState.caret = this.input.selectionStart || 0;
      this.resultsKey = ''; this.refreshChrome();
      if (this.data) this.update(this.data);
    });
    this.input.addEventListener('focus', () => { fullMapState.searchFocused = true; });
    this.input.addEventListener('blur', () => {
      fullMapState.caret = this.input.selectionStart || fullMapState.caret;
      if (!this.element.hidden) fullMapState.searchFocused = false;
    });
    this.input.addEventListener('keydown', e => {
      // Typing "m" in search must type, never toggle the map closed.
      if (e.key === 'm' || e.key === 'M') { e.stopPropagation(); return; }
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        if (!this.clearQuery()) { fullMapState.searchFocused = false; this.input.blur(); this.cb.close(); }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const first = fullMapState.query.trim() ? searchMapPlaces(this.places, fullMapState.query, fullMapState.category)[0] : undefined;
        if (first) this.choose(first, true);
      }
    });
    q('form').addEventListener('submit', e => e.preventDefault());
    this.clearSearch.addEventListener('click', () => { this.clearQuery(); this.input.focus(); });
    q('.fmap-close').addEventListener('click', () => { fullMapState.searchFocused = false; this.cb.close(); });
    this.element.querySelectorAll<HTMLButtonElement>('[data-fmap]').forEach(b =>
      b.addEventListener('click', () => {
        const action = b.dataset.fmap;
        if (action === 'zoom-in') this.cb.zoom(1.3);
        else if (action === 'zoom-out') this.cb.zoom(1 / 1.3);
        else if (action === 'fit') this.cb.fit();
        else if (action === 'reset') this.cb.reset();
        else if (action === 'recenter' && this.data) this.cb.center(this.data.playerTown);
      }));
    this.refreshChrome();
    (document.querySelector('#ui .game-ui') || document.getElementById('ui') || document.body).append(this.element);
  }

  show() {
    this.element.hidden = false;
    if (this.input.value !== fullMapState.query) this.input.value = fullMapState.query;
    this.refreshChrome();
    if (fullMapState.searchFocused) {
      this.input.focus({ preventScroll: true });
      const caret = Math.min(fullMapState.caret, this.input.value.length);
      try { this.input.setSelectionRange(caret, caret); } catch { /* search inputs */ }
    }
  }
  hide() { this.element.hidden = true; this.tooltip.hidden = true; }
  destroy() { if (document.activeElement === this.input) fullMapState.searchFocused = true; this.element.remove(); }

  /** Escape contract: clear a non-empty search first, close on the next. */
  handleEscape(): boolean { return this.clearQuery(); }
  private clearQuery(): boolean {
    if (!fullMapState.query) return false;
    fullMapState.query = ''; this.input.value = ''; this.resultsKey = '';
    this.refreshChrome();
    if (this.data) this.update(this.data);
    return true;
  }

  selectPlace(place: MapPlace, center = false) { this.choose(place, center, false); }
  selectById(id: string) {
    const place = this.places.find(p => p.id === id);
    if (place) this.choose(place, false, false);
  }
  selectPin(point: Point, label = 'Marked pin') {
    this.pinPlace = {
      id: 'pin', name: label, kind: 'pin', category: 'civic', point: { ...point },
      major: true, keywords: 'pin',
    };
    fullMapState.selectedId = 'pin'; this.cardKey = '';
    if (this.data) this.update(this.data);
  }
  selectedPlace(): MapPlace | undefined {
    if (fullMapState.selectedId === 'pin') return this.pinPlace;
    return this.places.find(p => p.id === fullMapState.selectedId);
  }

  private choose(place: MapPlace, center: boolean, notify = true) {
    if (place.id !== 'pin') this.pinPlace = undefined;
    fullMapState.selectedId = place.id; this.cardKey = '';
    if (notify) this.cb.select(place);
    if (center) this.cb.center(place.point);
    if (this.data) this.update(this.data);
  }

  private refreshChrome() {
    const ui = fullMapState;
    this.clearSearch.hidden = !ui.query;
    for (const [id, b] of this.chips) {
      b.classList.toggle('active', ui.category === id);
      b.setAttribute('aria-pressed', String(ui.category === id));
    }
    for (const [id, b] of this.radarButtons) {
      b.classList.toggle('off', !ui.radar[id]);
      b.setAttribute('aria-pressed', String(ui.radar[id]));
    }
  }

  private rebuildPlaces(player: Actor) {
    const danger = [
      ...Object.values(GANGS)
        .filter(g => player.discoveredGangs?.includes(g.id) || player.gangCareer?.gang === g.id)
        .map(g => ({ id: `gang:${g.id}`, name: `${g.name} hatch`, point: g.entrance })),
      ...(player.underworldAccess || player.gangCareer
        ? [{ id: 'underworld-gate', name: '💀 Secret side gate', point: SECRET_ENTRANCE }] : []),
    ];
    const key = `${player.home}|${danger.map(d => d.id).join(',')}`;
    if (key === this.placesKey) return;
    this.placesKey = key;
    this.places = buildMapPlaces(TOWN.buildings, TOWN.busStops, TOWN.roads, { homeId: player.home, danger });
    for (const node of this.labelPool.values()) node.remove();
    this.labelPool.clear();
    this.resultsKey = ''; this.cardKey = '';
  }

  update(data: FullMapViewData) {
    this.data = data;
    const ui = fullMapState;
    this.rebuildPlaces(data.player);
    // A waypoint set elsewhere (phone/minimap/map tap) selects its card once.
    const waypointKey = data.waypoint
      ? `${data.waypoint.buildingId || ''}:${data.waypoint.x.toFixed(1)},${data.waypoint.y.toFixed(1)}` : '';
    if (waypointKey !== this.lastWaypointKey) {
      this.lastWaypointKey = waypointKey;
      const match = data.waypoint?.buildingId
        ? this.places.find(p => p.buildingId === data.waypoint!.buildingId && p.kind !== 'bus-stop') : undefined;
      if (match && ui.selectedId !== match.id) { ui.selectedId = match.id; this.cardKey = ''; }
    }
    const subtitle = subtitleFor(data.playerTown);
    if (this.subtitle.textContent !== subtitle) this.subtitle.textContent = subtitle;

    const filtering = !!ui.query.trim() || ui.category !== 'all';
    const matchesKey = `${this.placesKey}|${ui.query}|${ui.category}`;
    if (this.matchesCache.key !== matchesKey)
      this.matchesCache = { key: matchesKey, matches: searchMapPlaces(this.places, ui.query, ui.category) };
    const matches = this.matchesCache.matches;
    const matchIds = new Set(matches.map(p => p.id));
    this.updateResults(matches);
    this.updateRoadsAndDistricts(data);
    this.updateLabels(data, matchIds);
    this.updateDim(data, filtering ? matchIds : undefined);
    this.updateRadar(data);
    this.updateRoute(data);
    this.updateCard(data);
    // GPS dot + heading cone.
    const gpsAt = data.project(data.playerTown);
    this.gps.style.transform = `translate(${gpsAt.x}px, ${gpsAt.y}px)`;
    this.gpsCone.style.transform = `rotate(${headingDegrees(data.player.facing)}deg)`;
  }

  private updateResults(matches: MapPlace[]) {
    const ui = fullMapState;
    const key = `${ui.query}|${ui.category}|${matches.slice(0, 8).map(p => p.id).join(',')}`;
    if (key === this.resultsKey) return;
    this.resultsKey = key;
    if (!ui.query.trim()) { this.results.hidden = true; this.results.innerHTML = ''; return; }
    this.results.hidden = false;
    this.results.innerHTML = matches.length
      ? matches.slice(0, 8).map(p => `<button type="button" class="fmap-result" role="option" data-place="${esc(p.id)}">
          <span class="fmap-result-icon" aria-hidden="true">${esc(categoryIcon(p.category))}</span>
          <span><strong>${esc(p.name)}</strong><small>${esc(categoryLabel(p.category))} · ${esc(districtFor(p.point))}</small></span>
        </button>`).join('')
      : '<p class="fmap-no-results">No places found in Indore.</p>';
    this.results.querySelectorAll<HTMLButtonElement>('[data-place]').forEach(b =>
      b.addEventListener('click', () => {
        const place = this.places.find(p => p.id === b.dataset.place);
        if (place) this.choose(place, true); // search select pans/centres
      }));
  }

  private poolSync<T extends HTMLElement>(
    pool: Map<string, T>, layer: HTMLElement, ids: Set<string>, create: (id: string) => T,
  ) {
    for (const [id, node] of pool) if (!ids.has(id)) { node.remove(); pool.delete(id); }
    for (const id of ids) if (!pool.has(id)) { const node = create(id); pool.set(id, node); layer.append(node); }
  }

  /**
   * Named avenues + district watermarks, DOM equivalents of static-layers'
   * createRoadNameLabels/createDistrictWatermarks (same TOWN.roads anchors
   * and TOWN.districts data). They live inside this overlay, so they are
   * visible only in the M overview, under the route/markers/pill labels,
   * and never block drag or tap-to-pin. Zoom behaviour is in
   * roadNameLabels/districtWatermarks (full-map-logic).
   */
  private updateRoadsAndDistricts(data: FullMapViewData) {
    const selected = this.selectedPlace();
    const roadLabels = roadNameLabels(TOWN.roads, {
      zoom: data.zoom, project: data.project, viewport: data.viewport,
      selectedRoadId: selected?.kind === 'road' ? selected.id.slice('road:'.length) : undefined,
    });
    const roadById = new Map(roadLabels.map(l => [l.id, l]));
    this.poolSync(this.roadPool, this.roadLayer, new Set(roadLabels.map(l => l.id)), id => {
      const label = roadById.get(id)!;
      const d = document.createElement('div');
      d.className = 'fmap-road-label'; d.dataset.road = label.roadId;
      d.textContent = label.name;
      return d;
    });
    for (const label of roadLabels) {
      const node = this.roadPool.get(label.id)!;
      node.classList.toggle('selected', label.selected);
      node.style.fontSize = `${label.fontSize}px`;
      node.style.opacity = String(label.opacity);
      node.style.transform =
        `translate(${label.x}px, ${label.y}px) translate(-50%, -50%) rotate(${label.angle}deg)`;
    }
    const watermarks = districtWatermarks(TOWN.districts, {
      zoom: data.zoom, project: data.project, viewport: data.viewport,
    });
    const markById = new Map(watermarks.map(m => [m.id, m]));
    this.poolSync(this.districtPool, this.districtLayer, new Set(watermarks.map(m => m.id)), id => {
      const mark = markById.get(id)!;
      const d = document.createElement('div');
      d.className = 'fmap-district-watermark'; d.dataset.district = mark.id;
      d.textContent = mark.name;
      return d;
    });
    for (const mark of watermarks) {
      const node = this.districtPool.get(mark.id)!;
      node.style.width = `${mark.width}px`;
      node.style.fontSize = `${mark.fontSize}px`;
      node.style.opacity = String(mark.opacity);
      node.style.transform = `translate(${mark.x}px, ${mark.y}px) translate(-50%, -50%)`;
    }
  }

  private updateLabels(data: FullMapViewData, matchIds: Set<string>) {
    const ui = fullMapState;
    const boxes = declutterLabels(this.places, {
      zoom: data.zoom, query: ui.query, category: ui.category,
      selectedId: ui.selectedId, homeId: data.player.home,
      waypointId: data.waypoint?.buildingId,
      project: data.project, viewport: data.viewport,
    });
    const byId = new Map(this.places.map(p => [p.id, p]));
    this.poolSync(this.labelPool, this.labelLayer, new Set(boxes.map(b => b.id)), id => {
      const place = byId.get(id)!;
      const b = document.createElement('button');
      b.type = 'button'; b.className = `fmap-label fmap-label-${place.category}`;
      b.dataset.place = id; b.setAttribute('aria-label', place.name);
      b.innerHTML = `<span class="fmap-label-icon" aria-hidden="true">${esc(categoryIcon(place.category))}</span><span class="fmap-label-name">${esc(place.name)}</span>`;
      b.addEventListener('click', () => { const p = byId.get(id); if (p) this.choose(p, false); });
      this.bindTooltip(b, () => this.placeTooltip(byId.get(id)!));
      return b;
    });
    for (const box of boxes) {
      const node = this.labelPool.get(box.id)!;
      node.style.transform = `translate(${box.x}px, ${box.y}px)`;
      node.style.width = `${box.w}px`;
      node.classList.toggle('dim', box.dim);
      node.classList.toggle('selected', box.id === ui.selectedId);
      void matchIds;
    }
  }

  private updateDim(data: FullMapViewData, matchIds?: Set<string>) {
    // Dark glass over non-matching building footprints while filtering.
    const dimmed = matchIds
      ? this.places.filter(p => p.footprint && !matchIds.has(p.id)) : [];
    const byId = new Map(dimmed.map(p => [p.id, p]));
    this.poolSync(this.dimPool, this.dimLayer, new Set(dimmed.map(p => p.id)), () => {
      const d = document.createElement('div'); d.className = 'fmap-dim-box'; return d;
    });
    for (const place of dimmed) {
      const f = place.footprint!, node = this.dimPool.get(place.id)!;
      const a = data.project({ x: f.x, y: f.y }), b = data.project({ x: f.x + f.w, y: f.y + f.h });
      node.style.transform = `translate(${a.x}px, ${a.y}px)`;
      node.style.width = `${Math.max(0, b.x - a.x)}px`;
      node.style.height = `${Math.max(0, b.y - a.y)}px`;
      void byId;
    }
  }

  private updateRadar(data: FullMapViewData) {
    const { state, player } = data;
    // Radar data rebuilds at 5 Hz; marker projection runs every frame.
    if (this.radarCache.state !== state || performance.now() - this.radarCache.at > 200) {
      this.radarCache = { state, at: performance.now(), ...radarMarkers({
      incidents: state.incidents,
      potholes: (state.townLife?.roadworks as { potholes?: Point[] } | undefined)?.potholes,
      vehicles: state.vehicles,
      people: [...Object.values(state.npcs),
        ...Object.values(state.players).filter(a => a.online !== false)]
        .map(a => ({ ...a, pursuing: !!state.policeTeams?.some(t => t.officerIds.includes(a.id)) })),
        busStops: TOWN.busStops, selfId: player.id,
      }) };
    }
    const { markers, counts } = this.radarCache;
    for (const [id, b] of this.radarButtons) {
      const count = b.querySelector('.fmap-radar-count')!;
      const text = String(counts[id]);
      if (count.textContent !== text) count.textContent = text;
    }
    const visible = visibleRadar(markers, fullMapState.radar);
    const byId = new Map(visible.map(m => [m.id, m]));
    this.poolSync(this.markerPool, this.markerLayer, new Set(visible.map(m => m.id)), id => {
      const m = byId.get(id)!;
      const d = document.createElement('div');
      d.className = `fmap-marker fmap-marker-${m.layer}${m.police ? ' police' : ''}${m.pursuing ? ' pursuing' : ''}`;
      d.textContent = m.layer === 'incidents' ? '!' : m.layer === 'transit' ? '🚌' : '';
      this.bindTooltip(d, () => esc(byId.get(id)?.label || m.label));
      return d;
    });
    for (const m of visible) {
      const node = this.markerPool.get(m.id)!, at = data.project(m.point);
      node.classList.toggle('police', !!m.police);
      node.classList.toggle('pursuing', !!m.pursuing);
      node.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
    }
  }

  private updateRoute(data: FullMapViewData) {
    this.routeSvg.setAttribute('viewBox', `0 0 ${data.viewport.width} ${data.viewport.height}`);
    const points = data.route.map(p => { const s = data.project(p); return `${s.x.toFixed(1)},${s.y.toFixed(1)}`; }).join(' ');
    for (const line of [this.routeGlow, this.routeCore]) {
      if (line.getAttribute('points') !== points) line.setAttribute('points', points);
      line.style.display = data.route.length > 1 ? '' : 'none';
    }
  }

  private placeTooltip(place: MapPlace): string {
    const data = this.data;
    if (!data) return esc(place.name);
    const status = openStatus(place, data.state.minutes, data.player.home);
    const steps = Math.hypot(place.point.x - data.playerTown.x, place.point.y - data.playerTown.y);
    return `<strong>${esc(place.name)}</strong><span>${esc(categoryLabel(place.category))} · ${esc(districtFor(place.point))}</span><span>${esc(status.label)} · ${esc(etaLabel(steps))}</span>`;
  }

  /** Hover tooltip for labels, radar markers and (via scene) buildings. */
  showTooltip(html: string, x: number, y: number) {
    this.tooltip.innerHTML = html;
    this.tooltip.hidden = false;
    const w = this.tooltip.offsetWidth || 220;
    this.tooltip.style.transform =
      `translate(${Math.max(8, Math.min(x + 14, window.innerWidth - w - 8))}px, ${Math.max(8, y + 16)}px)`;
  }
  hideTooltip() { this.tooltip.hidden = true; }
  hoverPlace(placeId: string | undefined, x: number, y: number) {
    const place = placeId ? this.places.find(p => p.id === placeId) : undefined;
    if (place) this.showTooltip(this.placeTooltip(place), x, y);
    else this.hideTooltip();
  }
  private bindTooltip(node: HTMLElement, html: () => string) {
    node.addEventListener('mouseenter', e => this.showTooltip(html(), e.clientX, e.clientY));
    node.addEventListener('mousemove', e => this.showTooltip(html(), e.clientX, e.clientY));
    node.addEventListener('mouseleave', () => this.hideTooltip());
  }

  private updateCard(data: FullMapViewData) {
    const place = this.selectedPlace();
    if (!place) { this.card.hidden = true; this.cardKey = ''; return; }
    const status = openStatus(place, data.state.minutes, data.player.home);
    const straight = Math.hypot(place.point.x - data.playerTown.x, place.point.y - data.playerTown.y);
    const routed = data.waypoint && (data.waypoint.buildingId === place.buildingId
      || Math.hypot(data.waypoint.x - place.point.x, data.waypoint.y - place.point.y) < 2);
    const steps = routed && data.routeDistance ? data.routeDistance : straight;
    const key = [place.id, status.label, Math.round(steps), routed ? 'pin' : ''].join('|');
    if (key === this.cardKey && !this.card.hidden) return;
    this.cardKey = key;
    this.card.hidden = false;
    this.card.innerHTML = `
      <button type="button" class="fmap-card-close" aria-label="Close place card">✕</button>
      <span class="fmap-card-tag"><span aria-hidden="true">${esc(categoryIcon(place.category))}</span>${esc(categoryLabel(place.category))}</span>
      <h3>${esc(place.name)}</h3>
      <p class="fmap-card-district">${esc(districtFor(place.point))} · ${esc(Math.round(place.point.x))}, ${esc(Math.round(place.point.y))}</p>
      <p class="fmap-card-meta">
        <span class="fmap-status ${status.open ? 'open' : 'closed'}">${esc(status.label)}</span>
        <span>${esc(etaLabel(steps))}</span>
      </p>
      <div class="fmap-card-actions">
        <button type="button" class="fmap-card-taxi">🚕 Call Taxi</button>
        <button type="button" class="fmap-card-center">◎ Center</button>
        <button type="button" class="fmap-card-clear" ${routed ? '' : 'disabled'}>Clear Pin</button>
      </div>`;
    this.card.querySelector('.fmap-card-close')!.addEventListener('click', () => {
      fullMapState.selectedId = ''; this.pinPlace = undefined; this.cardKey = '';
      this.card.hidden = true;
    });
    this.card.querySelector('.fmap-card-taxi')!.addEventListener('click', () => {
      const buildingId = nearestBuildingId(place, TOWN.buildings);
      if (buildingId) this.cb.callTaxi(place, buildingId);
    });
    this.card.querySelector('.fmap-card-center')!.addEventListener('click', () => this.cb.center(place.point));
    this.card.querySelector('.fmap-card-clear')!.addEventListener('click', () => {
      this.cb.clearPin(); this.cardKey = '';
      if (this.data) this.update(this.data);
    });
  }
}
