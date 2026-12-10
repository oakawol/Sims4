import type { Building, BusStop, Point, Road, TownDistrict } from '../shared/types';

/**
 * Pure helpers for the M full-screen map. No DOM, no Phaser: everything here
 * is unit-testable (search/filter, label collision, radar, open status,
 * distance/ETA, district naming) and shared by the overlay UI.
 */

export type FullMapCategory = 'all' | 'food' | 'civic' | 'jobs' | 'homes' | 'danger';
export const FULL_MAP_CATEGORIES: { id: FullMapCategory; label: string; icon: string }[] = [
  { id: 'all', label: 'All', icon: '◎' },
  { id: 'food', label: 'Food & Nightlife', icon: '☕' },
  { id: 'civic', label: 'Civic & Emergency', icon: '🏛' },
  { id: 'jobs', label: 'Jobs & Campus', icon: '💼' },
  { id: 'homes', label: 'Homes & Apts', icon: '⌂' },
  { id: 'danger', label: 'Danger', icon: '⚠' },
];
export const categoryLabel = (id: FullMapCategory) =>
  FULL_MAP_CATEGORIES.find(c => c.id === id)?.label || 'Place';
export const categoryIcon = (id: FullMapCategory) =>
  FULL_MAP_CATEGORIES.find(c => c.id === id)?.icon || '📍';

export type RadarLayer = 'incidents' | 'vehicles' | 'people' | 'transit';
export const RADAR_LAYERS: { id: RadarLayer; label: string; icon: string }[] = [
  { id: 'incidents', label: 'Incidents', icon: '!' },
  { id: 'vehicles', label: 'Vehicles', icon: '🚗' },
  { id: 'people', label: 'People', icon: '●' },
  { id: 'transit', label: 'Transit', icon: '🚌' },
];

/** Ephemeral full-map UI state. Module-level so it survives scene re-renders
 * (setZone rebuilds the Phaser world) and map close/reopen: query, category,
 * selection, radar toggles, camera zoom/pan and search focus/caret. */
export interface FullMapState {
  query: string;
  category: FullMapCategory;
  selectedId: string;
  radar: Record<RadarLayer, boolean>;
  zoom?: number;
  pan?: Point;
  searchFocused: boolean;
  caret: number;
}
export const fullMapState: FullMapState = {
  query: '', category: 'all', selectedId: '',
  radar: { incidents: true, vehicles: true, people: true, transit: true },
  searchFocused: false, caret: 0,
};
export function resetFullMapState() {
  Object.assign(fullMapState, {
    query: '', category: 'all', selectedId: '',
    radar: { incidents: true, vehicles: true, people: true, transit: true },
    zoom: undefined, pan: undefined, searchFocused: false, caret: 0,
  });
}

export interface MapPlace {
  id: string;
  name: string;
  kind: string;               // building kind, or 'bus-stop' | 'road' | 'danger'
  category: Exclude<FullMapCategory, 'all'>;
  point: Point;               // pin / label anchor (door for buildings)
  buildingId?: string;        // taxi + waypoint destination when known
  footprint?: { x: number; y: number; w: number; h: number };
  major: boolean;
  keywords: string;
}

const FOOD_IDS = new Set(['cafe', 'sarafa', 'bar', 'pub', 'nightclub']);
const CIVIC_IDS = new Set(['hospital', 'firestation', 'police', 'bank', 'community_aid',
  'election_bhavan', 'mayor_house', 'mandir', 'masjid', 'rajwada', 'utility', 'cleaner', 'road_depot']);
const DANGER_IDS = new Set(['gunshop']);

export function fullMapCategoryOf(b: Pick<Building, 'id' | 'kind'>, homeId?: string): Exclude<FullMapCategory, 'all'> {
  if (DANGER_IDS.has(b.id) || b.kind === 'gunshop') return 'danger';
  if (b.id === homeId || b.kind === 'home' || b.kind === 'playerhome') return 'homes';
  if (FOOD_IDS.has(b.id) || ['cafe', 'bar', 'pub', 'nightclub', 'food'].includes(b.kind)) return 'food';
  if (CIVIC_IDS.has(b.id) || ['hospital', 'firestation', 'police', 'bank', 'aid', 'election',
    'mayor_house', 'mandir', 'masjid', 'landmark', 'utility'].includes(b.kind)) return 'civic';
  // Shops, workplaces, school/college/multiplex, garage/showroom/petrol.
  return 'jobs';
}

