import { describe, expect, it } from 'vitest';
import { chooseParkingSpot, parkingBayVisual, parkingConnector, type ParkingSpot } from '../shared/parking';
import { ensureCommuterVehicles } from '../shared/transport';
import { createState, building, TOWN } from '../shared/world';
import { entranceConnection } from '../shared/streets';
import { findPath, isOpen, isRoadPoint } from '../shared/pathfinding';
import type { Point, Vehicle } from '../shared/types';

const distance = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.y-b.y);
function parked(id:string,spot:ParkingSpot):Vehicle {
  return {id,kind:'sedan',name:id,color:0x446688,x:spot.x,y:spot.y,zone:'town',facing:spot.facing,fuel:100,health:100,parking:spot};
}

describe('grass parking and mixed town fleet',()=>{
  it('provides a reachable off-road bay at every address while keeping the vehicle body clear',()=>{
    const state=createState();
    for(const address of TOWN.buildings){
      const spot=chooseParkingSpot(state,address.id,'test-car');
      expect(spot,address.id).toBeTruthy();
      expect(spot!.buildingId).toBe(address.id);
      expect(distance(spot!,address.door),address.id).toBeLessThanOrEqual(28);
      expect(isRoadPoint(spot!),address.id).toBe(false);
      expect(isRoadPoint(spot!.road),address.id).toBe(true);
      expect(findPath('town',spot!,address.door).length,address.id).toBeGreaterThan(0);
      const connector=parkingConnector(spot!.road,spot!);
      expect(connector.length,address.id).toBeGreaterThan(0);
      for(const [start,end] of [[spot!.road,spot!],[spot!,spot!.road]]){
        expect(parkingConnector(start,end).at(-1),address.id).toEqual(end);
        for(let i=0;i<=20;i++){
          const point={x:start.x+(end.x-start.x)*i/20,y:start.y+(end.y-start.y)*i/20};
          const along=spot!.facing==='left'||spot!.facing==='right';
          for(const [dx,dy] of (along?[[-1.65,-1.05],[-1.65,1.05],[1.65,-1.05],[1.65,1.05]]:[[-1.05,-1.65],[-1.05,1.65],[1.05,-1.65],[1.05,1.65]])){
            expect(isOpen('town',point.x+dx,point.y+dy),`${address.id} body at ${JSON.stringify(point)}`).toBe(true);
          }
        }
      }
      expect(parkingConnector(spot!,spot!).length).toBeGreaterThan(0);
    }
  });

  it('does not allocate an occupied or reserved bay, even when cars arrive together',()=>{
    const state=createState(),allocated:ParkingSpot[]=[];
    for(let i=0;i<8;i++){
      const spot=chooseParkingSpot(state,'office',`car-${i}`);expect(spot).toBeTruthy();
      for(const old of allocated)expect(distance(old,spot!)).toBeGreaterThanOrEqual(3.1);
      const car=parked(`car-${i}`,spot!);
      if(i%2){car.x=70;car.y=27;car.driver=`driver-${i}`;delete car.parking;car.parkingTarget=spot;}
      state.vehicles.push(car);allocated.push(spot!);
    }
    // Re-reading the same destination does not treat the current car's own bay as occupied.
    const first=state.vehicles.find(v=>v.id==='car-0')!;
    expect(chooseParkingSpot(state,'office',first.id)).toMatchObject({x:first.x,y:first.y});
  });

  it('rejects long connectors and manoeuvres through a building instead of teleporting',()=>{
    expect(parkingConnector({x:5,y:27},{x:40,y:27})).toEqual([]);
    expect(parkingConnector({x:83,y:15},{x:83,y:22})).toEqual([]);
    expect(parkingConnector({x:NaN,y:27},{x:5,y:27})).toEqual([]);
    expect(chooseParkingSpot(createState(),'missing-address','missing-car')).toBeUndefined();
  });

  it('parks established private cars at home and assigned delivery vehicles at work exactly once',()=>{
    const state=createState(),original=structuredClone(state.vehicles);ensureCommuterVehicles(state);
    const fleet=state.vehicles.filter(v=>v.id.startsWith('commute-'));
    expect(fleet.map(v=>v.ownerId).sort()).toEqual(['rahul','vikram']);
    expect(new Set(fleet.map(v=>v.kind))).toEqual(new Set(['hatchback','sedan']));
    for(const car of fleet){
      const actor=state.npcs[car.id.slice('commute-'.length)];
      expect(car.parking?.buildingId).toBe(actor.home);expect(isRoadPoint(car)).toBe(false);
      expect(parkingConnector(car,car.parking!.road).length,car.id).toBeGreaterThan(0);
      const workplace=chooseParkingSpot(state,actor.workplace,car.id);
      expect(workplace,car.id).toBeTruthy();
      expect(findPath('town',car.parking!.road,workplace!.road,undefined,true).length,car.id).toBeGreaterThan(0);
    }
    for(const existing of original)expect(state.vehicles.find(v=>v.id===existing.id)).toEqual(existing);
    const companyFleet=state.vehicles.filter(v=>v.companyId);
    expect(companyFleet).toHaveLength(7);
    expect(companyFleet.filter(v=>v.companyId==='cafe')).toHaveLength(5);
    expect(companyFleet.filter(v=>v.companyId==='garage')).toHaveLength(2);
    for(const vehicle of companyFleet){
      expect(vehicle.assignedTo).toBeTruthy();expect(vehicle.ownerId).toBeUndefined();
      expect(vehicle.parking?.buildingId).toBe(vehicle.companyId);expect(isRoadPoint(vehicle)).toBe(false);
      expect(parkingConnector(vehicle,vehicle.parking!.road).length).toBeGreaterThan(0);
    }
    expect(state.vehicles.filter(v=>v.id.startsWith('town-'))).toHaveLength(0);
    const snapshot=structuredClone(state.vehicles);ensureCommuterVehicles(state);expect(state.vehicles).toEqual(snapshot);
  });

  it('preserves custom positions, drivers, fuel and damage while migrating only legacy generated parking',()=>{
    const state=createState(),home=building(state.npcs.rahul.home)!,kerb=entranceConnection(home)!;
    const old:Vehicle={id:'commute-rahul',kind:'car',name:"Rahul's car",...kerb,color:0x446688,zone:'town',facing:'left',fuel:37,health:63};
    state.vehicles.push(old);ensureCommuterVehicles(state);
    expect(old).toMatchObject({kind:'hatchback',fuel:37,health:63});expect(old.parking?.buildingId).toBe(home.id);expect(isRoadPoint(old)).toBe(false);
    Object.assign(old,{x:27,y:58,driver:'p',fuel:12,health:42});delete old.parking;
    const before=structuredClone(old);ensureCommuterVehicles(state);expect(old).toEqual(before);
    delete old.driver;const custom=structuredClone(old);ensureCommuterVehicles(state);expect(old).toEqual(custom);
    const saved=JSON.parse(JSON.stringify(state));ensureCommuterVehicles(saved);
    expect(saved.vehicles.find((v:Vehicle)=>v.id===old.id)).toEqual(old);
  });
});

