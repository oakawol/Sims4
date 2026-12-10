import { describe, expect, it } from 'vitest';
import { pinWorkplaceOnDuty } from './helpers/roster';
import { Simulation } from '../shared/sim';
import { assignedCompanyVehicle, journeyVehicle } from '../shared/vehicle-economy';
import { building } from '../shared/world';
import { isRoadPoint } from '../shared/pathfinding';

function delivery(outdoorCustomer?: {x:number;y:number}) {
  const sim=new Simulation();pinWorkplaceOnDuty(sim.state,'cafe');sim.addPlayer('p','Delivery customer','male');sim.state.minutes=500;sim.state.eventsEnabled=false;
  if(outdoorCustomer)Object.assign(sim.state.players.p,{zone:'town',...outdoorCustomer});
  for(const npc of Object.values(sim.state.npcs)){
    npc.lastMeal=999;npc.following='hold-unrelated-routines';
    for(const key of Object.keys(npc.needs) as (keyof typeof npc.needs)[])npc.needs[key]=100;
  }
  const rider=sim.state.npcs.food_courier;delete rider.following;Object.assign(rider,{zone:'cafe',x:6,y:8});
  Object.assign(sim.state.npcs.sunita,{zone:'cafe',x:5,y:5});
  expect(sim.command('p',{type:'foodOrder',item:'dosa',quantity:1})).toContain('Order placed');
  for(let i=0;i<2400&&sim.state.foodOrders![0].status!=='delivered';i++)sim.tick(.1);
  expect(sim.state.foodOrders![0].status).toBe('delivered');
  expect(sim.state.foodOrders![0].courierId).toBe(rider.id);
  return sim;
}
function returnToCafe(sim:Simulation,reloadAt?:'walk'|'drive') {
  const riderId='food_courier',vehicleId=assignedCompanyVehicle(sim.state,sim.state.npcs[riderId])!.id;
  let mounted=false,droveOnRoad=false,reloaded=false,walkedBack=false;
  let previousVehicle={...sim.state.vehicles.find(vehicle=>vehicle.id===vehicleId)!};
  const deliveredInventory=sim.state.players.p.inventory.dosa,cash=sim.state.players.p.cash;
  for(let i=0;i<2600;i++){
    const rider=sim.state.npcs[riderId],vehicle=assignedCompanyVehicle(sim.state,rider)!;
    if(rider.zone==='cafe'&&!rider.deliveryReturn&&!rider.vehicle&&vehicle.parking?.buildingId==='cafe')break;
    sim.tick(.1);
    expect(Math.hypot(vehicle.x-previousVehicle.x,vehicle.y-previousVehicle.y)).toBeLessThanOrEqual(.801);
    if(rider.vehicle){mounted=true;expect(rider.vehicle).toBe(vehicleId);expect(vehicle.driver).toBe(rider.id);droveOnRoad ||= isRoadPoint(rider);}
    else if(rider.zone==='town'&&rider.activity.includes('Returning restaurant delivery scooter'))walkedBack=true;
    previousVehicle={...vehicle};
    if(!reloaded&&(reloadAt==='walk'&&walkedBack||reloadAt==='drive'&&rider.vehicle===vehicleId&&isRoadPoint(rider))){
      const savedVehicle=structuredClone(vehicle);sim=new Simulation(JSON.parse(JSON.stringify(sim.state)));
      expect(assignedCompanyVehicle(sim.state,sim.state.npcs[riderId])).toEqual(savedVehicle);reloaded=true;
    }
  }
  const rider=sim.state.npcs[riderId],vehicle=assignedCompanyVehicle(sim.state,rider)!;
  expect(rider.zone).toBe('cafe');expect(rider.deliveryReturn).toBeUndefined();expect(rider.vehicle).toBeUndefined();
  expect(vehicle.id).toBe(vehicleId);expect(vehicle.parking?.buildingId).toBe('cafe');expect(vehicle.driver).toBeUndefined();expect(vehicle.parkingTarget).toBeUndefined();
  expect(Math.hypot(vehicle.x-building('cafe')!.door.x,vehicle.y-building('cafe')!.door.y)).toBeLessThan(28);
  expect(mounted).toBe(true);expect(droveOnRoad).toBe(true);expect(walkedBack).toBe(true);if(reloadAt)expect(reloaded).toBe(true);
  expect(sim.state.players.p.inventory.dosa).toBe(deliveredInventory);expect(sim.state.players.p.cash).toBe(cash);
  expect(sim.state.ledger.filter(entry=>entry.actor==='p'&&entry.reason.startsWith('Restaurant delivery order:'))).toHaveLength(1);
  expect(sim.state.ledger.filter(entry=>entry.actor===rider.id&&entry.reason==='Restaurant delivery completed')).toHaveLength(1);
  return sim;
}

