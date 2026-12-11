import { describe, expect, it } from 'vitest';
import {
  building, createState, FAMILY_HOME_IDS, FURNITURE_CATALOG, FURNITURE_PRICES,
  migrateLayouts, migrateTownLayout, TOWN, TOWN_LAYOUT_VERSION, TOWN_ZONES,
  zoneOfBuilding,
} from '../shared/world';
import { APARTMENT_BUILDING_IDS, flatZones } from '../shared/flats';
import { sleepCapacity } from '../shared/beds';
import { EDUCATION_SEAT_CAPACITY } from '../shared/education-district';
import { businessParkingLot, BUSINESS_LOT_IDS } from '../shared/parking';
import { Simulation } from '../shared/sim';

const zone = (id: string) => zoneOfBuilding(building(id)!);

describe('Phase 1 three-zone town (450-NPC blueprint)', () => {
  it('has West Residential / Center Commercial / East Tech zones', () => {
    expect(TOWN_ZONES.map(z => z.name)).toEqual([
      'West Residential', 'Center Commercial', 'East Tech',
    ]);
    // West: school/college, Aid dorm, park, mandir/masjid, apartments.
    for (const id of ['school', 'college', 'community_aid', 'rajwada', 'mandir', 'masjid',
      'playerhome', 'home_market', 'home_garden', 'home_lake',
      'kamal_apartments', 'saraswati_apartments'])
      expect(zone(id), id).toBe('west');
    // Center: Aangan, Domino/Wendy lots, Supermart, Kirana, 2 pharmacy,
    // hospital, Patel Motors, tailor, police, 3 nightlife venues.
    for (const id of ['cafe', 'dominos', 'wendys', 'supermart', 'grocer',
      'pharmacy', 'pharmacy2', 'hospital', 'garage', 'tailor', 'police',
      'bar', 'pub', 'nightclub'])
      expect(zone(id), id).toBe('center');
    // East: four tech offices and the taxi bay.
    for (const id of ['office', 'indoregram_hq', 'dilse_labs', 'indore_maps_hq', 'east_taxi_bay'])
      expect(zone(id), id).toBe('east');
    expect(building('dominos')!.name).toContain("Domino");
    expect(building('wendys')!.name).toContain("Wendy");
  });

  it('has a 4-lane divided expressway (2+2 with median) across all zones', () => {
    const expressway = TOWN.roads.find(road => road.id === 'indore-expressway')!;
    expect(expressway).toBeTruthy();
    expect(expressway.lanes).toBe(4);
    expect(expressway.lanesPerDirection).toBe(2);
    expect(expressway.divided).toBe(true);
    expect(expressway.medianWidth).toBeGreaterThan(0);
    expect(expressway.width).toBeGreaterThanOrEqual(8);
    const xs = expressway.points.map(point => point.x);
    expect(Math.min(...xs)).toBeLessThan(80);
    expect(Math.max(...xs)).toBeGreaterThan(160);
  });

  it('has iBus stops in every zone', () => {
    for (const zoneId of ['west', 'center', 'east'] as const) {
      const stops = TOWN.busStops.filter(stop => stop.zone === zoneId);
      expect(stops.length, zoneId).toBeGreaterThanOrEqual(2);
      for (const stop of stops) expect(stop.name).toContain('iBus');
    }
  });

  it('has 6+ apartment blocks with 90+ flats, each with a King bed cap 3', () => {
    expect(APARTMENT_BUILDING_IDS.length).toBeGreaterThanOrEqual(6);
    let flats = 0;
    for (const id of APARTMENT_BUILDING_IDS) {
      const zones = flatZones(id);
      flats += zones.length;
      const props = building(id)!.interior.props;
      for (const flat of zones) {
        const beds = props.filter(prop => prop.kind === 'bed' && prop.flatId === flat.id);
        expect(beds, `${id} ${flat.id}`).toHaveLength(1);
        expect(beds[0].name).toContain('King Family Double Bed');
        expect(beds[0].bedCapacity).toBe(3);
        expect(beds[0].w).toBe(2);
      }
    }
    expect(flats).toBeGreaterThanOrEqual(90);
  });

  it('has 25+ family homes sleeping 5 (king cap 3 + bunk cap 2)', () => {
    const houses = TOWN.buildings.filter(b =>
      ['home', 'playerhome'].includes(b.kind) && !APARTMENT_BUILDING_IDS.includes(b.id));
    expect(houses.length).toBeGreaterThanOrEqual(25);
    for (const id of FAMILY_HOME_IDS) {
      const props = building(id)!.interior.props;
      const king = props.find(prop => prop.bedVariant === 'king');
      const bunk = props.find(prop => prop.bedVariant === 'bunk');
      expect(king?.bedCapacity, `${id} king`).toBe(3);
      expect(bunk?.bedCapacity, `${id} bunk`).toBe(2);
      expect(sleepCapacity(props), `${id} capacity`).toBeGreaterThanOrEqual(5);
    }
    for (let i = 1; i <= 14; i++) {
      const props = building(`family_home_${i}`)!.interior.props;
      expect(sleepCapacity(props), `family_home_${i}`).toBe(5);
      expect(zone(`family_home_${i}`)).toBe('west');
    }
  });

  it('furniture catalog has King ₹750 cap 3 and Kids Bunk ₹450 cap 2', () => {
    expect(FURNITURE_PRICES.king_bed).toBe(750);
    expect(FURNITURE_PRICES.kids_bunk).toBe(450);
    expect(FURNITURE_CATALOG.king_bed).toMatchObject({ price: 750, bedCapacity: 3, w: 2 });
    expect(FURNITURE_CATALOG.kids_bunk).toMatchObject({ price: 450, bedCapacity: 2 });
  });

  it('school and college seat 50 each in larger interiors', () => {
    expect(EDUCATION_SEAT_CAPACITY).toBe(50);
    for (const id of ['school', 'college']) {
      const room = building(id)!;
      expect(room.interior.width).toBeGreaterThanOrEqual(48);
      expect(room.interior.height).toBeGreaterThanOrEqual(32);
      const desks = room.interior.props.filter(prop => prop.kind === 'desk'
        && /student desk|lecture bench desk/i.test(prop.name));
      const seats = room.interior.props.filter(prop => prop.kind === 'chair'
        && /student chair|college bench seat/i.test(prop.name));
      expect(desks.length, `${id} desks`).toBe(50);
      expect(seats.length, `${id} seats`).toBe(50);
    }
  });

  it('Community Aid dorm has 60 beds', () => {
    const beds = building('community_aid')!.interior.props
      .filter(prop => prop.kind === 'bed');
    expect(beds).toHaveLength(60);
  });

  it('east tech offices have parking lots and taxi bays', () => {
    for (const id of ['office', 'indoregram_hq', 'dilse_labs', 'indore_maps_hq', 'east_taxi_bay']) {
      expect(BUSINESS_LOT_IDS).toContain(id);
      expect(businessParkingLot(id).length, id).toBeGreaterThanOrEqual(4);
    }
  });

  it('old saves auto-upgrade, preserving ownership and cash', () => {
    const state = createState() as ReturnType<typeof createState>
      & { interiorLayoutVersion?: number };
    // Simulate a pre-Phase-1 save: old versions, 36-bed Aid dorm,
    // small school, per-member flat beds, no new buildings' furniture.
    state.interiorLayoutVersion = 16;
    state.layoutVersion = 2;
    state.furniture.community_aid = state.furniture.community_aid
      .filter(prop => !/dorm-bed(3[7-9]|[4-5]\d|60)$/.test(prop.id));
    state.furniture.school = state.furniture.school.slice(0, 20);
    delete state.furniture.kamal_apartments;
    delete state.furniture.family_home_1;
    delete state.furniture.indoregram_hq;
    const player = {
      ...structuredClone(Object.values(state.npcs)[0]),
      id: 'p1', name: 'Owner', online: true, home: 'home_sale',
      cash: 4321, bank: 9876, ownedHomes: ['home_sale'],
      zone: 'town', x: 10, y: 90, // inside the moved school footprint
    };
    state.players.p1 = player as never;
    const npcCash = state.npcs.rahul.cash;

    expect(migrateTownLayout(state)).toBe(true);
    expect(state.layoutVersion).toBe(TOWN_LAYOUT_VERSION);
    migrateLayouts(state);

    expect(state.furniture.community_aid.filter(p => p.kind === 'bed')).toHaveLength(60);
    expect(state.furniture.school.filter(p => /student desk/i.test(p.name))).toHaveLength(50);
    expect(state.furniture.kamal_apartments?.length).toBeGreaterThan(0);
    expect(state.furniture.family_home_1?.length).toBeGreaterThan(0);
    expect(state.furniture.indoregram_hq?.length).toBeGreaterThan(0);
    // Ownership and money untouched; player relocated out of the plot.
    expect(state.players.p1.cash).toBe(4321);
    expect(state.players.p1.bank).toBe(9876);
    expect(state.players.p1.ownedHomes).toEqual(['home_sale']);
    expect(state.players.p1.home).toBe('home_sale');
    expect(state.npcs.rahul.cash).toBe(npcCash);
    const school = building('school')!;
    expect(state.players.p1.x < school.x || state.players.p1.x > school.x + school.w
      || state.players.p1.y < school.y || state.players.p1.y > school.y + school.h).toBe(true);
    // Idempotent second load through the full simulation.
    const sim = new Simulation(JSON.parse(JSON.stringify(state)));
    expect(sim.state.players.p1.cash).toBe(4321);
    expect(sim.state.furniture.community_aid.filter(p => p.kind === 'bed').length)
      .toBeGreaterThanOrEqual(60);
  });
});
