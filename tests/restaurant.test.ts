import { describe, expect, it } from 'vitest';
import { pinWorkplaceOnDuty } from './helpers/roster';
import { Simulation } from '../shared/sim';
import { createState, building } from '../shared/world';
import { breakfastDeliveryResidents, foodDeliveryQuote, FOOD_MENU, FOOD_STAFF, RestaurantService, restaurantSeatPoint, SHOP_LOCATIONS } from '../shared/restaurant';
import type { Actor, Point, WorldState } from '../shared/types';
import { assignedCompanyVehicle } from '../shared/vehicle-economy';
import { isRoadPoint } from '../shared/pathfinding';

function advance(s: Simulation, minutes: number) {
  while (minutes > 0) { const step = Math.min(30, minutes); s.tick(step); minutes -= step; }
}
function deliveryTown() {
  const state = createState();
  if (!state.npcs.food_courier) state.npcs.food_courier = { ...structuredClone(state.npcs.deepak), id: 'food_courier', name: 'Food rider', workplace: 'cafe', shift: [360, 960], workdays: 7 };
  const s = new Simulation(state); s.addPlayer('p', 'Hungry player', 'female'); s.state.eventsEnabled = false;
  for (const n of Object.values(s.state.npcs)) n.lastMeal = 999;
  Object.assign(s.state.npcs.sunita, { zone: 'cafe', x: 5, y: 5 });
  Object.assign(s.state.npcs.food_courier, { zone: 'cafe', x: 6, y: 8 });
  return s;
}

