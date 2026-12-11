import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { building, createState, TOWN } from '../shared/world';
import { findPath, GPS_TURN_PENALTY } from '../shared/pathfinding';
import {
  buildMapPlaces, declutterLabels, districtFor, districtWatermarks, etaLabel, fullMapCategoryOf,
  fullMapState, FULL_MAP_CATEGORIES, nearestBuildingId, openStatus, radarMarkers,
  resetFullMapState, roadNameLabels, searchMapPlaces, subtitleFor, visibleRadar,
} from '../client/full-map-logic';
import {
  buildingWaypoint, navigationRouteStats, navigationView, resetNavigationRouteCache,
  townNavigationView, trimRoute,
} from '../client/navigation';
import { indoreMapsHtml, resetIndoreMapsState } from '../client/indore-maps-ui';
import type { Actor } from '../shared/types';

const places = () => buildMapPlaces(TOWN.buildings, TOWN.busStops, TOWN.roads, { homeId: 'playerhome' });

beforeEach(() => { resetFullMapState(); resetNavigationRouteCache(); resetIndoreMapsState(); });

describe('full-screen map logic', () => {
  it('has the six category chips and maps places into them', () => {
    expect(FULL_MAP_CATEGORIES.map(c => c.label)).toEqual(
      ['All', 'Food & Nightlife', 'Civic & Emergency', 'Jobs & Campus', 'Homes & Apts', 'Danger']);
    const byId = new Map(places().map(p => [p.id, p]));
    expect(byId.get('cafe')!.category).toBe('food');
    expect(byId.get('nightclub')!.category).toBe('food');
    expect(byId.get('hospital')!.category).toBe('civic');
    expect(byId.get('police')!.category).toBe('civic');
    expect(byId.get('office')!.category).toBe('jobs');
    expect(byId.get('school')!.category).toBe('jobs');
    expect(byId.get('playerhome')!.category).toBe('homes');
    expect(byId.get('gunshop')!.category).toBe('danger');
    expect(fullMapCategoryOf(building('home_market')!)).toBe('homes');
    // Every building lands in exactly one non-All category.
    for (const b of TOWN.buildings) expect(fullMapCategoryOf(b, 'playerhome')).not.toBe('all');
  });

  it('searches buildings, bus stops and roads, combined with the chip', () => {
    const all = places();
    expect(searchMapPlaces(all, 'hospital', 'all').map(p => p.id)).toContain('hospital');
    expect(searchMapPlaces(all, 'bus stop', 'all').length).toBe(TOWN.busStops.length);
    expect(searchMapPlaces(all, 'avenue', 'all').every(p => p.kind === 'road')).toBe(true);
    // Search uses the real TOWN.roads names, not invented avenue labels.
    expect(searchMapPlaces(all, 'avenue 76', 'all').map(p => p.name)).toContain('Indore Expressway');
    expect(searchMapPlaces(all, 'Indore Expressway', 'all')[0]).toMatchObject({ id: 'road:indore-expressway', name: 'Indore Expressway', kind: 'road' });
    expect(searchMapPlaces(all, 'rajwada marg', 'all')[0].name).toBe('Rajwada Marg');
    expect(searchMapPlaces(all, 'AB Road', 'all')[0].name).toBe('AB Road');
    expect(searchMapPlaces(all, 'bhawarkuan', 'all')[0].name).toBe('Bhawarkuan Main Rd');
    const roadPlaces = all.filter(p => p.kind === 'road');
    expect(roadPlaces.map(p => p.name).sort()).toEqual(TOWN.roads.map(r => r.name).sort());
    expect(roadPlaces.map(p => p.id).sort()).toEqual(TOWN.roads.map(r => `road:${r.id}`).sort());
    expect(searchMapPlaces(all, '', 'food').every(p => p.category === 'food')).toBe(true);
    expect(searchMapPlaces(all, 'hospital', 'food')).toEqual([]);
    expect(searchMapPlaces(all, 'zzzz', 'all')).toEqual([]);
    // Name-prefix matches rank first.
    expect(searchMapPlaces(all, 'indore', 'all')[0].name.toLowerCase()).toMatch(/^indore/);
  });

  it('subtitle carries district and coordinates on the 240x180 map', () => {
    expect(TOWN.width).toBe(240); expect(TOWN.height).toBe(180);
    expect(districtFor({ x: 90, y: 20 })).toContain('Center Commercial');
    expect(districtFor({ x: 220, y: 145 })).toContain('East Tech');
    expect(subtitleFor({ x: 90.4, y: 20.6 })).toBe('Center Commercial · North Indore · 90, 21');
  });

  it('declutters glass labels by zoom with collision boxes and dimmed non-matches', () => {
    const project = (p: { x: number; y: number }) => ({ x: p.x * 4, y: p.y * 4 });
    const viewport = { width: 960, height: 720 };
    const fit = declutterLabels(places(), { zoom: 0.25, project, viewport, homeId: 'playerhome' });
    const zoomed = declutterLabels(places(), {
      zoom: 1.2, project: p => ({ x: p.x * 19.2, y: p.y * 19.2 }),
      viewport: { width: 4608, height: 3456 }, homeId: 'playerhome',
    });
    expect(fit.length).toBeLessThan(places().length);
    expect(fit.map(l => l.id)).toContain('playerhome');
    expect(zoomed.length).toBeGreaterThan(fit.length);
    for (const labels of [fit, zoomed])
      for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i], b = labels[j];
        expect(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y,
          `${a.id} overlaps ${b.id}`).toBe(false);
      }
    const searched = declutterLabels(places(), {
      zoom: 1.2, query: 'hospital', project: p => ({ x: p.x * 19.2, y: p.y * 19.2 }),
      viewport: { width: 4608, height: 3456 },
    });
    expect(searched.find(l => l.id === 'hospital')!.dim).toBe(false);
    expect(searched.filter(l => l.dim).length).toBeGreaterThan(0);
    const selected = declutterLabels(places(), { zoom: 0.2, selectedId: 'home_lake', project, viewport });
    expect(selected.map(l => l.id)).toContain('home_lake');
  });

  it('road-name labels + district watermarks are zoom-aware overview layers', () => {
    const viewport = { width: 960, height: 720 };
    const project = (zoom: number) => (p: { x: number; y: number }) =>
      ({ x: p.x * 16 * zoom, y: p.y * 16 * zoom });
    // Fit/overview zoom: one staggered label per named avenue.
    const fit = roadNameLabels(TOWN.roads, { zoom: 0.25, project: project(0.25), viewport });
    expect(fit).toHaveLength(TOWN.roads.length);
    expect(fit.map(l => l.name).sort()).toEqual(TOWN.roads.map(r => r.name).sort());
    expect(new Set(fit.map(l => l.angle))).toEqual(new Set([0, -90]));
    // Mid zoom admits every second anchor; street zoom every anchor.
    const wide = { width: 100000, height: 100000 };
    const mid = roadNameLabels(TOWN.roads, { zoom: 0.6, project: project(0.6), viewport: wide });
    const street = roadNameLabels(TOWN.roads, { zoom: 1.2, project: project(1.2), viewport: wide });
    expect(mid.length).toBeGreaterThan(fit.length);
    expect(street).toHaveLength(TOWN.roads.reduce((n, r) => n + r.labelAnchors!.length, 0));
    // Font grows with zoom but is capped; labels cull outside the viewport.
    expect(street[0].fontSize).toBeGreaterThan(fit[0].fontSize);
    expect(street[0].fontSize).toBeLessThanOrEqual(13.5);
    expect(roadNameLabels(TOWN.roads, {
      zoom: 1.2, project: project(1.2), viewport: { width: 10, height: 10 },
    }).length).toBeLessThan(street.length);
    // A selected/searched road shows all its anchors, highlighted, even at fit.
    const selected = roadNameLabels(TOWN.roads, {
      zoom: 0.25, project: project(0.25), viewport, selectedRoadId: 'indore-expressway',
    }).filter(l => l.roadId === 'indore-expressway');
    expect(selected).toHaveLength(TOWN.roads.find(r => r.id === 'indore-expressway')!.labelAnchors!.length);
    expect(selected.every(l => l.selected && l.opacity === 1)).toBe(true);
    // Roads get no duplicate pill label unfiltered; a searched road does.
    const zoomedPills = declutterLabels(places(), {
      zoom: 1.2, project: project(1.2), viewport: wide, homeId: 'playerhome',
    });
    expect(zoomedPills.some(l => l.id.startsWith('road:'))).toBe(false);
    const searchedPills = declutterLabels(places(), {
      zoom: 0.25, query: 'Indore Expressway', project: project(0.25), viewport,
    });
    expect(searchedPills.map(l => l.id)).toContain('road:indore-expressway');

    // District watermarks: full alpha at fit, fading out, gone zoomed in.
    const marks = districtWatermarks(TOWN.districts, { zoom: 0.25, project: project(0.25), viewport });
    expect(marks.map(m => m.name).sort()).toEqual(TOWN.districts!.map(d => d.name).sort());
    for (const mark of marks)
      expect(mark.opacity).toBeCloseTo(TOWN.districts!.find(d => mark.id.endsWith(d.id))!.alpha);
    const faded = districtWatermarks(TOWN.districts, { zoom: 0.65, project: project(0.65), viewport: wide });
    expect(faded.length).toBe(TOWN.districts!.length);
    expect(faded[0].opacity).toBeLessThan(marks[0].opacity);
    expect(faded[0].fontSize).toBeGreaterThanOrEqual(marks[0].fontSize);
    expect(districtWatermarks(TOWN.districts, { zoom: 0.9, project: project(0.9), viewport: wide })).toEqual([]);
    expect(districtWatermarks(undefined, { zoom: 0.25, project: project(0.25), viewport })).toEqual([]);
  });

  it('open status, distance ETA and taxi destination', () => {
    const byId = new Map(places().map(p => [p.id, p]));
    expect(openStatus(byId.get('hospital')!, 3 * 60).label).toContain('24 hours');
    expect(openStatus(byId.get('cafe')!, 23 * 60).open).toBe(true); // Aangan 06:00-24:00
    expect(openStatus(byId.get('cafe')!, 23 * 60).label).toContain('06:00–24:00');
    expect(openStatus(byId.get('cafe')!, 10 * 60).open).toBe(true);
    expect(openStatus(byId.get('nightclub')!, 23 * 60).open).toBe(true);
    expect(openStatus(byId.get('playerhome')!, 3 * 60, 'playerhome').open).toBe(true);
    expect(openStatus(byId.get('school')!, 10 * 60).label).toContain('08:30–14:30');
    expect(etaLabel(120)).toBe('120 steps · ~10 min walk · ~3 min taxi');
    const road = places().find(p => p.kind === 'road')!;
    expect(nearestBuildingId(road, TOWN.buildings)).toBeTruthy();
    expect(nearestBuildingId(byId.get('cafe')!, TOWN.buildings)).toBe('cafe');
  });

  it('radar layers default ON, count live markers and toggle off', () => {
    expect(fullMapState.radar).toEqual({ incidents: true, vehicles: true, people: true, transit: true });
    const { markers, counts } = radarMarkers({
      incidents: [
        { id: 'a', x: 10, y: 10, zone: 'town', status: 'active', kind: 'fire' },
        { id: 'b', x: 10, y: 10, zone: 'town', status: 'resolved', kind: 'fire' },
        { id: 'c', x: 1, y: 1, zone: 'cafe', status: 'active', kind: 'crime' },
      ],
      potholes: [{ x: 30, y: 30 }],
      vehicles: [
        { id: 'v1', name: 'Car', x: 5, y: 5, zone: 'town', kind: 'car' },
        { id: 'bus', name: 'Indore School Bus', x: 6, y: 6, zone: 'town', kind: 'school_bus' },
      ],
      people: [
        { id: 'me', name: 'Me', x: 1, y: 1, zone: 'town' },
        { id: 'cop', name: 'Cop', x: 2, y: 2, zone: 'town', job: 'Police officer', pursuing: true },
        { id: 'in', name: 'Indoor', x: 2, y: 2, zone: 'cafe' },
      ],
      busStops: TOWN.busStops, selfId: 'me',
    });
    expect(counts.incidents).toBe(2);
    expect(counts.vehicles).toBe(1);
    expect(counts.people).toBe(1);
    expect(counts.transit).toBe(TOWN.busStops.length + 1);
    expect(markers.find(m => m.id === 'person:cop')).toMatchObject({ police: true, pursuing: true });
    const noPeople = visibleRadar(markers, { ...fullMapState.radar, people: false });
    expect(noPeople.some(m => m.layer === 'people')).toBe(false);
    expect(noPeople.length).toBe(markers.length - 1);
  });

  it('state persists across re-renders (query/category/selection/radar/pan/zoom/focus)', () => {
    Object.assign(fullMapState, {
      query: 'kirana', category: 'jobs', selectedId: 'grocer', zoom: 0.8,
      pan: { x: 60, y: 90 }, searchFocused: true, caret: 3,
    });
    fullMapState.radar.people = false;
    const ui = readFileSync('client/full-map-ui.ts', 'utf8');
    // DOM built once, mutated in place: the search node is never rebuilt.
    expect(ui).toContain('built ONCE');
    expect(ui.match(/this\.element\.innerHTML/g)).toHaveLength(1); // constructor only
    expect(fullMapState.query).toBe('kirana');
    expect(fullMapState.pan).toEqual({ x: 60, y: 90 });
    expect(fullMapState.searchFocused).toBe(true);
  });

  it('wires M, search-typing and Escape-clear-then-close, INDORE MAPS glass UI', () => {
    const scene = readFileSync('client/scene.ts', 'utf8');
    const ui = readFileSync('client/full-map-ui.ts', 'utf8');
    const css = readFileSync('client/full-map.css', 'utf8');
    expect(scene).toContain("keydown-M");
    expect(scene).toContain('handleEscape()');
    expect(ui).toContain('INDORE MAPS');
    expect(ui).toContain("e.key === 'm' || e.key === 'M'");
    expect(ui).toContain('stopPropagation');
    expect(ui).toContain('Call Taxi'); expect(ui).toContain('Clear Pin'); expect(ui).toContain('◎ Center');
    expect(css).toContain('.fmap-label');
    // Named roads + district watermarks wired into the M overlay (DOM
    // equivalents of createRoadNameLabels/createDistrictWatermarks),
    // fed by the real TOWN.roads / TOWN.districts data.
    expect(ui).toContain('roadNameLabels(TOWN.roads');
    expect(ui).toContain('districtWatermarks(TOWN.districts');
    expect(ui).toContain('fmap-road-layer'); expect(ui).toContain('fmap-district-layer');
    expect(css).toContain('.fmap-road-label'); expect(css).toContain('.fmap-district-watermark');
    expect(css).toContain('backdrop-filter');
    expect(css).toContain('@keyframes fmap-gps-pulse');
    expect(css).toContain('.fmap-route-glow');
    expect(scene).not.toContain("setBackgroundColor('#10222cf0')");
  });
});