const MAJOR_IDS = new Set(['hospital', 'police', 'firestation', 'rajwada', 'sarafa', 'cafe',
  'office', 'bank', 'school', 'college', 'multiplex', 'community_aid', 'election_bhavan',
  'mayor_house', 'showroom', 'garage', 'gunshop', 'mandir', 'masjid']);

/** District name for a town point on the 240x180 map. */
export function districtFor(p: Point): string {
  if (p.x >= 135 && p.y >= 122) return 'Education & Multiplex · East Indore';
  if (p.x >= 168) return 'East Indore';
  if (p.y < 55) return p.x < 70 ? 'West Rajwada · North Indore' : 'Rajwada · North Indore';
  if (p.y < 112) return p.x < 70 ? 'West Sarafa · Central Indore' : 'Sarafa · Central Indore';
  return p.x < 70 ? 'South-West Indore' : 'South Indore';
}
export const coordsLabel = (p: Point) => `${Math.round(p.x)}, ${Math.round(p.y)}`;
export const subtitleFor = (p: Point) => `${districtFor(p)} · ${coordsLabel(p)}`;

/** Real avenue name from world data; descriptive fallback only for a road
 * that somehow carries no name. */
export function roadDisplayName(road: Road): string {
  if (road.name) return road.name;
  const [a, b] = [road.points[0], road.points[road.points.length - 1]];
  const horizontal = Math.abs(a.y - b.y) <= Math.abs(a.x - b.x);
  return horizontal ? `East–west avenue · y=${Math.round(a.y)}` : `North–south avenue · x=${Math.round(a.x)}`;
}

/** Searchable road places using the real TOWN.roads names (MG Road,
 * Rajwada Marg, …); orientation/coordinate keywords stay so "avenue 76"
 * still finds MG Road. */
export function roadPlaces(roads: Road[]): MapPlace[] {
  return roads.map((road, i) => {
    const [a, b] = [road.points[0], road.points[road.points.length - 1]];
    const horizontal = Math.abs(a.y - b.y) <= Math.abs(a.x - b.x);
    const at = horizontal ? Math.round(a.y) : Math.round(a.x);
    const point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return {
      id: `road:${road.id ?? i}`, name: roadDisplayName(road), kind: 'road', category: 'civic' as const,
      point, major: false,
      keywords: `road avenue street marg lane ${horizontal ? 'east west horizontal' : 'north south vertical'} ${at} ${districtFor(point)}`,
    };
  });
}

/** Screen-space road-name label (DOM equivalent of static-layers'
 * createRoadNameLabels, fed by the same TOWN.roads labelAnchors). */
export interface RoadNameLabel {
  id: string; roadId: string; name: string;
  x: number; y: number; angle: number; fontSize: number; opacity: number; selected: boolean;
}

/**
 * Zoom-aware road names for the M overview only (the DOM overlay is hidden
 * outside it): one staggered label per avenue at fit zoom, every second
 * anchor mid-zoom, every anchor zoomed in. A selected/searched road always
 * shows all its anchors, highlighted. Font grows with zoom, capped so
 * labels stay map-like instead of ballooning.
 */
export function roadNameLabels(
  roads: Road[],
  opts: {
    zoom: number; project: (p: Point) => Point;
    viewport: { width: number; height: number }; selectedRoadId?: string;
  },
): RoadNameLabel[] {
  const fontSize = Math.max(9.5, Math.min(13.5, 30 * opts.zoom));
  const labels: RoadNameLabel[] = [];
  roads.forEach((road, roadIndex) => {
    const roadId = road.id ?? String(roadIndex);
    const selected = !!opts.selectedRoadId && opts.selectedRoadId === roadId;
    const [a, b] = [road.points[0], road.points[road.points.length - 1]];
    const anchors = road.labelAnchors?.length ? road.labelAnchors : [{
      x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
      angle: Math.abs(a.y - b.y) <= Math.abs(a.x - b.x) ? 0 : -90,
    }];
    const admitted = anchors.filter((_, i) =>
      selected || opts.zoom >= 0.75 || (opts.zoom >= 0.42 ? i % 2 === 0
        : i === (roadIndex + 2) % anchors.length));
    for (const anchor of admitted) {
      const at = opts.project(anchor);
      if (at.x < -110 || at.y < -70 || at.x > opts.viewport.width + 110 || at.y > opts.viewport.height + 70) continue;
      labels.push({
        id: `road-label:${roadId}:${anchor.x},${anchor.y}`, roadId,
        name: roadDisplayName(road), x: at.x, y: at.y, angle: anchor.angle,
        fontSize, opacity: selected ? 1 : opts.zoom < 0.3 ? 0.82 : 0.94, selected,
      });
    }
  });
  return labels;
}