describe('communal restaurant and physical food delivery', () => {
  it('sells every menu category at the one restaurant and nowhere else',{timeout:60000},() => {
    expect(new Set(FOOD_MENU.map(item => item.category)).size).toBe(5);
    for (const item of FOOD_MENU) expect(SHOP_LOCATIONS[item.id]).toEqual(['cafe']);
    const s = deliveryTown(), p = s.state.players.p;
    p.zone = 'poha'; p.x = 6; p.y = 8;
    expect(s.command(p.id, { type: 'buy', item: 'poha', quantity: 1 })).toContain(building('cafe')!.name);
  });

  it('takes payment and reserves stock, then delivers only after a rider physically reaches the player',{timeout:60000},() => {
    const s = deliveryTown(), p = s.state.players.p, cash = p.cash, inventory = p.inventory.pizza || 0, stock = s.state.stock.cafe.pizza;
    const quote=foodDeliveryQuote(p);
    expect(s.command(p.id, { type: 'foodOrder', item: 'pizza', quantity: 2 })).toContain('Order placed');
    expect(p.cash).toBe(cash - 280 - quote.fee); expect(s.state.stock.cafe.pizza).toBe(stock - 2);
    expect(p.inventory.pizza || 0).toBe(inventory);
    advance(s, 5);
    expect(p.inventory.pizza || 0).toBe(inventory);
    expect(s.state.foodOrders![0].courierId).toBeTruthy();
    expect(['preparing', 'delivering']).toContain(s.state.foodOrders![0].status);
    let outside = false, droveCompanyRide = false, droveOnRoad = false;
    for (let i = 0; i < 720 && s.state.foodOrders![0].status !== 'delivered'; i++) {
      advance(s, .25);
      const rider=s.state.npcs[s.state.foodOrders![0].courierId!],ride=assignedCompanyVehicle(s.state,rider);
      outside ||= rider.zone === 'town';
      if(rider.vehicle){expect(rider.vehicle).toBe(ride?.id);expect(ride?.companyId).toBe('cafe');droveCompanyRide=true;droveOnRoad ||= isRoadPoint(rider);}
    }
    expect(outside).toBe(true); expect(droveCompanyRide).toBe(true); expect(droveOnRoad).toBe(true); expect(s.state.foodOrders![0].status).toBe('delivered');
    expect(p.inventory.pizza).toBe(inventory + 2);
    const rider = s.state.npcs[s.state.foodOrders![0].courierId!];
    expect(rider.zone).toBe(p.zone); expect(Math.hypot(rider.x - p.x, rider.y - p.y)).toBeLessThan(2.5);
    const parked=assignedCompanyVehicle(s.state,rider)!;expect(parked.driver).toBeUndefined();expect(parked.parking?.buildingId).toBe(p.zone);
    expect(rider.deliveryTrip).toBeUndefined();
  });

  it('restores an order in transit without charging again or duplicating its food',{timeout:60000},() => {
    let s = deliveryTown(), p = s.state.players.p;
    s.command(p.id, { type: 'foodOrder', item: 'dosa', quantity: 1 }); advance(s, 8);
    const cash = p.cash, id = s.state.foodOrders![0].id;
    s = new Simulation(JSON.parse(JSON.stringify(s.state))); p = s.state.players.p;
    for (let i = 0; i < 65 && s.state.foodOrders![0].status !== 'delivered'; i++) advance(s, 3);
    expect(s.state.foodOrders![0].id).toBe(id); expect(s.state.foodOrders![0].status).toBe('delivered');
    expect(p.cash).toBe(cash); expect(p.inventory.dosa).toBe(1);
    advance(s, 30); expect(p.inventory.dosa).toBe(1);
  });

  it('rejects duplicate and invalid orders and refunds an unreachable order exactly once',{timeout:60000},() => {
    const s = deliveryTown(), p = s.state.players.p, cash = p.cash, stock = s.state.stock.cafe.noodles;
    expect(s.command(p.id, { type: 'foodOrder', item: 'noodles', quantity: 6 })).toContain('one and five');
    expect(p.cash).toBe(cash);
    s.command(p.id, { type: 'foodOrder', item: 'noodles', quantity: 1 });
    expect(s.command(p.id, { type: 'foodOrder', item: 'pizza' })).toContain('already');
    expect(s.state.foodOrders).toHaveLength(1);
    s.state.minutes += 361; advance(s, 1);
    expect(s.state.foodOrders![0].status).toBe('cancelled');
    expect(p.cash).toBe(cash); expect(s.state.stock.cafe.noodles).toBe(stock);
    advance(s, 15); expect(p.cash).toBe(cash);
  });

  it('brings residents with groceries to scheduled breakfast, with visible travel and shared tables',{timeout:60000},() => {
    const s = new Simulation(); s.addPlayer('p', 'Observer', 'male'); s.state.eventsEnabled = false;
    let crowd = 0, travelled = false, ran = false;
    for (let i = 0; i < 75; i++) {
      advance(s, 2);
      crowd = Math.max(crowd, Object.values(s.state.npcs).filter(a => a.zone === 'cafe').length);
      travelled ||= Object.values(s.state.npcs).some(a => a.zone === 'town' && /food|meal/.test(a.activity));
      ran ||= Object.values(s.state.npcs).some(a => /Running/.test(a.activity) && /food|meal/.test(a.activity));
    }
    expect(crowd).toBeGreaterThanOrEqual(8); expect(travelled).toBe(true); expect(ran).toBe(true);
    const diners = Object.values(s.state.npcs).filter(a => a.lastMeal === 0 && a.inventory.groceries > 0);
    expect(diners.length).toBeGreaterThan(5);
    expect(s.state.ledger.some(l => l.reason.startsWith('Meal at '))).toBe(true);
    const diner = diners[0], count = s.state.ledger.filter(l => l.actor === diner.id && l.reason.startsWith('Meal at ')).length;
    const restored = new Simulation(JSON.parse(JSON.stringify(s.state))); advance(restored, 20);
    expect(restored.state.ledger.filter(l => l.actor === diner.id && l.reason.startsWith('Meal at '))).toHaveLength(count);
  });

  it('runs breakfast, lunch and dinner breaks and returns an office worker to work between meals',() => {
    const s = new Simulation(); s.addPlayer('p', 'Observer', 'male'); s.state.eventsEnabled = false;
    // Follow the physical handoff instead of sampling at a fixed minute while
    // the breakfast rider can still be travelling through its last stops.
    while(s.state.minutes<780&&(s.state.npcs.ananya.lastMeal!==0||s.state.npcs.ananya.zone!=='office'))advance(s,1);
    expect(s.state.npcs.ananya.zone).toBe('office');
    expect(s.state.npcs.ananya.lastMeal).toBe(0);
    while(s.state.minutes<1020&&(s.state.npcs.ananya.lastMeal!==1||s.state.npcs.ananya.zone!=='office'))advance(s,1);
    expect(s.state.npcs.ananya.lastMeal).toBe(1);
    expect(s.state.npcs.ananya.zone).toBe('office');
    while(s.state.minutes<1380&&s.state.npcs.ananya.lastMeal!==2)advance(s,1);
    expect(s.state.npcs.ananya.lastMeal).toBe(2);
    const meals = s.state.ledger.filter(l => l.actor === 'ananya' && (l.reason.startsWith('Meal at ') || l.reason.startsWith('Restaurant delivery order:')));
    expect(meals).toHaveLength(3);
    expect(meals[0].at % 1440).toBeLessThan(780); // morning window 9-1
    expect(meals[1].at % 1440).toBeGreaterThanOrEqual(720);
    const lunch=s.state.dineInOrders!.find(order=>order.customerId==='ananya'&&order.mealSlot===1)!;
    expect(lunch.createdAt % 1440).toBeLessThan(900);
    expect(meals[1].at % 1440).toBeLessThan(1020); // Pay on service, after the kitchen queue.
    expect(meals[2].at % 1440).toBeGreaterThanOrEqual(1020);
  },180000);

  it('keeps delivery progress and payment while its recipient is disconnected',{timeout:60000},() => {
    const s = deliveryTown(), p = s.state.players.p;
    s.addPlayer('observer', 'Online observer', 'male');
    s.command(p.id, { type: 'foodOrder', item: 'idli', quantity: 1 });
    const cash = p.cash;
    s.setOnline(p.id, false); advance(s, 390);
    expect(s.state.foodOrders![0].status).not.toBe('cancelled');
    expect(p.inventory.idli || 0).toBe(0);
    s.setOnline(p.id, true);
    for (let i = 0; i < 70 && s.state.foodOrders![0].status !== 'delivered'; i++) advance(s, 3);
    expect(s.state.foodOrders![0].status).toBe('delivered');
    expect(p.inventory.idli).toBe(1); expect(s.state.ledger.filter(l=>l.actor===p.id&&l.reason.startsWith('Restaurant delivery order:'))).toHaveLength(1); // rent/bills may settle while offline, order is charged once
  });

});

