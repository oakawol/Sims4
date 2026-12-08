import { describe, expect, it } from 'vitest';
import { assignedBed, bedFoot } from '../shared/beds';
import { findPath, isOpen } from '../shared/pathfinding';
import type { WorldState } from '../shared/types';
import { onShift } from '../shared/work';
import { Simulation } from '../shared/sim';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts, migrateResidents } from '../shared/world';

const additions = {
  home_market: ['pihu','kushal','sonal','ajay'],
  home_garden: ['manav','aditi','pushpa','chetan'],
  home_station: ['aparna','viren','anil','jatin'],
  home_lake: ['imtiyaz','bhavna','rhea','varun'],
};
const addedIds = Object.values(additions).flat();

describe('apartment residents and balanced employment', () => {
  it('adds four neighbours per apartment and distributes civilian workers across services and nightlife', () => {
    const state = new Simulation().state, workers = addedIds.map(id=>state.npcs[id]).filter(n=>n.job!=='Unemployed'&&n.job!=='Police officer');
    expect(addedIds).toHaveLength(16);
    for (const [home,ids] of Object.entries(additions)) for (const id of ids) expect(state.npcs[id]).toMatchObject({home,zone:home});
    expect([...new Set(workers.map(n=>n.workplace))].sort()).toEqual(['bank','bar','cleaner','garage','grocer','hospital','nightclub','office','pharmacy','pub','showroom','tailor','utility']);
    for (const worker of workers) {
      expect(building(worker.workplace),worker.id).toBeDefined();
      expect(worker.shift,worker.id).toHaveLength(2);
      expect(worker.salary,worker.id).toBeGreaterThan(0);
      expect(worker.workdays,worker.id).toBeGreaterThan(0);
    }
  });

  it('gives former unemployed neighbours nightlife careers and two days free from duty', () => {
    const state = new Simulation().state;
    for (const [id,workplace] of [['ajay','bar'],['chetan','pub'],['varun','nightclub']]) {
      const actor = state.npcs[id];
      expect(actor.job).toBe('Bartender');expect(actor.workplace).toBe(workplace);
      expect(actor.shift).toHaveLength(2);expect(actor.salary).toBeGreaterThan(0);expect(actor.workdays).toBe(5);
      expect(actor.cash).toBeGreaterThan(0);expect(actor.inventory.groceries).toBeGreaterThan(0);
      expect(actor.npcRoster!.filter(Boolean)).toHaveLength(5);
      for (let day=0;day<7;day++) if(!actor.npcRoster![day])
        expect(onShift(actor,day*1440+(actor.shift![0]+actor.shift![1])/2)).toBe(false);
    }
  });

  it('covers every police shift while each officer keeps two rest days', () => {
    const state = new Simulation().state, officers = Object.values(state.npcs).filter(actor=>actor.job==='Police officer');
    expect(officers).toHaveLength(27);
    for (const officer of officers) expect(officer).toMatchObject({workplace:'police',workdays:5});
    for (let day=0;day<7;day++) for (const hour of [2,8,16,23]) expect(officers.filter(n=>onShift(n,day*1440+hour*60)).length).toBeGreaterThanOrEqual(6);
  });

  it('reserves reachable new beds without changing existing household assignments', () => {
    const state = new Simulation().state, residents = Object.values(state.npcs), established = residents.filter(n=>!addedIds.includes(n.id));
    for (const [home,ids] of Object.entries(additions)) {
      const props=state.furniture[home], room=building(home)!;
      expect(room.interior.width).toBeGreaterThan(34);
      for (const id of ids) {
        const bed=assignedBed(state.npcs[id],props,residents)!;
        expect(bed.id).toContain(':resident-bed');
        const foot=bedFoot(bed);
        expect(isOpen(home,foot.x,foot.y,props),id).toBe(true);
        expect(findPath(home,room.interior.spawn,foot,props).length,id).toBeGreaterThan(0);
      }
      for (const resident of established.filter(n=>n.home===home)) expect(assignedBed(resident,props,residents)?.id).toBe(assignedBed(resident,props,established)?.id);
    }
  });

  it('adds residents and bedroom wings to a decorated V9 save without replacing existing lives', () => {
    const state = createState() as WorldState & {interiorLayoutVersion?:number};
    state.interiorLayoutVersion=9;state.minutes=5000;
    for (const id of addedIds) delete state.npcs[id];
    for (const home of Object.keys(additions)) state.furniture[home]=state.furniture[home].filter(p=>!p.id.includes(':resident-'));
    const custom={id:'bought-courtyard-chair',kind:'chair',name:'My reading chair',x:17,y:14,w:1,h:1,rotation:90};
    state.furniture.home_garden.push(custom);
    Object.assign(state.furniture.home_market.find(p=>p.id==='home_market:wardrobe')!,{x:17,y:7,rotation:180});
    const actors=structuredClone(state.npcs), rooms=structuredClone(state.furniture);
    const oldBeds=Object.fromEntries(Object.values(state.npcs).map(n=>[n.id,assignedBed(n,state.furniture[n.home],Object.values(state.npcs))?.id]));
    expect(migrateResidents(state)).toBe(true);expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    for (const [id,actor] of Object.entries(actors)) expect(state.npcs[id],id).toEqual({...actor,sleepBedId:oldBeds[id]});
    for (const [home,props] of Object.entries(rooms)) for (const prop of props) expect(state.furniture[home].find(p=>p.id===prop.id),prop.id).toEqual(prop);
    for (const id of addedIds) expect(state.npcs[id].rentDue).toBe(state.minutes+7*1440);
    for (const [id,bed] of Object.entries(oldBeds)) expect(assignedBed(state.npcs[id],state.furniture[state.npcs[id].home],Object.values(state.npcs))?.id,id).toBe(bed);
    const saved=JSON.stringify(state);
    expect(migrateResidents(state)).toBe(false);expect(migrateLayouts(state)).toBe(false);expect(JSON.stringify(state)).toBe(saved);
    const restored=JSON.parse(saved) as WorldState;
    expect(migrateResidents(restored)).toBe(false);expect(migrateLayouts(restored)).toBe(false);
    expect(JSON.stringify(restored)).toBe(saved);
  });
});
