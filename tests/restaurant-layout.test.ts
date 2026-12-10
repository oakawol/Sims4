import { describe, expect, it } from 'vitest';
import { assignedBed, bedFoot } from '../shared/beds';
import { findPath, isOpen, standAt } from '../shared/pathfinding';
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts, migrateResidents } from '../shared/world';
import type { Prop, WorldState } from '../shared/types';

type SavedState = WorldState & { interiorLayoutVersion?: number };
const staffIds = ['restaurant_server_day','restaurant_server_day2','restaurant_server_evening','restaurant_chef_evening','food_courier3','food_courier4'];
const center = (prop: Prop) => ({ x: prop.x + (prop.w || 1) / 2, y: prop.y + (prop.h || 1) / 2 });
const overlaps = (a: Prop, b: Prop) => a.x < b.x + (b.w || 1) && a.x + (a.w || 1) > b.x && a.y < b.y + (b.h || 1) && a.y + (a.h || 1) > b.y;

// The shipped V7 restaurant is reproduced independently of the current layout.
function oldRestaurant(): Prop[] {
  const props = building('cafe')!.interior.props.filter(prop => prop.id.startsWith('cafe:bath-') || ['toilet','sink','shower'].includes(prop.kind)).map(prop => ({...prop,x:Math.round((prop.x-8)*100)/100,y:Math.round((prop.y-8)*100)/100}));
  const add = (id: string, kind: string, name: string, x: number, y: number, w = 1, h = 1) => props.push({ id: `cafe:${id}`, kind, name, x, y, w, h });
  add('espresso','espresso','Coffee and chai station',2,2,2);
  add('stove','stove','Restaurant kitchen',6,2,3);
  add('stove2','stove','Restaurant cooking station',9,2,2);
  add('stove3','stove','Restaurant cooking station',14,3,2);
  add('fridge','fridge','Fresh ingredients',11,2,2,2);
  add('shelf','shelf','Cups, plates and supplies',15,2,3);
  add('counter','counter','Restaurant order and collection counter',2,6,15);
  add('exit','door','Exit to street',12,17);
  let index = 0;
  for (const y of [9,13]) for (const x of [2,6,10,14]) {
    add(`table${index}`,'table','Restaurant dining table',x,y,2,2);
    for (const [side,dx,dy] of [['left',-.7,1],['right',2.7,1],['top',1,-.7],['bottom',1,2.7]] as const) add(`seat${index}-${side}`,'chair','Restaurant seat',x+dx,y+dy);
    index++;
  }
  for (let i = 0; i < 8; i++) add(`counter-seat${i}`,'chair','Counter dining seat',2+i*2,7.7);
  return props;
}