function tableService(saved?: WorldState) {
  const state = saved || createState();
  if (!saved) {
    const {rahul,sunita,priya} = state.npcs;
    state.npcs = {rahul,sunita,priya}; state.minutes = 500;
    for (const actor of Object.values(state.npcs)) Object.assign(actor,{zone:'cafe',x:23,y:8,lastMeal:-1,cash:1000,inventory:{},needs:{...actor.needs,hunger:actor.id==='rahul'?25:90,health:100,water:100,toilet:100,hygiene:100,energy:100,sleep:0}});
    state.ledger = [];
  }
  const goals = new Map<string,{zone:string;point:Point;activity:string}>(), notices:string[] = [];
  const service = new RestaurantService(state,{
    goal:(a,zone,point,activity)=>{goals.set(a.id,{zone,point,activity});a.activity=activity;return true;},
    stop:id=>{goals.delete(id);},activeShift:a=>a.workplace==='cafe',
    transaction:(a,amount,reason)=>{a.cash+=amount;state.ledger.push({at:state.minutes,actor:a.id,amount,reason});},
    eat:(a,item)=>{if((a.inventory[item]||0)>0){const menu=FOOD_MENU.find(m=>m.id===item)!;a.inventory[item]--;a.needs.hunger=Math.min(100,a.needs.hunger+menu.hunger);a.needs.water=Math.min(100,a.needs.water+(menu.water||0));}return 'Meal eaten';},
    say:(_id,text)=>{notices.push(text);},props:zone=>state.furniture[zone],
  });
  const tick=(minutes=1)=>{state.minutes+=minutes;service.tick(minutes);};
  const arrive=(actor:Actor)=>{const goal=goals.get(actor.id)!;expect(goal,actor.id+' has a physical route').toBeTruthy();Object.assign(actor,{zone:goal.zone,...goal.point});tick();};
  return {state,service,goals,notices,tick,arrive,diner:state.npcs.rahul,waiter:state.npcs.sunita,chef:state.npcs.priya};
}

