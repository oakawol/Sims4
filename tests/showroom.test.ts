import { describe, expect, it } from 'vitest';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts, TOWN } from '../shared/world';
import { entranceConnection } from '../shared/streets';
import { findPath, isOpen, standAt } from '../shared/pathfinding';
import type { Prop, WorldState } from '../shared/types';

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
    expect(props.filter(p=>p.kind==='vehicle').map(p=>p.id)).toEqual(['showroom:display-car','showroom:display-bike','showroom:display-scooter']);
  });

  it('adds missing showroom data to a V8 town and preserves unrelated decorated rooms exactly', () => {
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
    for (const [room,props] of Object.entries(original)) expect(state.furniture[room],room).toEqual(props);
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
