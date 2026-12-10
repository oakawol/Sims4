import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { recordPlayerBill } from '../shared/bills';
import { foodOrderLines, RestaurantService } from '../shared/restaurant';
import { isWorkstation, workstationApproach } from '../shared/workplace';
import { freshNeeds } from '../shared/world';
import { onShift } from '../shared/work';
import type { Actor, Role } from '../shared/types';

function town(at=800) {
  const sim=new Simulation();sim.addPlayer('regression','Regression resident','female');
  sim.state.minutes=at;sim.state.eventsEnabled=false;sim.state.speed=1;
  sim.state.gangs!.nextClashAt=1e9;
  sim.state.players.regression.rentDue=1e9;
  return sim;
}
function restore(sim:Simulation) { return new Simulation(JSON.parse(JSON.stringify(sim.state))); }
function work(sim:Simulation,role:Role) {
  const player=sim.state.players.regression;
  expect(sim.command(player.id,{type:'job',role})).toContain('Hired');
  const station=sim.state.furniture[player.workplace].find(prop=>isWorkstation(player,prop,player.workplace))!;
  Object.assign(player,{zone:player.workplace,...workstationApproach(sim.state,player,station,player.workplace),needs:freshNeeds()});
  return player;
}
function wages(sim:Simulation) { return sim.state.ledger.filter(entry=>entry.actor==='regression'&&entry.reason.startsWith('Completed ')); }

