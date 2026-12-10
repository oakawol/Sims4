import { describe, expect, it } from 'vitest';
import { assignedBed, bedFoot, sleepingBed } from '../shared/beds';
import { Simulation } from '../shared/sim';
import { createState } from '../shared/world';

describe('sleeping in physical beds', () => {
  it('assigns beds to household members (couples share) consistently across save and actor order', () => {
    const state = createState(), residents = Object.values(state.npcs);
    for (const home of new Set(residents.map(a => a.home))) {
      const household = residents.filter(a => a.home === home);
      const beds = household.map(a => assignedBed(a, state.furniture[home], residents)!.id);
      // Enough physical beds for everyone; only married couples share.
      expect(state.furniture[home].filter(p=>p.kind==='bed').length, home).toBeGreaterThanOrEqual(household.length);
      const byBed=new Map<string,string[]>();household.forEach((a,i)=>byBed.set(beds[i],[...(byBed.get(beds[i])||[]),a.id]));
      for(const ids of byBed.values())if(ids.length>1){expect(ids,home).toHaveLength(2);expect(residents.find(a=>a.id===ids[0])!.relationships[ids[1]]?.status,home).toBe('married');}
      for (const actor of household) expect(assignedBed(actor, state.furniture[home], [...residents].reverse())!.id).toBe(assignedBed(actor, state.furniture[home], residents)!.id);
    }
  });

  it('walks to the selected bed before sleeping and preserves the choice on reload', () => {
    const simulation = new Simulation(), actor = simulation.addPlayer('p', 'Aviral', 'male');
    const bed = simulation.state.furniture.playerhome.find(p => p.kind === 'bed')!;
    Object.assign(actor, bedFoot(bed)); actor.y += 1.5;
    expect(simulation.command(actor.id, { type: 'interact', propId: bed.id })).toContain('Getting into bed');
    expect(actor.activity).toBe('Walking · Sleeping');
    expect(sleepingBed(actor, simulation.state.furniture.playerhome, [actor])).toBeUndefined();
    simulation.tick(2);
    expect(actor.activity).toBe('Sleeping');
    expect(sleepingBed(actor, simulation.state.furniture.playerhome, [actor])?.id).toBe(bed.id);
    const loaded = new Simulation(JSON.parse(JSON.stringify(simulation.state)));
    expect(loaded.state.players.p.sleepBedId).toBe(bed.id);
    expect(sleepingBed(loaded.state.players.p, loaded.state.furniture.playerhome, [actor])?.id).toBe(bed.id);
    loaded.command(actor.id, { type: 'move', dx: 1, dy: 0 });
    expect(sleepingBed(loaded.state.players.p, loaded.state.furniture.playerhome, [actor])).toBeUndefined();
  });

  it('keeps remote sleepers off beds until they actually arrive and blocks occupied beds', () => {
    const simulation = new Simulation(), actor = simulation.addPlayer('p', 'Aviral', 'male'), other = simulation.addPlayer('q', 'Priya', 'female');
    const props = simulation.state.furniture.playerhome, bed = props.find(p => p.kind === 'bed')!;
    Object.assign(actor, bedFoot(bed)); actor.sleepBedId = bed.id; actor.activity = 'Sleeping';
    Object.assign(other, bedFoot(bed));
    expect(simulation.command(other.id, { type: 'interact', propId: bed.id })).toMatch(/private flat|already sleeping/);
    actor.x = 14; actor.y = 14;
    expect(sleepingBed(actor, props, [actor, other])).toBeUndefined();
  });

  it('does not restore energy while someone is still walking toward a bed', () => {
    const simulation = new Simulation(), actor = simulation.addPlayer('p', 'Aviral', 'male');
    actor.activity = 'Walking · Sleeping'; actor.needs.energy = 50;
    simulation.tick(.5);
    expect(actor.needs.energy).toBeLessThan(50);
  });
});