describe('persisted physical table service',()=>{
  it('serves a paid food-and-water meal from real stock and consumes both exactly once across reloads',{timeout:60000},()=> {
    let h=tableService();h.diner.needs.hunger=25;Object.assign(h.diner.needs,{health:100,water:100,toilet:100,hygiene:100,energy:100,sleep:0});h.diner.cash=10000;h.diner.needs.water=30;
    const cash=h.diner.cash,waterStock=h.state.stock.cafe.water;
    h.service.serve(h.diner);const order=h.state.dineInOrders![0],dish=FOOD_MENU.find(item=>item.id===order.item)!,foodStock=h.state.stock.cafe[order.item];
    expect(order.waterQuantity).toBe(1);expect(order.price).toBe(dish.price+12);
    expect(h.state.stock.cafe.water).toBe(waterStock);expect(h.diner.cash).toBe(cash);
    h.arrive(h.diner);h.arrive(h.waiter);
    expect(h.state.stock.cafe.water).toBe(waterStock-1);expect(h.state.stock.cafe[order.item]).toBe(foodStock-1);
    h.arrive(h.chef);h.tick(4);h.arrive(h.waiter);h.arrive(h.waiter);
    expect(h.diner.inventory).toMatchObject({[order.item]:1,water:1});
    expect(h.diner.cash).toBe(cash-dish.price-12);expect(h.diner.needs.hunger).toBe(25);expect(h.diner.needs.water).toBe(30);
    const served=JSON.parse(JSON.stringify(h.state));h=tableService(served);h.tick(24);
    expect(h.diner.inventory).toMatchObject({[order.item]:0,water:0});
    expect(h.diner.needs.hunger).toBe(25+dish.hunger);expect(h.diner.needs.water).toBe(85);
    expect(h.state.ledger.filter(row=>row.actor===h.diner.id&&row.reason.startsWith('Meal at '))).toHaveLength(1);
    const needs={...h.diner.needs};h=tableService(JSON.parse(JSON.stringify(h.state)));h.tick(30);
    expect(h.diner.needs).toEqual(needs);expect(h.diner.inventory.water).toBe(0);
    expect(h.state.stock.cafe.water).toBe(waterStock-1);expect(h.diner.cash).toBe(cash-order.price);
    expect(h.state.ledger.filter(row=>row.actor===h.diner.id&&row.reason.startsWith('Meal at '))).toHaveLength(1);
  });
  it('reserves distinct chairs before travel and never buys or eats at the entrance',{timeout:60000},()=> {
    const h=tableService(), other={...structuredClone(h.diner),id:'second',name:'Second diner'};
    h.state.npcs.second=other;
    const cash=h.diner.cash,hunger=h.diner.needs.hunger;
    h.service.serve(h.diner);h.service.serve(other);h.service.serve(h.diner);h.tick();
    expect(h.state.dineInOrders).toHaveLength(2);
    expect(new Set(h.state.dineInOrders!.map(o=>o.seatId)).size).toBe(2);
    expect(h.state.dineInOrders!.every(o=>o.status==='walking')).toBe(true);
    expect(h.diner.cash).toBe(cash);expect(h.diner.needs.hunger).toBe(hunger);expect(h.state.ledger).toHaveLength(0);
    const seat=h.state.furniture.cafe.find(p=>p.id===h.state.dineInOrders![0].seatId)!;
    expect(h.goals.get(h.diner.id)!.point).toEqual(restaurantSeatPoint(seat));
  });
  it('requires a waiter at the chair, a chef at the stove, then a plate carried back before charging and timed eating',{timeout:60000},()=> {
    const h=tableService(),cash=h.diner.cash,hunger=h.diner.needs.hunger;
    h.service.serve(h.diner);const order=h.state.dineInOrders![0],stock=h.state.stock.cafe[order.item];
    h.arrive(h.diner);expect(order.status).toBe('seated');expect(h.diner.cash).toBe(cash);
    h.tick(5);expect(order.orderedAt).toBeUndefined();expect(h.state.stock.cafe[order.item]).toBe(stock);
    h.arrive(h.waiter);expect(order.takenBy).toBe(h.waiter.id);expect(order.status).toBe('preparing');expect(h.state.stock.cafe[order.item]).toBe(stock-1);
    h.tick(5);expect(order.prepareUntil).toBeUndefined();expect(order.paidAt).toBeUndefined();
    h.arrive(h.chef);expect(order.prepareUntil).toBeGreaterThan(h.state.minutes);h.tick(4);
    expect(order.status).toBe('ready');expect(order.servedAt).toBeUndefined();
    h.arrive(h.waiter);expect(order.status).toBe('serving');expect(h.diner.cash).toBe(cash);expect(h.diner.inventory[order.item]||0).toBe(0);
    h.arrive(h.waiter);expect(order.status).toBe('eating');expect(order.paidAt).toBe(h.state.minutes);
    expect(h.diner.cash).toBe(cash-order.price);expect(h.diner.needs.hunger).toBe(hunger);expect(h.diner.inventory[order.item]).toBe(1);
    expect(h.state.ledger.filter(l=>l.actor===h.diner.id)).toHaveLength(1);
    h.tick(23);expect(order.status).toBe('eating');h.tick();
    expect(order.status).toBe('leaving');expect(order.eatenAt).toBeDefined();expect(h.diner.needs.hunger).toBeGreaterThan(hunger);expect(h.diner.inventory[order.item]).toBe(0);
    h.arrive(h.diner);expect(order.status).toBe('completed');expect(h.service.manages(h.diner.id)).toBe(false);
  });
  it('restores an already served meal without charging, reserving stock, or giving food twice',{timeout:60000},()=> {
    let h=tableService();h.service.serve(h.diner);h.arrive(h.diner);h.arrive(h.waiter);h.arrive(h.chef);h.tick(4);h.arrive(h.waiter);h.arrive(h.waiter);
    const order=h.state.dineInOrders![0],cash=h.diner.cash,stock=h.state.stock.cafe[order.item],hunger=h.diner.needs.hunger;
    h=tableService(JSON.parse(JSON.stringify(h.state)));h.tick(25);
    expect(h.diner.cash).toBe(cash);expect(h.state.stock.cafe[order.item]).toBe(stock);expect(h.diner.inventory[order.item]).toBe(0);expect(h.diner.needs.hunger).toBeGreaterThan(hunger);
    expect(h.state.ledger.filter(l=>l.actor===h.diner.id)).toHaveLength(1);
    h.tick(30);expect(h.diner.inventory[order.item]).toBe(0);expect(h.state.ledger.filter(l=>l.actor===h.diner.id)).toHaveLength(1);
  });
  it('resumes the physical departure after reloading a finished meal without charging again',{timeout:60000},()=> {
    const h=tableService();h.service.serve(h.diner);h.arrive(h.diner);h.arrive(h.waiter);h.arrive(h.chef);h.tick(4);h.arrive(h.waiter);h.arrive(h.waiter);h.tick(24);
    const order=h.state.dineInOrders![0],cash=h.diner.cash,stock=h.state.stock.cafe[order.item];
    expect(order.status).toBe('leaving');expect(order.eatenAt).toBeDefined();
    const restored=new Simulation(JSON.parse(JSON.stringify(h.state)));restored.addPlayer('observer','Observer','male');restored.state.eventsEnabled=false;
    for(const resident of Object.values(restored.state.npcs))if(resident.id!==h.diner.id){resident.lastMeal=999;resident.following='departure-test';}
    const diner=restored.state.npcs[h.diner.id],origin={x:diner.x,y:diner.y};
    advance(restored,1);
    expect(Math.hypot(diner.x-origin.x,diner.y-origin.y)).toBeGreaterThan(0);
    const midWalk=new Simulation(JSON.parse(JSON.stringify(restored.state)));
    advance(midWalk,12);
    const departed=midWalk.state.npcs[diner.id];
    expect(departed.zone).not.toBe('cafe');
    expect(midWalk.state.dineInOrders!.find(o=>o.id===order.id)!.status).toBe('completed');
    expect(departed.cash).toBe(cash);expect(departed.inventory[order.item]||0).toBe(0);
    expect(midWalk.state.stock.cafe[order.item]).toBe(stock);
    expect(midWalk.state.ledger.filter(l=>l.actor===diner.id&&l.reason.startsWith('Meal at '))).toHaveLength(1);
  });
  it('keeps a broke resident out of paid table service without inventing money, credit or food',{timeout:60000},()=> {
    const h=tableService();h.diner.cash=0;const bank=h.diner.bank,debt=h.diner.debt,stock={...h.state.stock.cafe};
    h.service.serve(h.diner);h.service.serve(h.diner);
    expect(h.service.schedule(h.diner,false)).toBe(false);
    expect(h.state.dineInOrders).toHaveLength(0);expect(h.goals.has(h.diner.id)).toBe(false);expect(h.notices).toHaveLength(0);
    expect(h.diner.cash).toBe(0);expect(h.diner.bank).toBe(bank);expect(h.diner.debt).toBe(debt);
    expect(h.diner.inventory).toEqual({});expect(h.state.stock.cafe).toEqual(stock);expect(h.state.ledger).toHaveLength(0);
  });
  it('returns a kitchen reservation once if a seat is removed on reload',{timeout:60000},()=> {
    let h=tableService();h.service.serve(h.diner);h.arrive(h.diner);h.arrive(h.waiter);
    const order=h.state.dineInOrders![0],reserved=h.state.stock.cafe[order.item],water=h.state.stock.cafe.water;
    h.state.furniture.cafe=h.state.furniture.cafe.filter(p=>p.id!==order.seatId);
    h=tableService(JSON.parse(JSON.stringify(h.state)));expect(h.state.stock.cafe[order.item]).toBe(reserved+1);
    expect(h.state.stock.cafe.water).toBe(water+1);
    h.tick(20);h=tableService(JSON.parse(JSON.stringify(h.state)));h.tick(20);
    expect(h.state.stock.cafe[order.item]).toBe(reserved+1);expect(h.state.dineInOrders![0].result).toBe('cancelled');expect(h.state.ledger).toHaveLength(0);
    expect(h.state.stock.cafe.water).toBe(water+1);
  });
  it('rechecks affordability at the table handoff and releases the prepared portion once',{timeout:60000},()=> {
    const h=tableService();h.service.serve(h.diner);const order=h.state.dineInOrders![0],stock=h.state.stock.cafe[order.item];
    h.arrive(h.diner);h.arrive(h.waiter);h.arrive(h.chef);h.tick(4);h.arrive(h.waiter);
    expect(order.status).toBe('serving');h.diner.cash=0;h.arrive(h.waiter);
    expect(order.result).toBe('rejected');expect(h.waiter.speech?.text).toContain('not enough cash');expect(order.paidAt).toBeUndefined();
    expect(h.state.stock.cafe[order.item]).toBe(stock);expect(h.diner.inventory[order.item]||0).toBe(0);expect(h.state.ledger).toHaveLength(0);
    h.tick(30);expect(h.state.stock.cafe[order.item]).toBe(stock);expect(h.diner.cash).toBe(0);
  });
  it('bounds terminal history while preserving every active reservation',{timeout:60000},()=> {
    const h=tableService();h.service.serve(h.diner);const order=h.state.dineInOrders![0];
    h.state.dineInOrders=[...Array.from({length:300},(_,i)=>({...order,id:'old-'+i,status:'completed' as const})),order];
    h.tick();expect(h.state.dineInOrders).toHaveLength(241);expect(h.state.dineInOrders!.some(o=>o.id===order.id&&o.status==='walking')).toBe(true);
  });
  it('rotates 25–30% of the town through breakfast delivery and has three riders available in the morning',{timeout:60000},()=> {
    const state=createState(),probe=new Simulation(structuredClone(state)),first=breakfastDeliveryResidents(probe.state,0),next=breakfastDeliveryResidents(probe.state,1);
    expect(first.length/Object.keys(probe.state.npcs).length).toBeGreaterThanOrEqual(.25);expect(first.length/Object.keys(probe.state.npcs).length).toBeLessThanOrEqual(.3);
    expect(first).not.toEqual(next);expect(first.every(id=>probe.state.npcs[id].workplace!=='cafe')).toBe(true);
    const morningRiders=Object.entries(FOOD_STAFF).filter(([,p])=>p.delivery&&p.shift[0]<=480&&p.shift[1]>480);
    expect(morningRiders).toHaveLength(3);
    const s=new Simulation(state);s.addPlayer('observer','Observer','male');s.state.eventsEnabled=false;
    // Include physical parking, the handoff, and walking back to the scooter for all four rounds.
    // The larger town's 27% breakfast round can include seventeen customers;
    // allow the real riders to finish all stops, rather than assuming the old
    // twelve-person (46-resident) schedule.
    for(let i=0;i<480;i++){
      advance(s,1);
      const orders=s.state.foodOrders!.filter(o=>o.mealSlot===0);
      if(orders.length>=20&&orders.every(o=>o.status==='delivered'))break;
    }
    const breakfast=s.state.foodOrders!.filter(o=>o.mealSlot===0);
    // Unemployed residents keep ₹37 for every later meal with water; they
    // take a table instead of paying a breakfast delivery fee they cannot spare.
    // Some cohort members are commuting/on duty and dine in or eat packed
    // food instead; every delivery order must be a cohort member, once.
    expect(breakfast.length).toBeGreaterThanOrEqual(20);
    expect(new Set(breakfast.map(o=>o.customerId)).size).toBe(breakfast.length);
    expect(breakfast.every(o=>first.includes(o.customerId))).toBe(true);
    expect(breakfast.filter(o=>o.status==='delivered').length).toBeGreaterThanOrEqual(breakfast.length-1);
    for(const order of breakfast.filter(o=>o.status==='cancelled')) {
      expect(s.state.ledger.some(row=>row.actor===order.customerId&&row.reason==='Restaurant delivery refund'&&row.amount===order.total)).toBe(true);
    }
    expect(breakfast.every(o=>!!o.courierId)).toBe(true);
  });
  it('serves Sunday and the following day without closing the kitchen for staff lunch',()=> {
    const state=createState();pinWorkplaceOnDuty(state,'cafe');state.minutes=6*1440+480;
    const s=new Simulation(state);s.addPlayer('observer','Observer','male');s.state.eventsEnabled=false;
    // Give the physical morning queue until 12:40; no orders are injected or
    // marked delivered by this assertion window.
    advance(s,280);
    expect(s.state.foodOrders!.filter(o=>o.mealSlot===18&&o.status==='delivered').length).toBeGreaterThanOrEqual(10);
    expect(s.state.dineInOrders!.filter(o=>o.mealSlot===18&&o.servedAt!==undefined).length).toBeGreaterThan(10);
    for(const id of ['priya','aarav','restaurant_server_day','restaurant_server_day2'])expect(s.state.npcs[id].workdays).toBe(7);
    advance(s,230);
    expect(s.state.dineInOrders!.filter(o=>o.mealSlot===19&&o.servedAt!==undefined).length).toBeGreaterThan(15);
    advance(s,1210);
    expect(s.state.foodOrders!.filter(o=>o.mealSlot===21&&o.status==='delivered').length).toBeGreaterThanOrEqual(10);
    expect(s.state.dineInOrders!.filter(o=>o.mealSlot===21&&o.servedAt!==undefined).length).toBeGreaterThan(10);
  },300000);
});