describe('Aangan dining room and staff housing', () => {
  it('provides nine distinct tables with thirty-six correctly oriented, reachable seats', () => {
    const room = building('cafe')!, props = room.interior.props;
    const tables = props.filter(prop => prop.kind === 'table'), seats = props.filter(prop => prop.kind === 'chair');
    expect(tables).toHaveLength(9);
    expect(seats).toHaveLength(36);
    for (const table of tables) {
      const index = table.id.replace('cafe:table','');
      const tableSeats = seats.filter(seat => seat.id.startsWith(`cafe:seat${index}-`));
      expect(tableSeats).toHaveLength(4);
      for (const seat of tableSeats) {
        const point = center(seat);
        expect(isOpen('cafe',point.x,point.y,props),seat.id).toBe(true);
        expect(findPath('cafe',room.interior.spawn,point,props).length,seat.id).toBeGreaterThan(0);
        expect(findPath('cafe',{x:6,y:7.8},point,props).length,seat.id).toBeGreaterThan(0);
        const side = seat.id.split('-').at(-1)!;
        expect(seat.rotation).toBe(({north:0,east:90,south:180,west:270} as Record<string,number>)[side]);
        for (const other of [...tables,...seats].filter(other => other.id !== seat.id)) expect(overlaps(seat,other),`${seat.id} overlaps ${other.id}`).toBe(false);
      }
    }
  });

  it('repairs misplaced generated office desks in current saves while keeping furniture edits and purchases', () => {
    const state = createState() as SavedState;
    // A current save: stamping an old version (this used to be 11, when 11
    // was current) now also runs the V13-V15 layout migrations, which
    // legitimately relocate the moved/renamed items into the flats lobby
    // and change the furniture count. The office-desk repair itself is
    // unconditional and is what this test isolates.
    state.interiorLayoutVersion = INTERIOR_LAYOUT_VERSION;
    const desk: Prop = {id:'office:desk7',kind:'desk',name:'Developer laptop',x:8,y:13,w:2,h:1};
    const chair: Prop = {id:'office:chair7',kind:'chair',name:'Office chair',x:8.4,y:14.4,w:1,h:1};
    const moved: Prop = {...desk,id:'office:desk6',x:15,y:13,rotation:90};
    const renamed: Prop = {...chair,id:'office:chair8',x:13.4,name:'My reading chair'};
    const bought: Prop = {...desk,id:'bought-desk-729'};
    const rooms = structuredClone(state.furniture), residents = structuredClone(state.npcs);
    state.furniture.cafe.push(desk,chair,bought);
    state.furniture.home_station.push({...desk},moved,renamed);

    expect(migrateLayouts(state)).toBe(true);
    expect(state.furniture.cafe).toEqual([...rooms.cafe,bought]);
    expect(state.furniture.home_station).toEqual([...rooms.home_station,moved,renamed]);
    expect(state.furniture.office).toEqual(rooms.office);
    expect(state.npcs).toEqual(residents);
    for (const [id, props] of Object.entries(rooms)) {
      if (!['cafe','home_station'].includes(id)) expect(state.furniture[id],id).toEqual(props);
    }
    const saved = JSON.stringify(state);
    expect(migrateLayouts(state)).toBe(false);
    expect(JSON.stringify(state)).toBe(saved);
  });

  it('keeps continuous central and bathroom aisles plus a usable gap to every kitchen station', () => {
    const room = building('cafe')!, props = room.interior.props;
    expect(room.interior).toMatchObject({width:32,height:26,spawn:{x:16,y:24}});
    for (const x of [9,18,26]) for (let y = 7.5; y <= 24; y += .5) expect(isOpen('cafe',x,y,props),`aisle ${x},${y}`).toBe(true);
    for (const target of [{x:9,y:5},{x:6,y:4.5},{x:10,y:4.5},{x:14,y:4.5},{x:6,y:7.8}]) {
      expect(isOpen('cafe',target.x,target.y,props)).toBe(true);
      expect(findPath('cafe',room.interior.spawn,target,props).length).toBeGreaterThan(0);
    }
    for (const fixture of props.filter(prop => ['toilet','sink','shower'].includes(prop.kind))) {
      const point = standAt('cafe',{x:fixture.x,y:fixture.y+(fixture.h||1)+.7},props);
      expect(findPath('cafe',room.interior.spawn,point,props).length,fixture.id).toBeGreaterThan(0);
    }
  });

  it('gives all additional restaurant workers a separate reachable bed in a real household', () => {
    const state = createState(), residents = Object.values(state.npcs);
    expect(residents).toHaveLength(Object.keys(createState().npcs).length);
    expect(residents.some(actor=>actor.home==='home_sale')).toBe(false);
    for (const id of staffIds) expect(state.npcs[id].workplace).toBe('cafe');
    for (const home of new Set(residents.map(actor => actor.home))) {
      const household = residents.filter(actor => actor.home === home), props = state.furniture[home];
      expect(props.filter(prop => prop.kind === 'bed').length,home).toBeGreaterThanOrEqual(household.length);
      const couples=household.filter(actor=>Object.entries(actor.relationships||{}).some(([id,rel])=>rel.status==='married'&&household.some(other=>other.id===id))).length/2;
      expect(new Set(household.map(actor => assignedBed(actor,props,residents)?.id)).size,home).toBe(household.length-couples); // married couples share a bed
      for (const bed of props.filter(prop => prop.kind === 'bed')) {
        const point = bedFoot(bed);
        expect(isOpen(home,point.x,point.y,props),bed.id).toBe(true);
        expect(findPath(home,building(home)!.interior.spawn,point,props).length,bed.id).toBeGreaterThan(0);
      }
    }
  });

  it('refreshes an untouched V7 restaurant and adds staff beds once without resetting resident progress', () => {
    const state = createState() as SavedState;
    state.interiorLayoutVersion = 7;
    state.furniture.cafe = oldRestaurant();
    state.furniture.home_market = state.furniture.home_market.filter(prop => !['home_market:bed5','home_market:bed6','home_market:bed7'].includes(prop.id)).map(prop => prop.id === 'home_market:books' ? {...prop,x:2,y:8} : prop.id === 'home_market:sofa' ? {...prop,x:3,y:11} : prop.id === 'home_market:table' ? {...prop,x:8,y:11} : prop);
    for(const home of ['home_garden','home_station'])state.furniture[home]=state.furniture[home].filter(prop=>prop.id!==`${home}:bed5`);
    for (const id of staffIds) delete state.npcs[id];
    state.npcs.rahul.cash = 15432;
    state.npcs.rahul.relationships.observer = { trust: 71, affection: 8, attraction: 0, status: 'friends', memories: ['We know one another.'] };
    const before = structuredClone(state.npcs.rahul);
    expect(migrateResidents(state)).toBe(true);
    expect(migrateLayouts(state)).toBe(true);
    expect(state.furniture.cafe).toEqual(building('cafe')!.interior.props);
    expect(state.furniture.home_market).toEqual(building('home_market')!.interior.props);
    for(const home of ['home_garden','home_station'])expect(state.furniture[home]).toEqual(building(home)!.interior.props);
    expect(state.npcs.rahul).toEqual({...before,sleepBedId:state.npcs.rahul.sleepBedId});expect(state.npcs.rahul.sleepBedId).toBeTruthy(); // migration freezes his bed, nothing else
    expect(Object.keys(state.npcs)).toHaveLength(Object.keys(createState().npcs).length);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    const saved = JSON.stringify(state);
    expect(migrateResidents(state)).toBe(false);
    expect(migrateLayouts(state)).toBe(false);
    expect(JSON.stringify(state)).toBe(saved);
  });

  it('preserves moved, rotated, bought, and deliberately removed restaurant furniture during the update', () => {
    const state = createState() as SavedState;
    state.interiorLayoutVersion = 7;
    state.furniture.cafe = oldRestaurant();
    const moved = {...state.furniture.cafe.find(prop => prop.id === 'cafe:table0')!,x:3,y:3,w:1,h:2,rotation:90};
    const purchased: Prop = {id:'purchased-cafe-sofa',kind:'sofa',name:'My restaurant sofa',x:2,y:15,w:3,h:1};
    state.furniture.cafe = state.furniture.cafe.filter(prop => !['cafe:table0','cafe:fridge'].includes(prop.id)).concat(moved,purchased);
    migrateLayouts(state);
    expect(state.furniture.cafe.find(prop => prop.id === moved.id)).toEqual(moved);
    expect(state.furniture.cafe.find(prop => prop.id === purchased.id)).toEqual(purchased);
    expect(state.furniture.cafe.some(prop => prop.id === 'cafe:fridge')).toBe(false);
    expect(state.furniture.cafe.some(prop => prop.id === 'cafe:table3')).toBe(false);
  });
});
