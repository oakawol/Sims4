import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { assignedBed, bedFoot } from '../shared/beds';
import { findPath, isOpen } from '../shared/pathfinding';
import { onShift } from '../shared/work';
import { assignedCompanyVehicle } from '../shared/vehicle-economy';
import { building, TOWN } from '../shared/world';

describe('expanded resident and service coverage', () => {
  it('keeps seven-day rider coverage and round-the-clock police and medical staffing', () => {
    const { state } = new Simulation(), residents = Object.values(state.npcs);
    expect(residents).toHaveLength(159);
    const riders = residents.filter(n => n.job === 'Food delivery rider');
    const police = residents.filter(n => n.job === 'Police officer');
    const medics = residents.filter(n => n.job === 'Paramedic');
    expect(riders).toHaveLength(15); expect(police).toHaveLength(20); expect(medics).toHaveLength(15);
    for (let day = 0; day < 7; day++) {
      for (let minute = 0; minute < 1440; minute += 30) {
        const at = day * 1440 + minute;
        expect(police.filter(n => onShift(n, at)).length, `police ${at}`).toBeGreaterThanOrEqual(4);
        expect(medics.filter(n => onShift(n, at)).length, `medics ${at}`).toBeGreaterThanOrEqual(3);
      }
      for (const [start, minimum] of [[360, 4], [600, 2], [960, 4]]) {
        const team = riders.filter(n => n.shift?.[0] === start);
        expect(team.filter(n => onShift(n, day * 1440 + start)).length, `riders ${start} day ${day}`).toBeGreaterThanOrEqual(minimum);
      }
    }
    const scooters = riders.map(n => assignedCompanyVehicle(state, n));
    expect(scooters.every(v => v?.kind === 'scooter')).toBe(true);
    expect(new Set(scooters.map(v => v!.id)).size).toBe(15);
    expect(state.vehicles.filter(v => v.kind === 'police')).toHaveLength(6);
    expect(state.vehicles.filter(v => v.kind === 'ambulance')).toHaveLength(3);
  });

  it('provides unique reachable household beds and a television in every surface home', () => {
    const sim = new Simulation();
    for (let i = 1; i <= 4; i++) sim.addPlayer(`coop-${i}`, `Co-op ${i}`, 'female');
    const state = sim.state, residents = [...Object.values(state.npcs), ...Object.values(state.players)];
    const homes = TOWN.buildings.filter(b => ['home', 'playerhome'].includes(b.kind));
    expect(homes).toHaveLength(16);
    for (const home of homes) {
      // Apartment blocks have a sofa+TV lounge per wing/entrance, so a
      // home may hold several televisions; every home needs at least one
      // and none may overlap furniture or sit in a doorway.
      const tvs = state.furniture[home.id].filter(p => ['tv', 'television'].includes(p.kind));
      expect(tvs.length, home.id).toBeGreaterThanOrEqual(1);
      for (const tv of tvs) for (const other of state.furniture[home.id].filter(p => p !== tv)) {
        const overlap = tv.x < other.x + (other.w || 1) && tv.x + (tv.w || 1) > other.x && tv.y < other.y + (other.h || 1) && tv.y + (tv.h || 1) > other.y;
        expect(overlap, `${home.id}: TV ${tv.id} overlaps ${other.id}`).toBe(false);
      }
      const household = residents.filter(n => n.home === home.id);
      const beds = household.map(n => assignedBed(n, state.furniture[home.id], residents));
      expect(beds.every(Boolean), home.id).toBe(true);
      // Married couples share one bed, so bed count is compared with the
      // number of distinct assigned beds, not the household size.
      expect(state.furniture[home.id].filter(p=>p.kind==='bed').length, home.id)
        .toBeGreaterThanOrEqual(new Set(beds.map(bed => bed!.id)).size);
      const byBed=new Map<string,string[]>();household.forEach((a,i)=>byBed.set(beds[i]!.id,[...(byBed.get(beds[i]!.id)||[]),a.id]));
      for(const ids of byBed.values())if(ids.length>1){expect(ids,home.id).toHaveLength(2);expect(residents.find(a=>a.id===ids[0])!.relationships[ids[1]]?.status,home.id).toBe('married');}
      for (const bed of beds) {
        const foot = bedFoot(bed!);
        expect(isOpen(home.id, foot.x, foot.y, state.furniture[home.id]), bed!.id).toBe(true);
        expect(findPath(home.id, building(home.id)!.interior.spawn, foot, state.furniture[home.id]).length, bed!.id).toBeGreaterThan(0);
      }
    }
    // Every unemployed NPC lives at Community Aid Bhavan (freelancer_1 is
    // the salaried Opposition Leader in home_craft, freelancer_2 is the
    // unemployed aid resident); town-wide unemployment still exists.
    const unemployedNpcs = Object.values(state.npcs).filter(n => n.job === 'Unemployed');
    expect(unemployedNpcs.length).toBeGreaterThanOrEqual(1);
    expect(unemployedNpcs.every(n => n.home === 'community_aid')).toBe(true);
  });

  it('reloads decorated rooms, cash, player beds and depleted weapons without reseeding them', () => {
    const sim = new Simulation(), player = sim.addPlayer('saved-coop', 'Saved resident', 'male');
    player.cash = 123; player.bank = 456;
    stateDecoration(sim);
    const residents = Object.values(sim.state.npcs);
    for (const actor of residents) if (actor.inventory.pistol) actor.inventory.ammo = 0;
    const saved = structuredClone(sim.state), restored = new Simulation(structuredClone(saved));
    expect(Object.keys(restored.state.npcs)).toHaveLength(159);
    expect(restored.state.players[player.id]).toMatchObject({ cash: 123, bank: 456, sleepBedId: player.sleepBedId });
    expect(restored.state.furniture.home_craft).toEqual(saved.furniture.home_craft);
    expect(restored.state.vehicles).toEqual(saved.vehicles);
    for (const actor of residents) expect(restored.state.npcs[actor.id].inventory).toEqual(actor.inventory);
    const twice = new Simulation(structuredClone(restored.state));
    expect(twice.state.furniture).toEqual(restored.state.furniture);
    expect(twice.state.vehicles).toEqual(restored.state.vehicles);
  });
});

function stateDecoration(sim: Simulation) {
  sim.state.furniture.home_craft.push({ id: 'saved-custom-chair', kind: 'chair', name: 'My chair', x: 2, y: 15, rotation: 90 });
}