import { allMarkedParkingBays, chooseEmergencyStop, isRoadTile, isValidParkingBay, migrateParking, SERVICE_HOME_BAYS, vehicleInMarkedBay, vehicleInServiceHomeBay } from '../shared/parking';
import { Simulation } from '../shared/sim';

describe('town-wide zero road parking audit',()=>{
  it('every marked bay in town is fully off-road, including intersections',()=>{
    const bays=allMarkedParkingBays();
    expect(bays.length).toBeGreaterThan(200);
    for(const bay of bays){
      expect(isValidParkingBay(bay),JSON.stringify(bay)).toBe(true);
      expect(isRoadTile(bay),JSON.stringify(bay)).toBe(false);
    }
    // Exact screenshot cases: Sarafa Bazaar road between Sarafa Social and
    // Pulse Nightclub, and the Gupta House door frontage, are not bays.
    expect(isRoadTile({x:102,y:76})).toBe(true);
    expect(bays.some(bay=>Math.hypot(bay.x-102,bay.y-76)<2)).toBe(false);
    expect(bays.some(bay=>Math.hypot(bay.x-76.5,bay.y-125.8)<2.2)).toBe(false);
  });

  it('fresh town spawns no idle vehicle on a road tile',()=>{
    const sim=new Simulation();
    for(const vehicle of sim.state.vehicles){
      if(vehicle.zone!=='town'||vehicle.driver)continue;
      expect(isRoadTile(vehicle),vehicle.id).toBe(false);
      expect(vehicleInMarkedBay(vehicle),vehicle.id).toBe(true);
    }
    for(const ambulance of sim.state.vehicles.filter(v=>v.kind==='ambulance'))
      expect(vehicleInServiceHomeBay(ambulance),ambulance.id).toBe(true);
  });

  it('old-save migration moves road/intersection/door/overlap parking into bays',()=>{
    const state=createState();
    const mk=(id:string,x:number,y:number,extra:Partial<Vehicle>={}):Vehicle=>({id,kind:'sedan',name:id,color:0,x,y,zone:'town',facing:'right',fuel:100,health:100,...extra});
    state.vehicles.push(
      mk('road-ambulance',80,58,{kind:'ambulance'}),           // Sarafa intersection
      mk('door-car',49.5,71.8),                                 // Gupta House door
      mk('overlap-a',48,53.4),mk('overlap-b',48.6,53.4),       // overlapping pair
      mk('grass-bike',60,66,{kind:'motorcycle'}),               // random grass
      mk('player-road',27,58,{ownerId:'player-1'}),
    );
    state.players['player-1']={id:'player-1'} as never;
    migrateParking(state);
    const idle=state.vehicles.filter(v=>v.zone==='town'&&!v.driver);
    for(const vehicle of idle){
      expect(isRoadTile(vehicle),vehicle.id).toBe(false);
      expect(vehicleInMarkedBay(vehicle),vehicle.id).toBe(true);
      expect(vehicle.parking?.temporary,vehicle.id).toBeFalsy();
    }
    for(let i=0;i<idle.length;i++)for(let j=i+1;j<idle.length;j++)
      expect(distance(idle[i],idle[j]),`${idle[i].id}/${idle[j].id}`).toBeGreaterThanOrEqual(3.1);
    expect(vehicleInServiceHomeBay(state.vehicles.find(v=>v.id==='road-ambulance')!)).toBe(true);
  });

  it('ambulances park in side bays beside the hospital, entrance clear',()=>{
    const hospital=building('hospital')!;
    // Every home bay sits east of the building, clear of the door walkway.
    for(const bay of SERVICE_HOME_BAYS.hospital){
      expect(bay.x).toBeGreaterThan(hospital.x+hospital.w);
      expect(distance(bay,hospital.door)).toBeGreaterThan(6);
      expect(isValidParkingBay(bay)).toBe(true);
    }
    // Fresh ambulances spawn in those side bays, not in front of the door.
    const sim=new Simulation();
    for(const ambulance of sim.state.vehicles.filter(v=>v.kind==='ambulance')){
      expect(vehicleInServiceHomeBay(ambulance),ambulance.id).toBe(true);
      expect(distance(ambulance,hospital.door)).toBeGreaterThan(6);
    }
    // An old save with an ambulance on the entrance apron migrates aside.
    const state=createState();
    const old=state.vehicles.find(v=>v.id==='ambulance')!;
    Object.assign(old,{x:80,y:24.2,facing:'right'});delete old.driver;delete old.parking;
    migrateParking(state);
    expect(vehicleInServiceHomeBay(old)).toBe(true);
    expect(distance(old,hospital.door)).toBeGreaterThan(6);
  });

  it('ambulance emergency stop prefers an off-road bay, hospital ends in home bay',()=>{
    const state=createState();
    const ambulance=state.vehicles.find(v=>v.id==='ambulance')!;
    const scene=chooseEmergencyStop(state,'bar',ambulance.id);
    expect(scene).toBeTruthy();expect(isRoadTile(scene!)).toBe(false);expect(scene!.temporary).toBeFalsy();
    const hospital=chooseEmergencyStop(state,'hospital',ambulance.id);
    expect(SERVICE_HOME_BAYS.hospital.some(bay=>bay.x===hospital!.x&&bay.y===hospital!.y)).toBe(true);
  });

  it('paramedic drives an abandoned ambulance back to hospital instead of walking away',()=>{
    const sim=new Simulation();sim.addPlayer('observer','Observer','female');sim.state.eventsEnabled=false;
    const ambulance=sim.state.vehicles.find(v=>v.id==='ambulance')!;
    Object.assign(ambulance,{x:80,y:52,facing:'right'});delete ambulance.driver;delete ambulance.parking;delete ambulance.assignedTo;
    const medic=Object.values(sim.state.npcs).find(a=>a.job==='Paramedic')!;
    Object.assign(medic,{zone:'town',x:78,y:50,activity:'Returning to duty',needs:{...medic.needs,health:100,hunger:90,water:90,energy:90,hygiene:90,social:90}});
    delete medic.vehicle;medic.jailUntil=0;medic.hospitalUntil=0;delete medic.urgentNeed;
    for(let i=0;i<240&&!vehicleInServiceHomeBay(ambulance);i++)sim.tick(1);
    expect(vehicleInServiceHomeBay(ambulance)).toBe(true);
    expect(isRoadTile(ambulance)).toBe(false);
  });
});