/** Screen-space district watermark (DOM equivalent of static-layers'
 * createDistrictWatermarks, fed by TOWN.districts / TOWN_DISTRICTS). */
export interface DistrictWatermark {
  id: string; name: string; x: number; y: number;
  width: number; fontSize: number; opacity: number;
}

/**
 * District watermarks belong to the overview: full district alpha at
 * fit zoom, fading out as the player zooms in and gone by street level,
 * where building/road labels take over. Font scales with the district's
 * projected width so long names fit their quarter.
 */
export function districtWatermarks(
  districts: TownDistrict[] | undefined,
  opts: { zoom: number; project: (p: Point) => Point; viewport: { width: number; height: number } },
): DistrictWatermark[] {
  const fade = Math.max(0, Math.min(1, (0.85 - opts.zoom) / 0.4));
  if (!districts?.length || fade <= 0) return [];
  const marks: DistrictWatermark[] = [];
  for (const district of districts) {
    const at = opts.project(district.label);
    const width = Math.abs(opts.project({ x: district.x + district.w, y: district.label.y }).x
      - opts.project({ x: district.x, y: district.label.y }).x);
    if (at.x < -width / 2 || at.y < -80 || at.x > opts.viewport.width + width / 2 || at.y > opts.viewport.height + 80) continue;
    marks.push({
      id: `district-watermark:${district.id}`, name: district.name,
      x: at.x, y: at.y, width,
      fontSize: Math.max(11, Math.min(30, width / (district.name.length * 0.58))),
      opacity: district.alpha * fade,
    });
  }
  return marks;
}