function routeSetup() {
  const state = createState();
  const player: Actor = {
    ...structuredClone(state.npcs.rahul), id: 'gps-player', name: 'Navigator',
    zone: 'town', home: 'playerhome', x: 20, y: 28, online: true, facing: 'right',
  };
  state.players[player.id] = player;
  return { state, player };
}

describe('GPS route stability', () => {
  it('trims the same sticky route as the player progresses (no recompute, no flip)', () => {
    const { state, player } = routeSetup();
    const wp = buildingWaypoint('office')!;
    const first = navigationView(state, player, wp);
    expect(first.route.length).toBeGreaterThan(2);
    expect(navigationRouteStats.computations).toBe(1);
    let previousDistance = first.distance!;
    const corners = first.route.slice(1).map(p => `${p.x},${p.y}`);
    // Walk corner to corner, with small off-line jitter like real movement.
    for (const corner of first.route.slice(1, -1)) {
      player.x = corner.x + 0.4; player.y = corner.y - 0.3;
      const view = navigationView(state, player, wp);
      expect(navigationRouteStats.computations).toBe(1);
      expect(view.distance!).toBeLessThan(previousDistance + 2);
      previousDistance = view.distance!;
      // Remaining corners are a suffix of the original route: never a flip
      // to an alternate equal-cost leg.
      // Every remaining point lies on an original segment (the first may be
      // the projection of the jittered player onto that segment).
      for (const point of view.route.slice(1)) {
        const onOriginal = first.route.slice(1).some((b, i) => {
          const a = first.route[i];
          const cross = (point.x - a.x) * (b.y - a.y) - (point.y - a.y) * (b.x - a.x);
          return Math.abs(cross) < 1e-6
            && point.x >= Math.min(a.x, b.x) - 1e-6 && point.x <= Math.max(a.x, b.x) + 1e-6
            && point.y >= Math.min(a.y, b.y) - 1e-6 && point.y <= Math.max(a.y, b.y) + 1e-6;
        });
        expect(onOriginal, `${point.x},${point.y} on original route`).toBe(true);
      }
      void corners;
    }
    // Repeated calls from the same spot are byte-identical.
    const a = navigationView(state, player, wp).route;
    const b = navigationView(state, player, wp).route;
    expect(a).toEqual(b);
    expect(navigationRouteStats.computations).toBe(1);
  });

  it('reroutes only on waypoint change, zone change, or >8 tiles off-route', () => {
    const { state, player } = routeSetup();
    const office = buildingWaypoint('office')!;
    navigationView(state, player, office);
    expect(navigationRouteStats.computations).toBe(1);
    // Small detour within 8 tiles: still sticky.
    player.x += 3; player.y += 3;
    navigationView(state, player, office);
    expect(navigationRouteStats.computations).toBe(1);
    // >8 tiles off-route: reroute.
    player.x = 20; player.y = 160;
    navigationView(state, player, office);
    expect(navigationRouteStats.computations).toBe(2);
    // Waypoint change: reroute even standing on the old route.
    navigationView(state, player, buildingWaypoint('hospital')!);
    expect(navigationRouteStats.computations).toBe(3);
    // Zone change (step indoors): new leg to the exit.
    Object.assign(player, { zone: 'playerhome', x: 12, y: 12 });
    const indoor = navigationView(state, player, buildingWaypoint('hospital')!);
    expect(indoor.route.length).toBeGreaterThan(0);
    expect(navigationRouteStats.computations).toBe(4);
  });

  it('minimap, full map and phone Indore Maps share the same town route', () => {
    const { state, player } = routeSetup();
    const wp = buildingWaypoint('office')!;
    const minimap = navigationView(state, player, wp);          // scene/minimap
    const fullMap = townNavigationView(state, player, wp);      // M full map
    expect(fullMap.route).toEqual(minimap.route);
    expect(navigationRouteStats.computations).toBe(1);
    const html = indoreMapsHtml(state, player, wp);             // phone app
    const polyline = html.match(/data-map-route points="([^"]+)"/)?.[1] || '';
    const phonePoints = polyline.split(' ').map(pair => pair.split(',').map(Number));
    expect(phonePoints.length).toBe(minimap.route.length);
    phonePoints.forEach(([x, y], i) => {
      expect(x).toBeCloseTo(minimap.route[i].x, 5);
      expect(y).toBeCloseTo(minimap.route[i].y, 5);
    });
    expect(navigationRouteStats.computations).toBe(1);
  });

  it('turn penalty 1.5 prefers straight legs; facing breaks the first step', () => {
    expect(GPS_TURN_PENALTY).toBe(1.5);
    const turns = (pts: { x: number; y: number }[]) => {
      let t = 0, prev = '';
      for (let i = 1; i < pts.length; i++) {
        const d = `${Math.sign(pts[i].x - pts[i - 1].x)},${Math.sign(pts[i].y - pts[i - 1].y)}`;
        if (prev && d !== prev) t++;
        prev = d;
      }
      return t;
    };
    const from = { x: 20, y: 28 }, to = { x: 150, y: 100 };
    const plain = findPath('town', from, to);
    const penalised = findPath('town', from, to, undefined, false,
      { turnPenalty: GPS_TURN_PENALTY, facing: 'right' });
    expect(penalised.length).toBeGreaterThan(0);
    expect(turns(penalised)).toBeLessThan(turns(plain));
    // Facing the goal: first step goes that way instead of reversing.
    const east = findPath('town', { x: 34, y: 76 }, { x: 90, y: 76 }, undefined, false,
      { turnPenalty: GPS_TURN_PENALTY, facing: 'right' });
    expect(east[1].x).toBeGreaterThan(east[0].x);
  });

  it('trimRoute keeps progress monotonic and ignores a parallel return leg', () => {
    const route = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 4 }, { x: 0, y: 4 }];
    const nearStart = trimRoute(route, { x: 5, y: 2.6 }, 0);
    // Closer to the return leg (y=4) than the outbound (y=0) by <2 tiles:
    // earliest segment wins, route is not skipped.
    expect(nearStart.progress).toBe(0);
    expect(nearStart.route.at(-1)).toEqual({ x: 0, y: 4 });
    const progressed = trimRoute(route, { x: 50, y: 2 }, 1);
    expect(progressed.progress).toBe(1);
    expect(progressed.offRoute).toBeLessThan(0.1);
    const far = trimRoute(route, { x: 25, y: 30 }, 0);
    expect(far.offRoute).toBeGreaterThan(8);
  });
});
