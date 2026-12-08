import { expect, it } from 'vitest';
import { createState } from '../shared/world';
import { alcoholLevel, DRINKS, drinkInventoryKey, NightlifeService, venueOpen, type NightlifeHooks } from '../shared/nightlife';
import { Simulation } from '../shared/sim';
import type { Actor, WorldState } from '../shared/types';

it('keeps staffed bar purchases, alcohol decay, blackout and saved outings authoritative', () => {
  let state = createState(); state.minutes = 1100;
  const buyer = structuredClone(state.npcs.rahul);
  Object.assign(buyer, {id:'nightlife-player',online:true,job:'Unemployed',workplace:'',zone:'bar',x:5,y:6,cash:2500,inventory:{}});
  state.players[buyer.id] = buyer;
  const bartender = state.npcs.ajay;
  Object.assign(bartender,{job:'Bartender',workplace:'bar',zone:'bar',jailUntil:0,hospitalUntil:0});
  let blackouts = 0;
  const makeService = (): NightlifeService => {
    const hooks: NightlifeHooks = {
      goal(actor,zone,point,activity){Object.assign(actor,{zone,...point,activity});},stop(){},say(){},
      transaction(actor,amount,reason){actor.cash += amount;state.ledger.push({actor:actor.id,amount,reason,at:state.minutes});},
      props:zone => state.furniture[zone] || [],activeShift:actor => actor.job === 'Bartender',restWindow:()=>false,
      blackout(actor){blackouts++;actor.hospitalUntil=state.minutes+120;},
    };
    return new NightlifeService(state,hooks);
  };
  let service = makeService();
  expect(venueOpen('pub',1500)).toBe(true); expect(venueOpen('nightclub',1650)).toBe(true); expect(venueOpen('bar',1450)).toBe(false);
  expect(service.command(buyer,{type:'buyDrink',item:'beer',quantity:1})).toContain('Bought');
  expect(buyer.cash).toBe(2500-DRINKS.beer.price); expect(buyer.inventory[drinkInventoryKey('beer')]).toBe(1);
  expect(service.command(buyer,{type:'buyDrink',item:'wine',quantity:1.5})).toContain('one and five');
  bartender.zone = bartender.home;
  expect(service.command(buyer,{type:'buyDrink',item:'wine'})).toContain('bartender');
  bartender.zone='bar';
  expect(service.command(buyer,{type:'drink',item:'beer'})).toContain('finished'); expect(alcoholLevel(buyer,state.minutes)).toBe(18);
  buyer.inventory[drinkInventoryKey('water')]=1;
  service.command(buyer,{type:'drink',item:'water'}); expect(alcoholLevel(buyer,state.minutes)).toBe(18);
  buyer.inventory[drinkInventoryKey('spirits')]=3;
  service.command(buyer,{type:'drink',item:'spirits'});service.command(buyer,{type:'drink',item:'spirits'});
  expect(alcoholLevel(buyer,state.minutes)).toBe(82);
  expect(service.command(buyer,{type:'buyDrink',item:'beer'})).toContain('refuses');
  service.command(buyer,{type:'drink',item:'spirits'}); expect(blackouts).toBe(1);
  const cash = buyer.cash, stock = state.stock.bar[drinkInventoryKey('beer')];
  buyer.leisure={venueId:'bar',night:0,startedAt:1090,leaveAt:1190,nextDrinkAt:1150,drinks:1};
  state=JSON.parse(JSON.stringify(state)) as WorldState; service=makeService();
  const restored=state.players[buyer.id];
  expect(restored.leisure?.drinks).toBe(1);expect(restored.intoxication?.level).toBe(100);
  expect(restored.cash).toBe(cash);expect(state.stock.bar[drinkInventoryKey('beer')]).toBe(stock);
  state.minutes+=60;service.tick(60);expect(alcoholLevel(restored,state.minutes)).toBe(88);expect(blackouts).toBe(1);
  restored.online=false;state.minutes+=60;service.tick(60);expect(alcoholLevel(restored,state.minutes)).toBe(88);
  restored.online=true;state.minutes+=440;service.tick(440);expect(alcoholLevel(restored,state.minutes)).toBe(0);
  expect(restored.intoxication?.hangoverUntil).toBeGreaterThan(state.minutes);

  // The actual ambulance must honour the blackout fee already paid before a reload.
  const emergency=new Simulation();let patient=emergency.addPlayer('blackout-patient','Patient','female');
  emergency.state.eventsEnabled=false;emergency.state.minutes=1100;emergency.state.speed=20;
  patient.cash=100;patient.debt=0;patient.inventory[drinkInventoryKey('spirits')]=4;
  for(let drink=0;drink<4;drink++)expect(emergency.command(patient.id,{type:'drink',item:'spirits'})).toContain('finished');
  const call=emergency.state.incidents.find(incident=>incident.kind==='injury'&&incident.actorId===patient.id)!;
  expect(call).toMatchObject({treatmentPrepaid:true,status:'reported'});
  expect(patient.cash).toBe(0);expect(patient.debt).toBe(150);
  for(const legacyPayment of [false,true]){
    const saved=JSON.parse(JSON.stringify(emergency.state)) as WorldState;
    if(legacyPayment)delete saved.incidents.find(incident=>incident.id===call.id)!.treatmentPrepaid;
    const resumed=new Simulation(saved);patient=resumed.state.players[patient.id];
    const resumedCall=resumed.state.incidents.find(incident=>incident.id===call.id)!;
    expect(resumedCall.treatmentPrepaid).toBe(true);
    const medic=Object.values(resumed.state.npcs).find(actor=>actor.job==='Paramedic')!;
    const ambulance=resumed.state.vehicles.find(vehicle=>vehicle.id==='ambulance')!;
    // Resume at the physical hospital handoff so this isolates fee settlement from routing.
    Object.assign(resumedCall,{status:'escorting',responderId:medic.id,vehicleId:ambulance.id});
    Object.assign(medic,{zone:'hospital',x:10,y:9});
    delete medic.vehicle;
    resumed.tick(.25);
    expect(resumedCall.status,legacyPayment?'legacy prepaid call':'saved prepaid call').toBe('treated');
    expect(patient.zone).toBe('hospital');expect(patient.hospitalUntil).toBeGreaterThan(resumed.state.minutes);
    expect(patient.cash).toBe(0);expect(patient.debt).toBe(150);
    const fees=resumed.state.ledger.filter(entry=>entry.actor===patient.id&&/medical treatment|ambulance and treatment/.test(entry.reason));
    expect(fees).toHaveLength(1);expect(fees[0].amount).toBe(-100);
    const recovered=new Simulation(JSON.parse(JSON.stringify(resumed.state))).state.players[patient.id];
    expect(recovered.cash).toBe(0);expect(recovered.debt).toBe(150);
  }
});