export function buildMapPlaces(
  buildings: Building[], busStops: BusStop[], roads: Road[],
  opts: { homeId?: string; danger?: { id: string; name: string; point: Point }[] } = {},
): MapPlace[] {
  const places: MapPlace[] = buildings.map(b => ({
    id: b.id, name: b.name.replace(/ · For Sale$/, ''), kind: b.kind,
    category: fullMapCategoryOf(b, opts.homeId),
    point: { ...b.door }, buildingId: b.id,
    footprint: { x: b.x, y: b.y, w: b.w, h: b.h },
    major: MAJOR_IDS.has(b.id) || b.id === opts.homeId,
    keywords: `${b.kind.replaceAll('_', ' ')} ${districtFor(b.door)} ${b.id === opts.homeId ? 'home my house' : ''}`,
  }));
  for (const stop of busStops) places.push({
    id: `bus:${stop.id}`, name: stop.name, kind: 'bus-stop', category: 'civic',
    point: { x: stop.x, y: stop.y }, buildingId: stop.buildingId, major: false,
    keywords: `bus stop transit school bus ${districtFor(stop)}`,
  });
  for (const d of opts.danger || []) places.push({
    id: d.id, name: d.name, kind: 'danger', category: 'danger',
    point: { ...d.point }, major: true, keywords: 'danger gang hatch underworld',
  });
  return [...places, ...roadPlaces(roads)];
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Ranked search over buildings + bus stops + roads. Category chip and query
 * combine; an empty query returns the category set in place order. */
export function searchMapPlaces(places: MapPlace[], query: string, category: FullMapCategory): MapPlace[] {
  const inCategory = places.filter(p => category === 'all' || p.category === category);
  const q = norm(query);
  if (!q) return inCategory;
  const terms = q.split(' ');
  const scored: { place: MapPlace; score: number }[] = [];
  for (const place of inCategory) {
    const name = norm(place.name), hay = `${name} ${norm(place.keywords)} ${norm(categoryLabel(place.category))}`;
    if (!terms.every(t => hay.includes(t))) continue;
    const score = name.startsWith(q) ? 0 : name.includes(q) ? 1
      : terms.some(t => name.split(' ').some(w => w.startsWith(t))) ? 2 : 3;
    scored.push({ place, score });
  }
  return scored.sort((a, b) => a.score - b.score || a.place.name.localeCompare(b.place.name)).map(s => s.place);
}
export const matchesFilter = (place: MapPlace, query: string, category: FullMapCategory, matchIds?: Set<string>) =>
  matchIds ? matchIds.has(place.id)
    : (category === 'all' || place.category === category) && searchMapPlaces([place], query, 'all').length > 0;

export interface LabelBox { id: string; x: number; y: number; w: number; h: number; dim: boolean }
export const labelBoxSize = (name: string) => ({
  w: Math.min(190, 34 + name.length * 6.4), h: 25,
});

/**
 * Zoom-aware declutter in screen space. Candidates are priority-ordered
 * (selected > home/waypoint > search/category matches > majors > rest);
 * a label is placed only if its bbox clears every placed bbox. Non-matching
 * labels may still appear at higher zoom, flagged dim. At fit-zoom only
 * majors/matches compete; zooming in admits homes then everything.
 */
export function declutterLabels(
  places: MapPlace[],
  opts: {
    zoom: number; query?: string; category?: FullMapCategory;
    selectedId?: string; homeId?: string; waypointId?: string;
    project: (p: Point) => Point; viewport: { width: number; height: number };
  },
): LabelBox[] {
  const filtering = !!(opts.query || '').trim() || (!!opts.category && opts.category !== 'all');
  const matchIds = new Set(searchMapPlaces(places, opts.query || '', opts.category || 'all').map(p => p.id));
  const priority = (p: MapPlace) =>
    p.id === opts.selectedId ? 0
    : opts.waypointId && (p.id === opts.waypointId || p.buildingId === opts.waypointId) ? 1
    : p.id === opts.homeId ? 2 : filtering && matchIds.has(p.id) ? 3 : p.major ? 4 : 5;
  const admitted = (p: MapPlace) => {
    if (priority(p) <= 2) return true;
    if (filtering && matchIds.has(p.id)) return true;
    // Roads are named by the dedicated road-name layer (roadNameLabels);
    // a pill only for the selected/searched road (handled above).
    if (p.kind === 'road') return false;
    if (p.kind === 'bus-stop') return opts.zoom >= 0.65;
    if (opts.zoom >= 0.85) return true;
    if (opts.zoom >= 0.5) return p.major || p.category !== 'homes';
    if (opts.zoom >= 0.34) return p.major || (filtering && matchIds.has(p.id));
    return p.major;
  };
  const candidates = places.filter(admitted)
    .sort((a, b) => priority(a) - priority(b) || a.name.localeCompare(b.name));
  const placed: LabelBox[] = [];
  for (const place of candidates) {
    const at = opts.project(place.point);
    if (at.x < -80 || at.y < -40 || at.x > opts.viewport.width + 80 || at.y > opts.viewport.height + 40) continue;
    const { w, h } = labelBoxSize(place.name);
    const box: LabelBox = {
      id: place.id, x: at.x - w / 2, y: at.y - h - 7, w, h,
      dim: filtering && !matchIds.has(place.id),
    };
    const collides = placed.some(l =>
      box.x < l.x + l.w + 4 && box.x + box.w + 4 > l.x &&
      box.y < l.y + l.h + 3 && box.y + box.h + 3 > l.y);
    if (!collides) placed.push(box);
  }
  return placed;
}

const NIGHT_HOURS: Record<string, [number, number, string]> = {
  bar: [960, 1440, '16:00–24:00'], pub: [1080, 1560, '18:00–02:00'], nightclub: [1200, 1680, '20:00–04:00'],
};
const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Open/closed + hours label for the place card and tooltip. */
export function openStatus(place: Pick<MapPlace, 'id' | 'kind' | 'buildingId'>, minutes: number, homeId?: string):
  { open: boolean; label: string } {
  const minute = ((minutes % 1440) + 1440) % 1440;
  if (place.kind === 'road') return { open: true, label: 'Open road · all hours' };
  if (place.kind === 'bus-stop') return { open: true, label: 'Bus stop · school-bus hours' };
  if (place.kind === 'danger') return { open: minute >= 1200 || minute < 360, label: 'Danger · active after dark' };
  if (place.buildingId === homeId || place.kind === 'home' || place.kind === 'playerhome')
    return { open: true, label: 'Home · always open to you' };
  if (['hospital', 'police', 'firestation'].includes(place.buildingId || ''))
    return { open: true, label: 'Open 24 hours' };
  const night = NIGHT_HOURS[place.buildingId || ''];
  if (night) {
    const open = minute >= night[0] && minute < Math.min(1440, night[1]) || night[1] > 1440 && minute < night[1] - 1440;
    return { open, label: `${open ? 'Open now' : 'Closed'} · ${night[2]}` };
  }
  if (['school', 'college'].includes(place.buildingId || '')) {
    const open = minute >= 510 && minute < 870;
    return { open, label: `${open ? 'Open now' : 'Closed'} · 08:30–14:30` };
  }
  if (place.buildingId === 'mandir' || place.buildingId === 'masjid') {
    const open = [[390, 570], [750, 930], [1140, 1320]].some(([a, b]) => minute >= a && minute < b);
    return { open, label: `${open ? 'Prayer window open' : 'Between prayer windows'} · 06:30–09:30, 12:30–15:30, 19:00–22:00` };
  }
  const open = minute >= 360 && minute < 1320;
  return { open, label: open ? 'Open now · 06:00–22:00' : `Closed · opens ${clock(360)} (06:00–22:00)` };
}

export const distanceSteps = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export function etaLabel(steps: number): string {
  const walk = Math.max(1, Math.round(steps / 12));
  const taxi = Math.max(1, Math.round(steps / 45));
  return `${Math.round(steps)} steps · ~${walk} min walk · ~${taxi} min taxi`;
}
export function nearestBuildingId(place: MapPlace, buildings: Building[]): string | undefined {
  if (place.buildingId) return place.buildingId;
  return [...buildings].sort((a, b) => distanceSteps(place.point, a.door) - distanceSteps(place.point, b.door))[0]?.id;
}

export interface RadarMarker { id: string; layer: RadarLayer; point: Point; label: string; police?: boolean; pursuing?: boolean }
/** Radar markers from live state slices; toggles filter, counts are pre-filter. */
export function radarMarkers(input: {
  incidents?: { id: string; x: number; y: number; zone: string; status?: string; kind?: string }[];
  potholes?: Point[];
  vehicles?: { id: string; name: string; x: number; y: number; zone: string; kind?: string; driver?: string }[];
  people?: { id: string; name: string; x: number; y: number; zone: string; job?: string; pursuing?: boolean }[];
  busStops?: BusStop[];
  selfId?: string;
}): { markers: RadarMarker[]; counts: Record<RadarLayer, number> } {
  const markers: RadarMarker[] = [];
  for (const i of input.incidents || [])
    if (i.zone === 'town' && !/resolved|closed|done|complete/i.test(i.status || ''))
      markers.push({ id: `incident:${i.id}`, layer: 'incidents', point: { x: i.x, y: i.y }, label: `Incident · ${i.kind || 'alert'}` });
  (input.potholes || []).forEach((p, n) =>
    markers.push({ id: `pothole:${n}`, layer: 'incidents', point: { x: p.x, y: p.y }, label: 'Pothole / roadwork' }));
  for (const v of input.vehicles || [])
    if (v.zone === 'town') markers.push({
      id: `vehicle:${v.id}`, layer: v.kind === 'school_bus' || v.kind === 'taxi' ? 'transit' : 'vehicles',
      point: { x: v.x, y: v.y }, label: v.name,
    });
  for (const p of input.people || [])
    if (p.zone === 'town' && p.id !== input.selfId)
      markers.push({ id: `person:${p.id}`, layer: 'people', point: { x: p.x, y: p.y }, label: p.name, police: p.job === 'Police officer', pursuing: p.pursuing });
  for (const s of input.busStops || [])
    markers.push({ id: `transit:${s.id}`, layer: 'transit', point: { x: s.x, y: s.y }, label: s.name });
  const counts: Record<RadarLayer, number> = { incidents: 0, vehicles: 0, people: 0, transit: 0 };
  for (const m of markers) counts[m.layer]++;
  return { markers, counts };
}
export const visibleRadar = (markers: RadarMarker[], radar: Record<RadarLayer, boolean>) =>
  markers.filter(m => radar[m.layer]);

export const headingDegrees = (facing: string) =>
  ({ up: -90, north: -90, right: 0, east: 0, down: 90, south: 90, left: 180, west: 180 } as Record<string, number>)[facing] ?? 90;
