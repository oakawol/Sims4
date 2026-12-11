import { describe, expect, it } from 'vitest';
import { ensureElection, ensureMayorSecurity, MAYOR_GUARD_IDS, MAYOR_SUV_IDS } from '../shared/elections';
import { findPath, insideBuildingFootprint, isOpen, isRoadPoint } from '../shared/pathfinding';
import { Simulation } from '../shared/sim';
import { building, migrateLayouts, STREET_PROPS, TOWN } from '../shared/world';

describe('240x180 masterplan + Mayor House relocation', () => {
  it('widens the town to 240x180 with 4-tile avenues', () => {
    expect(TOWN.width).toBe(240);
    expect(TOWN.height).toBe(180);
    for (const y of [28, 52, 76, 102, 128, 154, 172])
      expect(TOWN.roads.some(r => r.points[0].y === y && r.points[1].x >= 237), `road y=${y}`).toBe(true);
    expect(TOWN.roads.some(r => r.points[0].x === 206 && r.points[1].x === 206)).toBe(true);
    expect(isOpen('town', 230, 76)).toBe(true);
    expect(findPath('town', { x: 8, y: 76 }, { x: 230, y: 76 }).length).toBeGreaterThan(0);
  });

  it('puts Mayor House on a spacious east plot, clear of neighbours and roads', () => {
    const mayor = building('mayor_house')!;
    expect(mayor.x).toBeGreaterThanOrEqual(140); // north civic enclave
    for (const other of TOWN.buildings) {
      if (other.id === mayor.id) continue;
      const gapX = Math.max(other.x - (mayor.x + mayor.w), mayor.x - (other.x + other.w));
      const gapY = Math.max(other.y - (mayor.y + mayor.h), mayor.y - (other.y + other.h));
      expect(Math.max(gapX, gapY), `clearance from ${other.id}`).toBeGreaterThanOrEqual(4);
    }
    // Driveway + SUV bays south of the door stay off every road.
    for (const spot of [{ x: mayor.door.x - 2.2, y: mayor.door.y + 2.6 }, { x: mayor.door.x + 2.2, y: mayor.door.y + 2.6 }])
      expect(isOpen('town', spot.x, spot.y)).toBe(true);
    expect(findPath('town', mayor.door, { x: 8, y: 28 }).length).toBeGreaterThan(0);
    expect(findPath('town', mayor.door, { x: 87, y: 76 }).length).toBeGreaterThan(0);
  });

  it('keeps bank/election in their districts with routes', () => {
    expect(building('bank')!.x).toBeGreaterThanOrEqual(162);
    expect(building('election_bhavan')!.y).toBeLessThan(48);
    for (const id of ['bank', 'mayor_house', 'election_bhavan'])
      expect(findPath('town', building(id)!.door, { x: 8, y: 28 }).length, `${id} route`).toBeGreaterThan(0);
    expect(STREET_PROPS.some(p => p.id === 'bank-park-sign')).toBe(true);
    expect(STREET_PROPS.some(p => p.id === 'election-park-sign')).toBe(true);
  });

  it('keeps a fixed 3+ tile side gap beside every house', () => {
    for (const home of TOWN.buildings.filter(b => ['home', 'playerhome'].includes(b.kind))) {
      for (const other of TOWN.buildings) {
        if (other.id === home.id) continue;
        const overlapY = home.y < other.y + other.h && home.y + home.h > other.y;
        if (!overlapY) continue;
        const gapX = Math.max(other.x - (home.x + home.w), home.x - (other.x + other.w));
        expect(gapX, `${home.id} side gap to ${other.id}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('relocates bank/election staff from old plots on load', () => {
    const sim = new Simulation();
    const banker = Object.values(sim.state.npcs).find(n => n.workplace === 'bank')!;
    Object.assign(banker, { zone: 'town', x: 118, y: 10 });
    migrateLayouts(sim.state);
    expect(insideBuildingFootprint(banker)).toBe(false);
  });

  it('keeps Mohalla Park as open green space', () => {
    expect(STREET_PROPS.some(p => p.id === 'mohalla-park-sign')).toBe(true);
    expect(STREET_PROPS.filter(p => p.id.startsWith('mohalla-park-bench'))).toHaveLength(2);
    expect(isOpen('town', 62, 44)).toBe(true); // relocated Mohalla pocket park
  });

  it('migrates mayor, guards and idle SUVs from the old plot in an old save', () => {
    const sim = new Simulation();
    const e = ensureElection(sim.state);
    ensureMayorSecurity(sim.state);
    const mayor = sim.state.npcs[e.mayorId];
    // Simulate the pre-expansion save: everyone + SUVs at the old plot.
    Object.assign(mayor, { zone: 'town', x: 46, y: 48 });
    for (const id of MAYOR_GUARD_IDS) Object.assign(sim.state.npcs[id], { zone: 'town', x: 45, y: 50 });
    MAYOR_SUV_IDS.forEach((id, i) => {
      const suv = sim.state.vehicles.find(v => v.id === id)!;
      Object.assign(suv, { x: 43.8 + i * 4.4, y: 49.4, driver: undefined,
        parking: { x: 43.8 + i * 4.4, y: 49.4, road: { x: 43.8 + i * 4.4, y: 49.4 }, facing: 'down', buildingId: 'mayor_house' } });
    });
    ensureMayorSecurity(sim.state);
    const door = building('mayor_house')!.door;
    expect(mayor.x).toBeCloseTo(door.x);
    expect(mayor.home).toBe('mayor_house');
    expect(mayor.sleepBedId).toBe('mayor_house:bed1');
    for (const id of MAYOR_GUARD_IDS) {
      expect(sim.state.npcs[id].x).toBeCloseTo(door.x);
      expect(sim.state.npcs[id].home).toBe('mayor_house');
    }
    // SUVs are no longer teleported to the new driveway: the guards drive
    // them east along the carriageway to escort the Mayor at his door.
    MAYOR_SUV_IDS.forEach(id => {
      const suv = sim.state.vehicles.find(v => v.id === id)!;
      expect(suv.x).toBeLessThan(60);
    });
    sim.state.minutes = 600; sim.state.speed = 1;
    sim.state.players.p1 = { ...sim.state.npcs.rahul, id: 'p1', online: true, zone: 'town', x: 10, y: 27 } as any;
    sim.state.hostId = 'p1';
    for (let i = 0; i < 120; i++) sim.tick(5); // bigger map: longer escort drive
    MAYOR_SUV_IDS.forEach(id => {
      const suv = sim.state.vehicles.find(v => v.id === id)!;
      expect(insideBuildingFootprint(suv)).toBe(false);
      expect(Math.hypot(suv.x - door.x, suv.y - door.y)).toBeLessThan(20); // escort reached Mayor House driveway
    });
  });
});
