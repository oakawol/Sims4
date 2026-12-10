import { describe, expect, it } from 'vitest';
import { building, createState, TOWN } from '../shared/world';
import { chooseHomeSpot, ensureHomeLiving, homeActivitySpots } from '../shared/home-life';
import { homeActivityThink } from '../shared/resident-life';
import { homeActivitySpots as spotsOf } from '../shared/home-life';
import { findPath, isOpen } from '../shared/pathfinding';
import { Simulation } from '../shared/sim';
import { isApartmentBuilding } from '../shared/flats';

const homes = TOWN.buildings.filter(b => ['home', 'playerhome', 'mayor_house'].includes(b.kind));

describe('home interiors and relaxation', () => {
  it('places the TV in front of the sofa in every house, never beside it', () => {
    for (const home of homes) {
      const props = home.interior.props;
      const sofa = props.find(p => p.kind === 'sofa')!;
      const tv = props.find(p => p.kind === 'television');
      expect(tv, home.id).toBeTruthy();
      // Centred on the sofa with one clear tile of viewing distance.
      expect(Math.abs(tv!.x + (tv!.w || 1) / 2 - (sofa.x + (sofa.w || 3) / 2)), home.id).toBeLessThanOrEqual(1.6);
      const gapNorth = sofa.y - (tv!.y + (tv!.h || 1));
      const gapSouth = tv!.y - (sofa.y + (sofa.h || 1));
      expect(Math.max(gapNorth, gapSouth), home.id).toBeCloseTo(1, 5);
    }
  });

  it('gives every house dining chairs, a bookshelf, a reading chair and a bedside table', () => {
    for (const home of homes) {
      const props = home.interior.props;
      expect(props.filter(p => /dining-chair/.test(p.id)).length, home.id).toBeGreaterThanOrEqual(2);
      expect(props.some(p => p.kind === 'shelf'), home.id).toBe(true);
      expect(props.some(p => /reading-chair|armchair/.test(p.id)), home.id).toBe(true);
      // Apartment flats furnish each quarter with wardrobe/desk instead of
      // a shared bedside table.
      if (!isApartmentBuilding(home.id)) expect(props.some(p => /bedside/.test(p.id)), home.id).toBe(true);
      expect(props.some(p => p.kind === 'wardrobe'), home.id).toBe(true);
      expect(props.some(p => p.kind === 'toilet'), home.id).toBe(true);
    }
  });

  it('keeps the exit reachable and spawn open in every house', () => {
    for (const home of homes) {
      const { spawn, props } = home.interior;
      expect(isOpen(home.id, spawn.x, spawn.y, props), home.id).toBe(true);
      expect(findPath(home.id, spawn, { x: spawn.x, y: spawn.y - 3 }, props).length, home.id).toBeGreaterThan(0);
    }
  });

  it('repairs an old save where the TV sat beside the sofa', () => {
    const state = createState();
    const props = state.furniture.home_office;
    const sofa = props.find(p => p.kind === 'sofa')!;
    const tv = props.find(p => p.kind === 'television')!;
    tv.x = sofa.x - 2; tv.y = sofa.y; tv.w = 1; // beside the sofa, old style
    expect(ensureHomeLiving(state, 'home_office', 24, 18)).toBe(true);
    expect(tv.y + (tv.h || 1)).toBe(sofa.y - 1);
    expect(Math.abs(tv.x + 1 - (sofa.x + 1.5))).toBeLessThanOrEqual(1.6);
  });

  it('offers distinct activity spots and reserves them per resident', () => {
    const state = createState();
    state.minutes = 19 * 60;
    const props = state.furniture.home_office;
    const spots = homeActivitySpots('home_office', props);
    expect(new Set(spots.map(s => s.kind))).toEqual(new Set(['tv', 'pc', 'book', 'kitchen', 'dining', 'plant', 'nap']));
    const residents = Object.values(state.npcs).filter(n => n.home === 'home_office');
    expect(residents.length).toBeGreaterThanOrEqual(3);
    const chosen = new Set<string>();
    for (const resident of residents) {
      resident.zone = 'home_office';
      const spot = chooseHomeSpot(state, resident, spots)!;
      expect(chosen.has(spot.id), `${resident.id} stacked on ${spot.id}`).toBe(false);
      chosen.add(spot.id);
      resident.homeActivity = { day: 0, watched: 0, spotId: spot.id, until: state.minutes + 60, seat: spot.point };
      resident.x = spot.point.x; resident.y = spot.point.y; resident.activity = spot.activity;
    }
    expect(chosen.size).toBe(residents.length);
  });

  it('sends housemates to different labelled activities instead of one relax spot', () => {
    const state = createState();
    state.minutes = 19 * 60 + 30;
    const goals = new Map<string, string>();
    for (const resident of Object.values(state.npcs).filter(n => n.home === 'home_office')) {
      resident.zone = 'home_office'; resident.x = 12; resident.y = 16;
      const claimed = homeActivityThink(state, resident, (a, _z, _p, activity) => goals.set(a.id, activity), false);
      expect(claimed, resident.id).toBe(true);
    }
    expect(goals.size).toBeGreaterThanOrEqual(3);
    expect(new Set(goals.values()).size).toBeGreaterThanOrEqual(2);
    for (const activity of goals.values()) {
      expect(activity).toMatch(/Watching TV on sofa|Using PC at desk|Reading a book|Making chai in kitchen|Having chai at dining table|Watering the plants|Napping on bed/);
    }
  });

  it('lets the player sit on the sofa and watch TV, use the PC and read', () => {
    const sim = new Simulation(createState());
    const player = sim.addPlayer('home-player', 'Aviral', 'male', 0x5583bc);
    const props = sim.state.furniture.playerhome;
    const sofa = props.find(p => p.kind === 'sofa')!;
    player.zone = 'playerhome'; player.x = sofa.x + 1.5; player.y = sofa.y + 1.8;
    const reply = sim.command(player.id, { type: 'interact', propId: sofa.id });
    expect(reply).toMatch(/sit on the sofa/i);
    expect(player.activity).toBe('Watching TV on sofa');
    expect(player.facing).toBe('up');
    expect(player.homeActivity?.televisionId).toBe('playerhome:flat101-television');
    expect(Math.abs(player.y - (sofa.y + 0.55))).toBeLessThan(0.01);

    const desk = props.find(p => p.kind === 'desk')!;
    player.x = desk.x + 1; player.y = desk.y + 1.8;
    expect(sim.command(player.id, { type: 'interact', propId: desk.id })).toMatch(/use the PC/i);
    expect(player.activity).toBe('Using PC at desk');

    const shelf = props.find(p => p.kind === 'shelf')!;
    player.x = shelf.x + 1; player.y = shelf.y + 1.8;
    expect(sim.command(player.id, { type: 'interact', propId: shelf.id })).toMatch(/book/i);
    expect(player.activity).toBe('Reading a book');

    const counter = props.find(p => p.id.endsWith(':flat101-kitchen-counter'))!;
    player.x = counter.x + 2; player.y = counter.y + 1.8;
    expect(sim.command(player.id, { type: 'interact', propId: counter.id })).toMatch(/chai/i);
    expect(player.activity).toBe('Making chai in kitchen');
    expect(building('playerhome')).toBeTruthy();
  });

  it('player can always stand up from the TV sofa with E or WASD', () => {
    const sim = new Simulation(createState());
    const player = sim.addPlayer('tv-player', 'Aviral', 'male', 0x5583bc);
    const props = sim.state.furniture.playerhome;
    const sofa = props.find(p => p.kind === 'sofa')!;
    player.zone = 'playerhome'; player.x = sofa.x + 1.5; player.y = sofa.y + 1.8;
    expect(sim.command(player.id, { type: 'interact', propId: sofa.id })).toMatch(/stand up/i);
    expect(player.activity).toBe('Watching TV on sofa');
    expect(player.seatedAt?.propId).toBe(sofa.id); // prompt: E · Stand up
    const seat = { x: player.x, y: player.y };
    // E again stands up and releases the reservation.
    expect(sim.command(player.id, { type: 'interact', propId: sofa.id })).toMatch(/stand up/i);
    expect(player.activity).toBe('Standing');
    expect(player.seatedAt).toBeUndefined();
    expect(player.homeActivity?.seat).toBeUndefined();
    expect(Math.hypot(player.x - seat.x, player.y - seat.y)).toBeGreaterThan(0.8);
    // Sit again, then WASD stands up immediately and movement works.
    player.x = sofa.x + 1.5; player.y = sofa.y + 1.8;
    sim.command(player.id, { type: 'interact', propId: sofa.id });
    expect(player.activity).toBe('Watching TV on sofa');
    sim.command(player.id, { type: 'move', dx: 0, dy: 1 });
    expect(player.seatedAt).toBeUndefined();
    expect(player.homeActivity?.seat).toBeUndefined();
    expect(player.activity).not.toBe('Watching TV on sofa');
    const before = { x: player.x, y: player.y };
    for (let i = 0; i < 20; i++) (sim as any).step(0.1);
    expect(Math.hypot(player.x - before.x, player.y - before.y)).toBeGreaterThan(0.3);
  });

  it('NPC stays seated watching TV for the whole reserved session', () => {
    const sim = new Simulation(createState());
    sim.state.minutes = 20 * 60;
    const sahil = sim.state.npcs['aangan_taxi'];
    const spot = spotsOf(sahil.home, sim.state.furniture[sahil.home])
      .find(s => s.kind === 'tv')!;
    sahil.zone = sahil.home; sahil.x = spot.point.x; sahil.y = spot.point.y;
    sahil.activity = spot.activity;
    sahil.needs = { ...sahil.needs, hunger: 90, water: 90, energy: 90, hygiene: 90, social: 80, health: 100 };
    sahil.homeActivity = { day: 0, watched: 0, spotId: spot.id, spotKind: 'tv',
      seat: { ...spot.point }, facing: spot.facing, seatPropId: spot.seatPropId,
      seated: true, activity: spot.activity, televisionId: spot.propId,
      until: sim.state.minutes + 50 };
    for (let i = 0; i < 45; i++) {
      (sim as any).step(1);
      expect(sahil.activity, `minute ${i}`).toBe('Watching TV on sofa');
      expect(sahil.homeActivity?.spotId).toBe(spot.id);
      expect(Math.hypot(sahil.x - spot.point.x, sahil.y - spot.point.y)).toBeLessThan(0.01);
    }
    expect(sahil.seatedAt?.propId).toBe(spot.seatPropId);
    expect(sahil.homeActivity!.watched).toBeGreaterThan(30);
  });
});
