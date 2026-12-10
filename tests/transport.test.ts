import { describe, expect, it } from 'vitest';
import { pinWorkplaceOnDuty } from './helpers/roster';
import { Simulation } from '../shared/sim';
import { findPath, isOpen, isRoadPoint } from '../shared/pathfinding';
import { building, createState } from '../shared/world';
import { entranceConnection } from '../shared/streets';
import { vehicleSpeed } from '../shared/movement';
import { chooseParkingSpot } from '../shared/parking';
import type { Vehicle } from '../shared/types';
import { assignedCompanyVehicle, journeyVehicle } from '../shared/vehicle-economy';
import { onShift } from '../shared/work';

function commute(){const s=new Simulation();pinWorkplaceOnDuty(s.state,'garage');s.state.npcs.rahul.remoteWork={week:0,days:[2,3],verifiedDays:[2,3]};s.addPlayer('p','Tester','male');s.state.minutes=500;s.state.eventsEnabled=false;return s;}
function reachOffice(s:Simulation,sample:(s:Simulation)=>void=()=>{}){
  for(let i=0;i<800;i++){s.tick(.25);sample(s);if(s.state.npcs.rahul.zone==='office')return;}
  throw new Error('Rahul did not reach the office');
}
function workCommute(){
  const s=commute();s.state.minutes=600;
  // Hold unrelated routines while the real commuter brain handles work and home.
  for(const resident of Object.values(s.state.npcs)){
    resident.following='transport-fixture';resident.lastMeal=999;
    for(const need of Object.keys(resident.needs) as (keyof typeof resident.needs)[])resident.needs[need]=100;
  }
  delete s.state.npcs.rahul.following;
  return s;
}
function advanceUntil(s:Simulation,predicate:()=>boolean,sample:()=>void=()=>{}){
  for(let i=0;i<2000;i++){
    s.tick(.1);sample();if(predicate())return;
  }
  throw new Error('The resident did not complete the expected journey stage');
}