describe('parking bay visuals sized to the vehicle',()=>{
  it('gives two-wheelers a small narrow bay, cars a medium bay, service vehicles a larger bay',()=>{
    const scooter=parkingBayVisual('scooter','down');
    const motorcycle=parkingBayVisual('motorcycle','down');
    const car=parkingBayVisual('sedan','down');
    const suv=parkingBayVisual('suv','down');
    const ambulance=parkingBayVisual('ambulance','down');
    const fire=parkingBayVisual('fireengine','down');
    // Narrower and shorter than a car bay, never the old 34x52px slab.
    expect(scooter.width).toBeLessThan(car.width);
    expect(motorcycle.width).toBeLessThan(car.width);
    expect(scooter.width*16).toBeLessThan(20);
    expect(scooter.length*16).toBeLessThan(52);
    expect(car.width).toBeLessThan(suv.width);
    expect(suv.width).toBeLessThanOrEqual(ambulance.width);
    expect(ambulance).toEqual(fire);
    expect(ambulance.length).toBeGreaterThan(car.length);
    // Every bay still contains its sprite footprint with a small margin.
    for(const bay of [scooter,motorcycle,car,suv,ambulance]){
      expect(bay.width).toBeGreaterThan(.8);
      expect(bay.length).toBeGreaterThan(2.4);
      expect(bay.length).toBeLessThan(3.4);
    }
  });

  it('orients the bay with the parked vehicle',()=>{
    // Cars turn with their facing; parked two-wheelers stand upright, so
    // their narrow bay stays vertical even when recorded facing sideways.
    expect(parkingBayVisual('sedan','right').horizontal).toBe(true);
    expect(parkingBayVisual('sedan','down').horizontal).toBe(false);
    expect(parkingBayVisual('scooter','right').horizontal).toBe(false);
    expect(parkingBayVisual('bike','left')).toEqual(parkingBayVisual('motorcycle','left'));
    expect(parkingBayVisual('fire','up')).toEqual(parkingBayVisual('fireengine','up'));
    expect(parkingBayVisual('unknown-kind','up')).toEqual(parkingBayVisual('car','up'));
  });
});

