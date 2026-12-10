import { describe, expect, it } from 'vitest';
import { assignedBed, bedFoot, canUseBed } from '../shared/beds';
import { findPath, isOpen } from '../shared/pathfinding';
import { Simulation } from '../shared/sim';
import { ensureRentals } from '../shared/housing';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts, NPC_POPULATION_COUNT, TOWN } from '../shared/world';
import type { WorldState } from '../shared/types';

function fullApartment() {
  const s = new Simulation();
  for (let i=1;i<=4;i++) s.addPlayer(`p${i}`,`Player ${i}`,'male');
  return s;
}

describe('households and the expanded neighbourhood', () => {
  it('gives every household enough separate reachable beds for all residents', () => {
    const s = fullApartment(), residents = [...Object.values(s.state.players),...Object.values(s.state.npcs)];
    expect(Object.keys(s.state.npcs)).toHaveLength(NPC_POPULATION_COUNT);
    expect(TOWN.buildings.filter(b=>['home','playerhome'].includes(b.kind))).toHaveLength(16);
    for (const home of new Set(residents.map(a=>a.home))) {
      const household=residents.filter(a=>a.home===home), props=s.state.furniture[home];
      // A physical bed exists for every resident; only married couples share one.
      expect(props.filter(p=>p.kind==='bed').length,home).toBeGreaterThanOrEqual(household.length);
      const byBed=new Map<string,string[]>();for(const a of household){const bed=assignedBed(a,props,residents);expect(bed,a.id).toBeDefined();byBed.set(bed!.id,[...(byBed.get(bed!.id)||[]),a.id]);}
      for(const ids of byBed.values())if(ids.length>1){expect(ids,home).toHaveLength(2);expect(residents.find(a=>a.id===ids[0])!.relationships[ids[1]]?.status,home).toBe('married');}
      for (const bed of props.filter(p=>p.kind==='bed')) {
        const foot=bedFoot(bed);
        expect(isOpen(home,foot.x,foot.y,props),bed.id).toBe(true);
        expect(findPath(home,building(home)!.interior.spawn,foot,props).length,bed.id).toBeGreaterThan(0);
      }
    }
  });

  it('reserves explicit bed choices and never wraps overflow onto occupied beds', () => {
    const s=fullApartment(), props=s.state.furniture.playerhome, residents=Object.values(s.state.players);
    const first=props.find(p=>canUseBed(residents[3],p) && !residents.some(a=>a.id!==residents[3].id && a.sleepBedId===p.id))!;
    residents[3].sleepBedId=first.id;
    const ids=residents.map(a=>assignedBed(a,props,residents)!.id);
    expect(new Set(ids).size).toBe(4);
    expect(ids[3]).toBe(first.id);
    expect(residents.map(a=>assignedBed(a,props,[...residents].reverse())!.id)).toEqual(ids);
    expect(residents.filter(a=>assignedBed(a,[first],residents))).toHaveLength(1);
  });

  it('reserves beds for offline household members when selling furniture', () => {
    const s=fullApartment(), p=s.state.players.p1, cash=p.cash;
    s.setOnline('p4',false);
    const bedsBefore=s.state.furniture.playerhome.filter(p=>p.kind==='bed').length;
    const bed=s.state.furniture.playerhome.find(b=>b.id===s.state.players.p4.sleepBedId)!;
    // p4's bed is inside p4's own private flat now.
    expect(s.command(p.id,{type:'furniture',action:'remove',propId:bed.id})).toContain('private flat');
    // Selling your own flat's only bed is refused while household
    // members (including offline ones) still need beds.
    const ownBed=s.state.furniture.playerhome.find(b=>b.id===p.sleepBedId)!;
    expect(s.command(p.id,{type:'furniture',action:'remove',propId:ownBed.id})).toContain('every household member');
    expect(s.state.furniture.playerhome.filter(p=>p.kind==='bed')).toHaveLength(bedsBefore);
    expect(p.cash).toBe(cash);
  });

  it('requires a free eligible bed before cohabitation adds another household member', () => {
    const action='cohabit';
    const s=fullApartment(), p=s.state.players.p1, n=s.state.npcs.sunita;
    Object.assign(n,{zone:p.zone,x:p.x,y:p.y,sleepBedId:'home_cafe:bed1',shift:undefined,npcRoster:[],job:'Unemployed',workplace:''});
    p.relationships[n.id]={trust:100,affection:100,attraction:100,status:'dating',memories:[]};
    n.relationships[p.id]={trust:100,affection:100,attraction:100,status:'dating',memories:[]};
    const before=structuredClone(n);
    expect(s.command(p.id,{type:'relationship',npcId:n.id,action})).toMatch(/eligible bed|unreserved bed/);
    expect(n).toEqual(before);
    expect(p.marriedTo).toBeUndefined();
    expect(s.command(p.id,{type:'furniture',action:'buy',kind:'bed',x:3,y:3})).toContain('purchased');
    expect(s.command(p.id,{type:'relationship',npcId:n.id,action})).toContain('accepted cohabit');
    expect(n.home).toBe(p.home);
    expect(n.sleepBedId).toBeUndefined();
    const loaded=new Simulation(JSON.parse(JSON.stringify(s.state)));
    const residents=[...Object.values(loaded.state.players),...Object.values(loaded.state.npcs)].filter(a=>a.home===p.home);
    expect(new Set(residents.map(a=>assignedBed(a,loaded.state.furniture[p.home],residents)!.id)).size).toBe(residents.length);
  });

  it('upgrades V6 apartments without resetting purchased or moved furniture', () => {
    const state=createState() as WorldState & {interiorLayoutVersion?:number};
    state.interiorLayoutVersion=6;
    // V6 shared-room Aangan with moved desk/chair/wardrobe and a
    // purchased plant; flats migration must preserve the custom items.
    const wardrobe={id:'playerhome:wardrobe',kind:'wardrobe',name:'Wardrobe',x:16,y:8,w:2,h:1,rotation:180};
    const custom={id:'purchased-lamp',kind:'plant',name:'My plant',x:14,y:14,w:1,h:1};
    state.furniture.playerhome=[
      {id:'playerhome:bed1',kind:'bed',name:'Your bed',x:3,y:3,w:2,h:3,bedReservedFor:'players'},
      {id:'playerhome:desk',kind:'desk',name:'Home laptop',x:12,y:3,w:2,h:1},
      {id:'playerhome:chair',kind:'chair',name:'Chair',x:12.4,y:4.4,w:.8,h:.8},
      wardrobe,custom,
    ] as typeof state.furniture.playerhome;
    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    // Eight flats: 4 player + 3 neighbour + 1 spare (2 beds) = 9 beds.
    expect(state.furniture.playerhome.filter(p=>p.kind==='bed')).toHaveLength(9);
    for (const item of [wardrobe,custom]) {
      const kept=state.furniture.playerhome.find(p=>p.id===item.id)!;
      expect(kept,item.id).toBeTruthy();
      expect(kept.name).toBe(item.name);
    }
    expect(state.furniture.playerhome.find(p=>p.id===wardrobe.id)?.rotation).toBe(180);
    const after=JSON.stringify(state);
    expect(migrateLayouts(state)).toBe(false);
    expect(JSON.stringify(state)).toBe(after);
  });

  it('adds new residents to old saves without erasing established lives or duplicating people', () => {
    const state=createState() as WorldState & {interiorLayoutVersion?:number};
    state.interiorLayoutVersion=6;
    const oldIds=Object.keys(state.npcs).slice(0,25);
    for (const id of Object.keys(state.npcs)) if(!oldIds.includes(id)) delete state.npcs[id];
    for (const id of ['home_market','home_garden','home_station','home_lake']) {delete state.furniture[id];delete state.stock[id];}
    state.npcs.rahul.debt=0;state.npcs.rahul.cash=9876;state.npcs.rahul.needs.hunger=42;state.npcs.rahul.inventory.keepsake=1;
    ensureRentals(state);
    const before=structuredClone(state.npcs.rahul);
    const loaded=new Simulation(JSON.parse(JSON.stringify(state)));
    expect(Object.keys(loaded.state.npcs)).toHaveLength(NPC_POPULATION_COUNT);
    expect(loaded.state.npcs.rahul).toMatchObject(JSON.parse(JSON.stringify(before)));
    for (const id of ['home_market','home_garden','home_station','home_lake']) {
      const residents=Object.values(loaded.state.npcs).filter(n=>n.home===id).length;
      expect(loaded.state.furniture[id].filter(p=>p.kind==='bed').length).toBeGreaterThanOrEqual(residents);
      expect(loaded.state.stock[id]).toBeTruthy();
    }
    const again=new Simulation(JSON.parse(JSON.stringify(loaded.state)));
    expect(Object.keys(again.state.npcs)).toHaveLength(NPC_POPULATION_COUNT);
    expect(again.state.npcs.food_courier).toMatchObject(JSON.parse(JSON.stringify(loaded.state.npcs.food_courier)));
  });
});