describe('resident car journeys',()=>{
  it('uses separate cached routes that keep cars inside the road at every turn',{timeout:60000},()=> {
    const from=entranceConnection(building('home_office')!)!,to=entranceConnection(building('office')!)!;
    expect(findPath('town',from,to).length).toBeGreaterThan(0);
    const road=findPath('town',from,to,undefined,true);
    expect(road.length).toBeGreaterThan(0);
    for(let i=0;i<road.length;i++){
      expect(isRoadPoint(road[i]),JSON.stringify(road[i])).toBe(true);
      if(i)for(let t=0;t<=10;t++)expect(isRoadPoint({x:road[i-1].x+(road[i].x-road[i-1].x)*t/10,y:road[i-1].y+(road[i].y-road[i-1].y)*t/10})).toBe(true);
    }
    expect(findPath('town',from,{x:50,y:33},undefined,true)).toEqual([]);
  });
  it('walks to a real car, drives on the street and parks before entering work',{timeout:60000},()=> {
    const s=commute();let boarded=false,streetApproach=false,pulledOut=false,parkedOffRoad=false;
    const previous=new Map<string,{x:number;y:number}>();
    reachOffice(s,sim=>{const a=sim.state.npcs.rahul,v=sim.state.vehicles.find(v=>v.id==='commute-rahul')!;
      if(a.zone==='town'&&!a.vehicle)streetApproach=true;
      const before=previous.get(v.id);if(before)expect(Math.hypot(v.x-before.x,v.y-before.y)).toBeLessThanOrEqual(2.01);previous.set(v.id,{x:v.x,y:v.y});
      if(a.vehicle){
        boarded=true;expect(streetApproach).toBe(true);expect(v.driver).toBe(a.id);expect([v.x,v.y]).toEqual([a.x,a.y]);
        expect(a.activity).toMatch(/^(Driving|Parking|Pulling out)/);
        expect(isOpen('town',a.x,a.y)).toBe(true);
        if(a.activity.startsWith('Driving'))expect(isRoadPoint(a)).toBe(true);
        if(a.activity.startsWith('Pulling out'))pulledOut=true;
        if(a.activity.startsWith('Parking')&&!isRoadPoint(a))parkedOffRoad=true;
      }
    });
    const parked=s.state.vehicles.find(v=>v.id==='commute-rahul')!;
    expect(boarded).toBe(true);expect(parked.driver).toBeUndefined();expect(s.state.npcs.rahul.vehicle).toBeUndefined();
    expect(parked.zone).toBe('town');expect(isRoadPoint(parked)).toBe(false);expect(parked.parking?.buildingId).toBe('office');
    expect(parked).toMatchObject({x:parked.parking!.x,y:parked.parking!.y});expect(parked.parkingTarget).toBeUndefined();
    expect(pulledOut).toBe(true);expect(parkedOffRoad).toBe(true);expect(parked.fuel).toBeLessThan(100);
  });
  it('resumes a saved journey without recreating the car or leaving its driver behind',{timeout:60000},()=> {
    let s=commute();
    for(let i=0;i<500&&!s.state.npcs.rahul.vehicle;i++)s.tick(.25);
    expect(s.state.npcs.rahul.vehicle).toBe('commute-rahul');
    const saved=structuredClone(s.state.vehicles.find(v=>v.id==='commute-rahul')!);
    s=new Simulation(JSON.parse(JSON.stringify(s.state)));
    expect(s.state.vehicles.find(v=>v.id===saved.id)).toEqual(saved);
    reachOffice(s);
    expect(s.state.vehicles.filter(v=>v.id===saved.id)).toHaveLength(1);
    expect(s.state.vehicles.find(v=>v.id===saved.id)!.driver).toBeUndefined();
  });
  it.each(['occupied','broken','empty'] as const)('walks when its car is %s',reason=>{
    const s=commute(),car=s.state.vehicles.find(v=>v.id==='commute-rahul')!;
    // Occupied with the owner's borrowing permission: without it this is
    // vehicle theft, Rahul reports it and police recover the car (driver
    // cleared) before he reaches the office, which is a different test.
    if(reason==='occupied'){const p=s.state.players.p;p.zone='town';p.x=car.x;p.y=car.y;car.permission={actorId:p.id,grantedBy:'rahul',until:s.state.minutes+1440};s.command(p.id,{type:'vehicle',vehicleId:car.id});}
    else if(reason==='broken')car.health=0;else car.fuel=0;
    reachOffice(s,sim=>expect(sim.state.npcs.rahul.vehicle).toBeUndefined());
    if(reason==='occupied')expect(car.driver).toBe('p');
  });
  it('adds the fleet once to older saves and preserves existing vehicle progress',{timeout:60000},()=> {
    const state=createState(),original=structuredClone(state.vehicles);
    const s=new Simulation(state),car=s.state.vehicles.find(v=>v.id==='commute-rahul')!;
    car.x=27;car.y=58;car.fuel=36;car.health=74; // abandoned on an intersection
    const loaded=new Simulation(JSON.parse(JSON.stringify(s.state)));
    const migrated=loaded.state.vehicles.filter(v=>v.id===car.id);
    expect(migrated).toHaveLength(1);
    expect(migrated[0]).toMatchObject({fuel:36,health:74}); // progress preserved, road parking is not
    expect(migrated[0].parking?.temporary).toBeFalsy();
    for(const existing of original)expect(loaded.state.vehicles.find(v=>v.id===existing.id)).toMatchObject({id:existing.id,kind:existing.kind,fuel:existing.fuel,health:existing.health});
  });
  // Five full commutes with a save/reload at each stage: inherently over
  // the default 60s when test files run in parallel, so allow longer.
  it('resumes every commute stage without teleporting a vehicle or losing its driver',{timeout:180000},()=> {
    for(const stage of ['collect','merge','drive','park','walking']){
      let s=workCommute();
      advanceUntil(s,()=>{
        const actor=s.state.npcs.rahul,car=s.state.vehicles.find(v=>v.id==='commute-rahul')!;
        // Observe private route stages only to choose precisely when to save.
        const goal=(s as any).goals.get(actor.id);
        return stage==='walking'?actor.zone==='town'&&!actor.vehicle&&car.parking?.buildingId==='office':goal?.commute?.stage===stage;
      });
      const savedCar=structuredClone(s.state.vehicles.find(v=>v.id==='commute-rahul')!);
      s=new Simulation(JSON.parse(JSON.stringify(s.state)));
      expect(s.state.vehicles.find(v=>v.id===savedCar.id),stage).toEqual(savedCar);
      let previous={x:savedCar.x,y:savedCar.y};
      advanceUntil(s,()=>s.state.npcs.rahul.zone==='office',()=>{
        const actor=s.state.npcs.rahul,car=s.state.vehicles.find(v=>v.id===savedCar.id)!;
        expect(Math.hypot(car.x-previous.x,car.y-previous.y),stage).toBeLessThanOrEqual(.801);
        previous={x:car.x,y:car.y};
        if(car.driver){expect(car.driver).toBe(actor.id);expect(actor.vehicle).toBe(car.id);expect(car.x).toBe(actor.x);expect(car.y).toBe(actor.y);}
        else expect(actor.vehicle).toBeUndefined();
      });
      const parked=s.state.vehicles.find(v=>v.id===savedCar.id)!;
      expect(isRoadPoint(parked),stage).toBe(false);expect(parked.parking?.buildingId).toBe('office');
      expect(parked.driver).toBeUndefined();expect(parked.parkingTarget).toBeUndefined();
      expect(s.state.vehicles.filter(v=>v.id===savedCar.id)).toHaveLength(1);
      for(const other of s.state.vehicles.filter(v=>v.id!==parked.id&&!v.driver&&v.zone==='town'))
        expect(Math.hypot(other.x-parked.x,other.y-parked.y),`${stage}: ${other.id}`).toBeGreaterThanOrEqual(3);
    }
  });
  it('collects its car after work, parks near home and leaves it stationary while indoors',{timeout:60000},()=> {
    const s=workCommute();advanceUntil(s,()=>s.state.npcs.rahul.zone==='office');
    const actor=s.state.npcs.rahul,car=s.state.vehicles.find(v=>v.id==='commute-rahul')!;
    expect(car.parking?.buildingId).toBe('office');
    // End the shift and begin the normal overnight routine without simulating an unrelated day.
    s.state.minutes=1320;for(const need of Object.keys(actor.needs) as (keyof typeof actor.needs)[])actor.needs[need]=90;
    let droveHome=false;
    advanceUntil(s,()=>actor.zone===actor.home,()=>{if(actor.vehicle===car.id)droveHome=true;});
    expect(droveHome).toBe(true);expect(car.parking?.buildingId).toBe(actor.home);expect(isRoadPoint(car)).toBe(false);
    const home=building(actor.home)!;expect(Math.hypot(car.x-home.door.x,car.y-home.door.y)).toBeLessThan(28);
    expect(car.driver).toBeUndefined();expect(actor.vehicle).toBeUndefined();
    const parked=structuredClone(car);s.tick(20);
    expect(car).toEqual(parked);expect(actor.zone).toBe(actor.home);
  });
  it('uses a purchased vehicle for its owner regardless of the vehicle ID',{timeout:60000},()=> {
    const s=workCommute(),actor=s.state.npcs.rahul,car=s.state.vehicles.find(v=>v.ownerId===actor.id)!;
    car.id='owned-rahul-roadster-bike';car.kind='motorcycle';car.modelId='roadster-bike';
    let boarded=false;
    advanceUntil(s,()=>actor.zone==='office',()=>{boarded||=actor.vehicle===car.id;});
    expect(boarded).toBe(true);expect(car.parking?.buildingId).toBe('office');expect(car.driver).toBeUndefined();
    expect(s.state.vehicles.filter(v=>v.ownerId===actor.id)).toEqual([car]);
  });
  it('drives an assigned restaurant scooter, survives a reload and parks before handing over food',{timeout:60000},()=> {
    let s=workCommute();s.state.minutes=500;
    const playerId='p',riderId=Object.values(s.state.npcs).find(actor=>actor.job==='Food delivery rider'&&onShift(actor,s.state.minutes))!.id;
    Object.assign(s.state.players[playerId],{zone:'town',x:112,y:58});
    Object.assign(s.state.npcs[riderId],{zone:'cafe',x:6,y:8});
    Object.assign(s.state.npcs.sunita,{zone:'cafe',x:5,y:5});
    const scooter=assignedCompanyVehicle(s.state,s.state.npcs[riderId])!;
    expect(scooter.companyId).toBe('cafe');expect(scooter.assignedTo).toBe(riderId);
    expect(s.command(playerId,{type:'foodOrder',item:'poha',quantity:1})).toContain('Order placed');
    let drove=false,reloaded=false,previous={x:scooter.x,y:scooter.y};
    for(let i=0;i<2000&&s.state.foodOrders![0].status!=='delivered';i++){
      s.tick(.1);
      const rider=s.state.npcs[riderId],vehicle=assignedCompanyVehicle(s.state,rider)!;
      expect(Math.hypot(vehicle.x-previous.x,vehicle.y-previous.y)).toBeLessThanOrEqual(.801);
      previous={x:vehicle.x,y:vehicle.y};
      if(rider.vehicle){
        drove=true;expect(rider.vehicle).toBe(vehicle.id);expect(vehicle.driver).toBe(rider.id);
        expect(s.state.players[playerId].inventory.poha).toBe(1); // Only the starter portion is available in transit.
        if(!reloaded&&rider.activity.startsWith('Driving')){
          const saved=structuredClone(vehicle);s=new Simulation(JSON.parse(JSON.stringify(s.state)));
          expect(assignedCompanyVehicle(s.state,s.state.npcs[riderId])).toEqual(saved);reloaded=true;
        }
      }
    }
    const rider=s.state.npcs[riderId],vehicle=assignedCompanyVehicle(s.state,rider)!;
    expect(s.state.foodOrders![0].status).toBe('delivered');
    expect(s.state.foodOrders![0].courierId).toBe(riderId);expect(drove).toBe(true);expect(reloaded).toBe(true);
    expect(s.state.players[playerId].inventory.poha).toBe(2);expect(rider.vehicle).toBeUndefined();expect(vehicle.driver).toBeUndefined();
    expect(vehicle.fuel).toBeLessThan(100);expect(vehicle.parkingTarget).toBeUndefined();expect(isRoadPoint(vehicle)).toBe(false);
    expect(Math.hypot(vehicle.x-112,vehicle.y-58)).toBeLessThan(28);
    expect(journeyVehicle(s.state,rider,'Serving customers')).toBe(vehicle);
    delete rider.following;
    let droveBack=false;
    advanceUntil(s,()=>rider.zone==='cafe',()=>{droveBack||=rider.vehicle===vehicle.id;});
    expect(droveBack).toBe(true);expect(vehicle.parking?.buildingId).toBe('cafe');expect(vehicle.driver).toBeUndefined();
  });
  it('lets players enter, drive and park every civilian model at its shared movement speed',{timeout:60000},()=> {
    for(const kind of ['car','hatchback','sedan','suv','van','pickup','auto','motorcycle','scooter']){
      const s=workCommute(),p=s.state.players.p,spot=chooseParkingSpot(s.state,'playerhome','test-ride')!;
      const car:Vehicle={id:'test-ride',kind,name:'Test ride',color:0x518b96,zone:'town',...spot,parking:spot,fuel:100,health:100,ownerId:p.id};
      s.state.vehicles.push(car);Object.assign(p,{zone:'town',x:car.x,y:car.y});
      const start={x:car.x,y:car.y},road=car.parking?.road;
      expect(s.command(p.id,{type:'vehicle',vehicleId:car.id}),kind).toContain('Driving');
      // All player-accessible bays have clear access towards the adjoining street.
      const dx=road?road.x-start.x:1,dy=road?road.y-start.y:0,length=Math.hypot(dx,dy);
      s.command(p.id,{type:'move',dx:dx/length,dy:dy/length});s.tick(.1);
      expect(Math.hypot(car.x-start.x,car.y-start.y),kind).toBeCloseTo(vehicleSpeed(kind)*.1,5);
      expect([car.x,car.y]).toEqual([p.x,p.y]);
      expect(s.command(p.id,{type:'vehicle'})).toContain('parked');
      expect(car.driver).toBeUndefined();expect(p.vehicle).toBeUndefined();expect(car.parkingTarget).toBeUndefined();
    }
  });
});