import { BUSINESS_LOT_CAPACITY, BUSINESS_LOT_IDS, BUSINESS_LOT_SIZE, businessParkingLot, vehicleInBusinessLot } from '../shared/parking';
import { grassBlockDecor } from '../shared/grass-blocks';

describe('small permanent lots, no empty parking boxes', () => {
  it('business/govt lots are small and on their own block; homes have none', () => {
    for (const id of BUSINESS_LOT_IDS) {
      const lot = businessParkingLot(id);
      // Small everywhere except fleet-sized lots (cafe scooters,
      // garage vans + city taxis), which hold their whole fleet.
      expect(lot.length, id).toBeLessThanOrEqual(Math.max(BUSINESS_LOT_SIZE, 6, BUSINESS_LOT_CAPACITY[id] || 0));
      const door = building(id)!.door;
      for (const bay of lot) expect(distance(bay, door), `${id} bay`).toBeLessThanOrEqual(24);
    }
    for (const home of TOWN.buildings.filter(b => /home|house|apartment|residency/i.test(b.id) && b.id !== 'mayor_house'))
      expect(BUSINESS_LOT_IDS, home.id).not.toContain(home.id);
  });

  it('whole cafe + garage/taxi fleets fit in their own lots on a fresh town', () => {
    // Regression: 15 cafe scooters and 2 garage vans + 12 tier taxis overflowed
    // the generic 8/6-bay lots, so migration left them scattered across
    // the road instead of in their own parking lot.
    const sim = new Simulation();
    const fleet = sim.state.vehicles.filter(v => ['cafe', 'garage', 'taxi'].includes(v.companyId || ''));
    expect(fleet.filter(v => v.companyId === 'cafe')).toHaveLength(15);
    expect(fleet.filter(v => v.companyId === 'taxi')).toHaveLength(22);
    // Cafe/garage fleets sit in their own lots; tier taxis stage at stands
    // across town (bike/auto/mini/premier), not all at Patel Motors.
    for (const vehicle of fleet.filter(v => v.companyId !== 'taxi'))
      expect(vehicleInBusinessLot(vehicle), `${vehicle.id} at ${vehicle.x},${vehicle.y}`).toBe(true);
    // And a scattered extra cafe scooter migrates into the lot, not
    // merely to the nearest marked bay across the road.
    sim.state.vehicles.push({ id: 'cafe-scooter-scattered', kind: 'scooter', name: 'Cafe scooter',
      x: 119, y: 74, zone: 'town', facing: 'right', color: 0xd5b365, fuel: 90, health: 100,
      companyId: 'cafe', assignedTo: 'food_courier',
      parking: { x: 119, y: 74, road: { x: 119, y: 76 }, facing: 'right', manual: true, parkedBy: 'food_courier' } });
    migrateParking(sim.state);
    const extra = sim.state.vehicles.find(v => v.id === 'cafe-scooter-scattered')!;
    expect(vehicleInBusinessLot(extra)).toBe(true);
  });

  it('visitors to a business/govt block park in its lot first', () => {
    const state = createState();
    const spot = chooseParkingSpot(state, 'community_aid', 'visitor-car')!;
    expect(businessParkingLot('community_aid').some(b => b.x === spot.x && b.y === spot.y)).toBe(true);
  });

  it('no painted empty parking-bay decor anywhere on grass', () => {
    expect(grassBlockDecor().some(item => item.kind === 'parking-bay')).toBe(false);
  });
});