describe('gameplay audit regressions',()=>{
  it('charges a home purchase once across reload and refuses unpaid furniture actions',()=>{
    let sim=town(),player=sim.state.players.regression;player.bank=60000;player.cash=0;
    expect(sim.command(player.id,{type:'property',buildingId:'playerhome'})).toContain('own');
    expect(player.bank).toBe(35000);expect(player.rental).toBeUndefined();
    sim=restore(sim);player=sim.state.players.regression;
    sim.command(player.id,{type:'property',buildingId:'playerhome'});
    expect(player.bank).toBe(35000);expect(player.cash).toBe(0);
    // (1,5) is a clear spot inside the player's own Flat 101 (Aangan Rental
    // Apartments); furniture may not go in a neighbour's flat or corridor.
    const furniture=structuredClone(sim.state.furniture.playerhome);
    sim.command(player.id,{type:'furniture',action:'place',kind:'plant',x:1,y:5});
    expect(sim.state.furniture.playerhome).toEqual(furniture);expect(player.cash).toBe(0);
    sim.command(player.id,{type:'furniture',action:'buy',kind:'plant',x:1,y:5});
    expect(sim.state.furniture.playerhome).toEqual(furniture);
    player.cash=100;
    expect(sim.command(player.id,{type:'furniture',action:'buy',kind:'plant',x:1,y:5})).toContain('purchased');
    expect(player.cash).toBe(20);expect(sim.state.furniture.playerhome).toHaveLength(furniture.length+1);
  });

  it('settles fractional outstanding fines and debt exactly once after reload',()=>{
    let sim=town(),player=sim.state.players.regression;
    player.bank=2000;player.cash=0;player.debt=999.5;
    recordPlayerBill(player,{id:'fractional-traffic',category:'traffic_fine',title:'Drink-driving fine',amount:1000,paidAmount:.5,outstanding:999.5,createdAt:sim.state.minutes,status:'unpaid',debtBacked:true});
    sim=restore(sim);player=sim.state.players.regression;
    expect(sim.command(player.id,{type:'payBill',billId:'fractional-traffic',source:'bank'})).toContain('Paid');
    expect(player.bank).toBe(1000.5);expect(player.debt).toBe(0);
    expect(player.bills!.find(bill=>bill.id==='fractional-traffic')).toMatchObject({status:'paid',paidAmount:1000,outstanding:0});
    sim=restore(sim);player=sim.state.players.regression;
    sim.command(player.id,{type:'payBill',billId:'fractional-traffic',source:'bank'});
    expect(player.bank).toBe(1000.5);expect(player.debt).toBe(0);
    player.debt=12.35;
    expect(sim.command(player.id,{type:'payBill',billId:`general-debt-${player.id}`,source:'bank'})).toContain('Repaid');
    expect(player.bank).toBe(988.15);expect(player.debt).toBe(0);
  });

  it('releases an incapacitated emergency responder and never advances their extinguishing work',()=>{
    for(const status of ['responding','extinguishing']) {
      let sim=town(),bad=sim.state.npcs.suresh,relief=sim.state.npcs.fire_relief;
      sim.state.npcs={suresh:bad,fire_relief:relief};
      Object.assign(bad,{zone:status==='extinguishing'?'garage':'town',x:status==='extinguishing'?12:35,y:status==='extinguishing'?9:58,needs:{...freshNeeds(),health:5},vehicle:'fireengine'});
      Object.assign(relief,{zone:'town',x:100,y:58,needs:freshNeeds(),npcRoster:Array.from({length:7},()=>[0,1440])});
      const engine=sim.state.vehicles.find(vehicle=>vehicle.id==='fireengine')!;
      Object.assign(engine,{zone:'town',x:35,y:58,driver:bad.id});
      sim.state.incidents=[{id:'injured-fire-crew',kind:'fire',zone:'garage',x:12,y:9,status,identified:false,progress:status==='extinguishing'?34.9:0,at:sim.state.minutes,responderId:bad.id,vehicleId:engine.id}];
      sim=restore(sim);bad=sim.state.npcs.suresh;relief=sim.state.npcs.fire_relief;sim.state.npcs={suresh:bad,fire_relief:relief};
      sim.tick(.25);
      const fire=sim.state.incidents.find(incident=>incident.id==='injured-fire-crew')!;
      expect(fire.status,status).not.toBe('extinguished');expect(fire.responderId,status).not.toBe(bad.id);
      expect(bad.vehicle,status).toBeUndefined();expect(sim.state.vehicles.find(vehicle=>vehicle.id==='fireengine')!.driver,status).not.toBe(bad.id);
      expect(fire.progress,status).toBeLessThan(35);
      const replacement=fire.responderId;
      sim=restore(sim);sim.tick(.25);
      expect(sim.state.incidents.find(incident=>incident.id==='injured-fire-crew')!.responderId).not.toBe(bad.id);
      if(replacement)expect(sim.state.npcs[replacement].needs.health).toBeGreaterThan(30);
    }

    let sim=town(),patient=sim.state.players.regression,bad=sim.state.npcs.imran,relief=sim.state.npcs.pooja;
    Object.assign(patient,{zone:'town',x:75,y:58,needs:{...freshNeeds(),health:5}});
    Object.assign(bad,{zone:'town',x:75,y:58,needs:{...freshNeeds(),health:5},vehicle:'ambulance'});
    Object.assign(relief,{zone:'town',x:100,y:58,needs:freshNeeds(),npcRoster:Array.from({length:7},()=>[0,1440])});
    const ambulance=sim.state.vehicles.find(vehicle=>vehicle.id==='ambulance')!;
    Object.assign(ambulance,{zone:'town',x:75,y:58,driver:bad.id});
    sim.state.incidents=[{id:'moved-patient',kind:'injury',zone:'cafe',x:10,y:9,status:'transporting',identified:false,progress:0,at:sim.state.minutes,actorId:patient.id,responderId:bad.id,vehicleId:ambulance.id}];
    sim=restore(sim);patient=sim.state.players.regression;bad=sim.state.npcs.imran;relief=sim.state.npcs.pooja;sim.state.npcs={imran:bad,pooja:relief};
    const pickup={zone:patient.zone,x:patient.x,y:patient.y};
    sim.tick(.25);
    const medical=sim.state.incidents.find(incident=>incident.id==='moved-patient')!;
    expect(medical).toMatchObject({...pickup,responderId:relief.id,status:'dispatching'});
    expect(patient).toMatchObject(pickup);expect(bad.vehicle).toBeUndefined();
    Object.assign(relief,{zone:'town',x:75,y:58});sim.tick(.25);
    expect(medical.status).toBe('responding');expect(relief.targetZone).toBe(pickup.zone);
    expect(relief.target).toMatchObject({x:pickup.x,y:pickup.y});expect(patient).toMatchObject(pickup);
  });

  it('cancels work on incapacity or shift overrun while paying a valid completed task once',()=>{
    let sim=town(),player=work(sim,'shop');const cash=player.cash;
    expect(sim.command(player.id,{type:'work'})).toContain('Task started');player.needs.health=5;
    sim=restore(sim);player=sim.state.players.regression;sim.state.npcs={};sim.tick(13);
    expect(player.cash).toBe(cash);expect(player.taskUntil).toBeUndefined();expect(wages(sim)).toHaveLength(0);expect(player.employment!.tasks).toBe(0);

    sim=town(1439);player=work(sim,'bartender');const lateCash=player.cash;
    expect(sim.command(player.id,{type:'work'})).toContain('Task started');
    sim=restore(sim);player=sim.state.players.regression;sim.state.npcs={};sim.tick(13);
    expect(player.cash).toBe(lateCash);expect(wages(sim)).toHaveLength(0);expect(player.employment!.tasks).toBe(0);expect(player.taskUntil).toBeUndefined();

    sim=town();player=work(sim,'shop');const normalCash=player.cash;
    expect(sim.command(player.id,{type:'work'})).toContain('Task started');sim.state.npcs={};sim.tick(12);
    expect(wages(sim)).toHaveLength(1);expect(player.cash).toBeGreaterThan(normalCash);expect(player.workCount).toBe(1);expect(player.employment!.tasks).toBe(1);
    const paid=player.cash;sim=restore(sim);sim.state.npcs={};sim.tick(1);
    expect(sim.state.players.regression.cash).toBe(paid);expect(wages(sim)).toHaveLength(1);

    sim=town(1428);player=work(sim,'bartender');const midnightCash=player.cash;
    expect(sim.command(player.id,{type:'work'})).toContain('Task started');
    sim=restore(sim);player=sim.state.players.regression;sim.state.npcs={};sim.tick(12);
    expect(sim.state.minutes).toBe(1440);expect(player.cash).toBe(midnightCash+70);
    expect(wages(sim)).toHaveLength(1);expect(player.workDay).toBe(0);expect(player.workCount).toBe(1);
    expect(player.employment).toMatchObject({day:1,tasks:0,rewards:{lastReview:{day:0,tasks:1}}});expect(player.taskUntil).toBeUndefined();
    sim=restore(sim);sim.state.npcs={};sim.tick(.25);
    expect(sim.state.players.regression.cash).toBe(midnightCash+70);expect(wages(sim)).toHaveLength(1);
  });

  it('returns bundled food and water stock exactly once when an NPC delivery expires after reload',()=>{
    let sim=town(720);const customer=sim.state.npcs.rahul;
    Object.assign(customer,{zone:customer.home,cash:1000,needs:freshNeeds()});
    const stocks=structuredClone(sim.state.stock.cafe),cash=customer.cash;
    const transaction=(actor:Actor,amount:number)=>{actor.cash+=amount;};
    const restaurant=new RestaurantService(sim.state,{transaction,say:()=>{},stop:()=>{},goal:()=>{},eat:()=>'',activeShift:actor=>onShift(actor,sim.state.minutes),props:zone=>sim.state.furniture[zone]||[]});
    expect(restaurant.order(customer,'poha',1)).toContain('Order placed');
    const order=sim.state.foodOrders!.find(entry=>entry.customerId===customer.id)!;
    expect(foodOrderLines(order)).toContainEqual({item:'water',quantity:1});
    expect(sim.state.stock.cafe.water).toBe(stocks.water-1);
    sim=restore(sim);sim.state.minutes=order.expiresAt+1;sim.tick(.25);
    expect(sim.state.foodOrders!.find(entry=>entry.id===order.id)!.status).toBe('cancelled');
    expect(sim.state.npcs[customer.id].cash).toBe(cash);expect(sim.state.stock.cafe.water).toBe(stocks.water);expect(sim.state.stock.cafe.poha).toBe(stocks.poha);
    sim=restore(sim);sim.tick(.25);
    expect(sim.state.stock.cafe.water).toBe(stocks.water);expect(sim.state.npcs[customer.id].cash).toBe(cash);
  });
});
