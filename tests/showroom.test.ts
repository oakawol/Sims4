import { describe, expect, it } from 'vitest';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts, TOWN } from '../shared/world';
import { entranceConnection } from '../shared/streets';
import { findPath, isOpen, standAt } from '../shared/pathfinding';
import type { Prop, WorldState } from '../shared/types';
import { VEHICLE_CATALOGUE } from '../shared/vehicle-catalogue';
import { SHOWROOM_DISPLAYS, showroomDisplayPropId } from '../shared/showroom-display';
import { Simulation } from '../shared/sim';
import { purchaseVehicle } from '../shared/vehicle-economy';
import { isApartmentBuilding } from '../shared/flats';

describe('combined vehicle showroom', () => {
  it('adds one car and bike showroom with a usable town entrance and sales counter', () => {
    const showroom = building('showroom')!;
    expect(TOWN.buildings.filter(b => b.kind === 'showroom')).toHaveLength(1);
    expect(showroom.name).toContain('Auto & Bike');
    expect(entranceConnection(showroom)).toBeTruthy();
    expect(isOpen('town',showroom.door.x,showroom.door.y)).toBe(true);
    expect(findPath('town',showroom.door,{x:80,y:58}).length).toBeGreaterThan(0);
    const props=showroom.interior.props, counter=props.find(p=>p.id==='showroom:counter')!;
    expect(counter.kind).toBe('counter');
    const approach=standAt(showroom.id,{x:counter.x+3,y:counter.y+1.4},props);
    expect(findPath(showroom.id,showroom.interior.spawn,approach,props).length).toBeGreaterThan(0);
    const displays=props.filter(p=>p.kind==='vehicle');
    expect(displays.map(p=>p.id).sort()).toEqual(VEHICLE_CATALOGUE.map(m=>showroomDisplayPropId(m.id)).sort());
    for (const model of VEHICLE_CATALOGUE) {
      const display=displays.find(p=>p.id===showroomDisplayPropId(model.id))!;
      expect(display.name).toContain(model.name);
      expect(display.name).toContain(model.price.toLocaleString('en-IN'));
    }
    // No display overlaps another display, the bathroom, counter or exit aisle.
    const rects=[...displays, counter, props.find(p=>p.id==='showroom:exit')!, props.find(p=>p.id==='showroom:bath-top')!];
    for (let i=0;i<rects.length;i++) for (let j=i+1;j<rects.length;j++) {
      const a=rects[i],b=rects[j];
      const overlap=a.x<b.x+(b.w||1)&&a.x+(a.w||1)>b.x&&a.y<b.y+(b.h||1)&&a.y+(a.h||1)>b.y;
      expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false);
    }
    for (const display of SHOWROOM_DISPLAYS) {
      expect(display.x).toBeGreaterThanOrEqual(0); expect(display.y).toBeGreaterThanOrEqual(0);
      expect(display.x+display.w).toBeLessThanOrEqual(showroom.interior.width);
      expect(display.y+display.h).toBeLessThanOrEqual(showroom.interior.height);
      const approach=standAt(showroom.id,{x:display.x+display.w/2,y:display.y+display.h+1.2},props);
      expect(findPath(showroom.id,showroom.interior.spawn,approach,props).length, display.model.id).toBeGreaterThan(0);
    }
  });

  it('adds missing showroom data to a V8 town and preserves unrelated decorated rooms', () => {
    const state=createState() as WorldState & {interiorLayoutVersion?:number};
    state.interiorLayoutVersion=8;
    delete state.furniture.showroom;
    const furniture:Prop={id:'custom-house-chair',kind:'chair',name:'My reading chair',x:17,y:10};
    const fridge=state.furniture.playerhome.find(p=>p.kind==='fridge')!;
    fridge.x=17; fridge.rotation=180;
    state.furniture.playerhome.push(furniture);
    // Reordering, deliberately removed defaults and custom props all survive V8 intact.
    state.furniture.office = state.furniture.office.filter(prop=>prop.id !== 'office:chair0').reverse();
    const original=structuredClone(state.furniture);
    expect(migrateLayouts(state)).toBe(true);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    expect(state.furniture.showroom).toEqual(building('showroom')!.interior.props);
    // V14 interior refresh may reorder generated fixtures; contents must
    // match exactly outside the apartment blocks. V15 flats / V16 open
    // houses intentionally rebuild those rooms: shared fixtures (the moved
    // fridge) are replaced by each flat's own, while bought/custom items
    // survive, relocated into the player's own flat.
    for (const [room,props] of Object.entries(original)) {
      if (isApartmentBuilding(room)) continue;
      expect([...state.furniture[room]].sort((a,b)=>a.id.localeCompare(b.id)),room).toEqual([...props].sort((a,b)=>a.id.localeCompare(b.id)));
    }
    expect(state.furniture.playerhome.find(prop=>prop.id==='custom-house-chair'))
      .toMatchObject({ kind:'chair', name:'My reading chair', flatId:'flat101' });
    const flatFridge=state.furniture.playerhome.find(prop=>prop.id===fridge.id)!;
    expect(flatFridge.flatId).toBe('flat101');
    expect(flatFridge.rotation).toBeUndefined();
    expect(migrateLayouts(state)).toBe(false);
  });

  it('keeps saved showroom decorations and sold furniture when the layout has already migrated', () => {
    const state=createState() as WorldState & {interiorLayoutVersion?:number};
    state.interiorLayoutVersion=INTERIOR_LAYOUT_VERSION;
    state.furniture.showroom=state.furniture.showroom.filter(p=>p.id!=='showroom:chair2');
    state.furniture.showroom.push({id:'my-showroom-plant',kind:'plant',name:'Custom plant',x:18,y:7});
    const before=structuredClone(state.furniture.showroom);
    expect(migrateLayouts(state)).toBe(false);
    expect(state.furniture.showroom).toEqual(before);
  });
});