describe('restaurant riders bring their delivery scooter back',()=>{
  it('reboards the same scooter after an outdoor handoff near the Sarafa grass bench',()=>{
    const sim=delivery({x:72,y:53.4}),rider=sim.state.npcs.food_courier,customer=sim.state.players.p;
    const vehicle=assignedCompanyVehicle(sim.state,rider)!;
    expect(rider.zone).toBe('town');expect(rider.vehicle).toBeUndefined();
    expect(Math.hypot(rider.x-customer.x,rider.y-customer.y)).toBeLessThanOrEqual(3.5); // physical handoff radius
    expect(vehicle.driver).toBeUndefined();expect(vehicle.parking).toBeDefined();
    expect(isRoadPoint(vehicle)).toBe(false);
    expect(rider.deliveryReturn?.vehicleId).toBe(vehicle.id);
    returnToCafe(sim);
  });
  it('finishes the physical scooter return before an off-shift hunger or sleep routine can walk away',()=>{
    const sim=delivery(),rider=sim.state.npcs.food_courier,vehicle=assignedCompanyVehicle(sim.state,rider)!;
    expect(rider.deliveryTrip).toBeUndefined();expect(rider.deliveryReturn?.vehicleId).toBe(vehicle.id);
    expect(vehicle.parking?.buildingId).toBe('playerhome');expect(rider.zone).toBe('playerhome');
    // Shift and dinner changed while visiting the customer. The company scooter
    // still has to be collected and returned before ordinary home routines win.
    sim.state.minutes=1030;rider.needs.hunger=34;rider.needs.energy=40;
    expect(journeyVehicle(sim.state,rider,'Returning restaurant delivery scooter')?.id).toBe(vehicle.id);
    returnToCafe(sim);
  });
  it('pauses the return for unsafe hunger, keeps the intent, then recovers the same scooter',()=>{
    const sim=delivery(),rider=sim.state.npcs.food_courier;
    const vehicle=assignedCompanyVehicle(sim.state,rider)!,intent=structuredClone(rider.deliveryReturn);
    sim.state.minutes=1030;rider.needs.hunger=7;rider.inventory.groceries=1;
    sim.tick(.1);
    expect(rider.deliveryReturn).toEqual(intent);
    for(let i=0;i<1800&&rider.needs.hunger<8;i++)sim.tick(.1);
    expect(rider.needs.hunger).toBeGreaterThan(8);
    expect(rider.deliveryReturn?.vehicleId).toBe(vehicle.id);
    returnToCafe(sim);
  });
  it('keeps the scooter assigned during medical care and recovers it after discharge',()=>{
    const sim=delivery(),rider=sim.state.npcs.food_courier;
    const vehicle=assignedCompanyVehicle(sim.state,rider)!,intent=structuredClone(rider.deliveryReturn);
    rider.needs.health=18;
    for(let i=0;i<30;i++)sim.tick(.1);
    const injury=sim.state.incidents.find(incident=>incident.kind==='injury'&&incident.actorId===rider.id);
    expect(injury).toBeDefined();expect(rider.deliveryReturn).toEqual(intent);
    expect(rider.zone).toBe('playerhome');expect(rider.vehicle).toBeUndefined();
    expect(vehicle.parking?.buildingId).toBe('playerhome');
    // The ambulance has brought the rider to a short treatment stay. The
    // scooter stays at the customer's address until the recovered rider returns.
    injury!.status='treated';Object.assign(rider,{zone:'hospital',x:10,y:9,hospitalUntil:sim.state.minutes+3,activity:'Hospital recovery'});
    for(let i=0;i<31;i++)sim.tick(.1);
    expect(rider.hospitalUntil).toBe(0);expect(rider.needs.health).toBeGreaterThanOrEqual(75);
    expect(rider.deliveryReturn?.vehicleId).toBe(vehicle.id);
    returnToCafe(sim);
  });
  it('finishes a real rest before resuming the scooter return, including after reload',()=>{
    let sim=delivery();
    const riderId='food_courier',vehicleId=assignedCompanyVehicle(sim.state,sim.state.npcs[riderId])!.id;
    sim.state.npcs[riderId].needs.energy=4;
    for(let i=0;i<2400&&sim.state.npcs[riderId].activity!=='Sleeping';i++)sim.tick(.1);
    expect(sim.state.npcs[riderId].activity).toBe('Sleeping');
    for(let i=0;i<900&&sim.state.npcs[riderId].needs.energy<12;i++)sim.tick(.1);
    expect(sim.state.npcs[riderId].needs.energy).toBeGreaterThanOrEqual(12);
    expect(sim.state.npcs[riderId].activity).toBe('Sleeping');
    sim=new Simulation(JSON.parse(JSON.stringify(sim.state)));
    for(let i=0;i<1800&&sim.state.npcs[riderId].needs.energy<40;i++)sim.tick(.1);
    expect(sim.state.npcs[riderId].needs.energy).toBeGreaterThanOrEqual(40);
    expect(sim.state.npcs[riderId].activity).toBe('Sleeping');
    expect(sim.state.npcs[riderId].deliveryReturn?.vehicleId).toBe(vehicleId);
    returnToCafe(sim);
  },180000);
  it('pauses the dispatch fetch route when the rider becomes unfit to ride',()=>{
    let sim=delivery();
    Object.assign(sim.state.npcs.food_courier,{zone:'cafe',x:6,y:7.8,activity:'Standing'});
    sim=new Simulation(JSON.parse(JSON.stringify(sim.state)));
    sim.tick(.1);
    const rider=sim.state.npcs.food_courier;
    expect(rider.activity).toContain('Fetching restaurant delivery scooter for return');
    expect(rider.target).toBeDefined();
    rider.needs.energy=4;sim.tick(.1);
    expect(rider.target).toBeUndefined();expect(rider.targetZone).toBeUndefined();
    expect(rider.deliveryReturn).toBeDefined();
  });
  it.each(['walk','drive'] as const)('restores the same scooter return after a reload during %s',stage=>{
    const sim=delivery();returnToCafe(sim,stage);
  });
  it('recovers an older delivered save which already abandoned its assigned scooter at the customer',()=>{
    let sim=delivery();delete sim.state.npcs.food_courier.deliveryReturn;
    const original=assignedCompanyVehicle(sim.state,sim.state.npcs.food_courier)!;
    sim=new Simulation(JSON.parse(JSON.stringify(sim.state)));
    expect(sim.state.npcs.food_courier.deliveryReturn?.vehicleId).toBe(original.id);
    expect(sim.state.vehicles.filter(vehicle=>vehicle.id===original.id)).toHaveLength(1);
    returnToCafe(sim);
  });
  it('leaves dispatch to retrieve an orphaned scooter even when the old rider is already at the cafe pickup',()=>{
    let sim=delivery();
    const rider=sim.state.npcs.food_courier,original=assignedCompanyVehicle(sim.state,rider)!;
    Object.assign(rider,{zone:'cafe',x:6,y:7.8,activity:'Returning restaurant delivery scooter'});
    expect(original.parking?.buildingId).toBe('playerhome');
    sim=new Simulation(JSON.parse(JSON.stringify(sim.state)));
    returnToCafe(sim);
  });
});
