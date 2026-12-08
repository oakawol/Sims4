import { describe, expect, it } from 'vitest';
import { chooseParkingSpot, parkingConnector, type ParkingSpot } from '../shared/parking';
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
          for(const [dx,dy] of [[-1.3,-1.3],[-1.3,1.3],[1.3,-1.3],[1.3,1.3]]){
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
    expect(companyFleet).toHaveLength(6);
    expect(companyFleet.filter(v=>v.companyId==='cafe')).toHaveLength(4);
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