describe('showroom display migration and purchase', () => {
  it('upgrades a saved 3-model floor to every catalogue model, keeping custom furniture', () => {
    const state=createState() as WorldState & {interiorLayoutVersion?:number};
    state.interiorLayoutVersion=INTERIOR_LAYOUT_VERSION;
    state.furniture.showroom=state.furniture.showroom.filter(p=>p.kind!=='vehicle');
    state.furniture.showroom.push(
      {id:'showroom:display-car',kind:'vehicle',name:'City car display',x:4,y:3.5,w:3,h:4.5},
      {id:'showroom:display-bike',kind:'vehicle',name:'Roadster motorcycle display',x:10,y:4,w:2,h:3},
      {id:'showroom:display-scooter',kind:'vehicle',name:'City scooter display',x:14,y:4,w:2,h:3},
      {id:'my-plant',kind:'plant',name:'Custom plant',x:18,y:7},
    );
    expect(migrateLayouts(state)).toBe(true);
    const ids=state.furniture.showroom.filter(p=>p.kind==='vehicle').map(p=>p.id).sort();
    expect(ids).toEqual(VEHICLE_CATALOGUE.map(m=>showroomDisplayPropId(m.id)).sort());
    expect(state.furniture.showroom.some(p=>p.id==='my-plant')).toBe(true);
    expect(state.furniture.showroom.some(p=>p.kind==='counter')).toBe(true);
    expect(state.furniture.showroom.some(p=>p.kind==='toilet')).toBe(true);
  });

  it('buys from beside a display model and parks the owned vehicle outside', () => {
    const sim=new Simulation(); const player=sim.addPlayer('buyer','Buyer','female');
    const display=SHOWROOM_DISPLAYS.find(d=>d.model.id==='apex-supercar')!;
    Object.assign(player,{zone:'showroom',x:display.x+display.w/2,y:display.y+display.h+1,cash:300000,bank:0});
    const result=purchaseVehicle(sim.state,player,'apex-supercar');
    expect(result).toContain('parked outside');
    const owned=sim.state.vehicles.find(v=>v.ownerId===player.id&&v.modelId==='apex-supercar')!;
    expect(owned.zone).toBe('town');
    expect(owned.parking?.buildingId).toBe('showroom');
    // Display stock itself is untouched by the purchase.
    expect(sim.state.furniture.showroom.some(p=>p.id===showroomDisplayPropId('apex-supercar'))).toBe(true);
  });
});
