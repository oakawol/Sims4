import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createState, TOWN } from '../shared/world';
import { declutterMapLabels, filterMapPlaces, indoreMapsHtml, indoreMapsState, mapCategoryOf, placeOpenStatus, resetIndoreMapsState } from '../client/indore-maps-ui';
import { buildingWaypoint } from '../client/navigation';

function setup() {
  const state = createState();
  const player = { ...structuredClone(state.npcs.rahul), id: 'maps-player', name: 'Navigator', zone: 'town', home: 'playerhome', x: 50, y: 95, online: true };
  state.players[player.id] = player;
  return { state, player };
}
beforeEach(() => resetIndoreMapsState());

describe('Indore Maps', () => {
  it('renames the map app to Indore Maps with Google blue', () => {
    const ui = readFileSync('client/ui.ts', 'utf8');
    expect(ui).toContain("{ id: 'map', label: 'Indore Maps', title: 'Indore Maps'");
    expect(ui).toContain("color: '#1a73e8'");
    expect(ui).not.toContain("title: 'Town map'");
  });

  it('search filters by name, kind and area in real time', () => {
    const { player } = setup();
    expect(filterMapPlaces(TOWN.buildings, 'hospital', 'all', player).map(b => b.id)).toContain('hospital');
    expect(filterMapPlaces(TOWN.buildings, 'rajwada', 'all', player).length).toBeGreaterThan(3);
    expect(filterMapPlaces(TOWN.buildings, 'sarafa', 'all', player).map(b => b.id)).toContain('bar');
    expect(filterMapPlaces(TOWN.buildings, 'zzzz', 'all', player)).toEqual([]);
  });

  it('category chips group food, civic, shops and homes', () => {
    const { player } = setup();
    const food = filterMapPlaces(TOWN.buildings, '', 'food', player).map(b => b.id);
    expect(food).toEqual(['cafe']); // Food & Chai = Aangan only; Joshi Jewellery is shopping
    const civic = filterMapPlaces(TOWN.buildings, '', 'civic', player).map(b => b.id);
    expect(civic).toEqual(expect.arrayContaining(['office', 'bank', 'police', 'hospital', 'firestation', 'election_bhavan', 'community_aid', 'mayor_house']));
    const shops = filterMapPlaces(TOWN.buildings, '', 'shops', player).map(b => b.id);
    expect(shops).toEqual(expect.arrayContaining(['grocer', 'poha', 'showroom', 'garage', 'pharmacy', 'tailor', 'gunshop']));
    const homes = filterMapPlaces(TOWN.buildings, '', 'homes', player);
    expect(homes.map(b => b.id)).toContain('playerhome');
    expect(homes.every(b => mapCategoryOf(b, player) === 'homes')).toBe(true);
  });

  it('declutters labels: majors only at 1x, more when zoomed, never overlapping', () => {
    const { player } = setup();
    const at1 = declutterMapLabels(TOWN.buildings, { zoom: 1, homeId: player.home, player });
    expect(at1.length).toBeLessThan(TOWN.buildings.length);
    expect(at1.map(l => l.id)).toContain('playerhome');
    const zoomed = declutterMapLabels(TOWN.buildings, { zoom: 2.5, homeId: player.home, player });
    expect(zoomed.length).toBeGreaterThan(at1.length);
    for (const labels of [at1, zoomed]) {
      for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i], b = labels[j];
        const overlap = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        expect(overlap, `${a.name} overlaps ${b.name}`).toBe(false);
      }
    }
    const searched = declutterMapLabels(TOWN.buildings, { zoom: 1, query: 'hospital', player });
    expect(searched.map(l => l.id)).toEqual(['hospital']);
  });

  it('renders search pill, chips, GPS dot, controls and bottom sheet', () => {
    const { state, player } = setup();
    const html = indoreMapsHtml(state, player);
    expect(html).toContain('Search Indore Maps...');
    for (const label of ['All', 'Food &amp; Chai', 'Civic &amp; Work', 'Shops &amp; Auto', 'Homes']) expect(html).toContain(label);
    expect(html).toContain('imaps-gps');
    expect(html).toContain('data-action="map-zoom-in"');
    expect(html).toContain('data-action="map-recenter"');
    expect(html).toContain(`Explore Indore (${TOWN.buildings.length} places)`);
    expect(html).toContain('data-action="waypoint" data-id="playerhome"');
  });

  it('place card shows status, distance, Directions and Call Taxi; route syncs', () => {
    const { state, player } = setup();
    state.minutes = 10 * 60;
    indoreMapsState.selectedId = 'hospital';
    const html = indoreMapsHtml(state, player, buildingWaypoint('hospital'));
    expect(html).toContain('Indore Community Hospital');
    expect(html).toContain('Rajwada · North Indore');
    expect(html).toContain('Open 24 hours');
    expect(html).toMatch(/\d+ steps · \d+ min walk/);
    expect(html).toContain('➤ Directions');
    expect(html).toContain('Clear Pin');
    expect(html).toContain('data-map-route');
    expect(html).toContain('data-map-waypoint');
    indoreMapsState.selectedId = 'cafe';
    const cafe = indoreMapsHtml(state, player);
    expect(cafe).toContain('data-action="book-taxi" data-destination-id="cafe"');
    expect(placeOpenStatus(TOWN.buildings.find(b => b.id === 'cafe')!, 23 * 60, player).open).toBe(true); // Aangan till midnight
  });

  it('keeps ephemeral state across re-renders', () => {
    const { state, player } = setup();
    indoreMapsState.query = 'kirana';
    indoreMapsState.category = 'shops';
    indoreMapsState.zoom = 2;
    const first = indoreMapsHtml(state, player);
    const second = indoreMapsHtml(state, player);
    expect(first).toContain('value="kirana"');
    expect(second).toContain('Gupta Kirana');
    expect(indoreMapsState.zoom).toBe(2);
  });
});
