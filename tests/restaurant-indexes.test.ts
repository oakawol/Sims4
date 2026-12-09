import { describe, expect, it } from 'vitest';
import { FOOD_MENU, RestaurantService, isDeliveryBatchWindow, restaurantSeatPoint } from '../shared/restaurant';
import type { Actor, DineInOrder, Point } from '../shared/types';
import { createState } from '../shared/world';
import { ensureCompanyVehicle } from '../shared/vehicle-economy';

function restaurant() {
  const state = createState(), template = structuredClone(state.npcs.rahul);
  state.minutes = 500;
  state.npcs = { sunita:state.npcs.sunita,priya:state.npcs.priya,food_courier:state.npcs.food_courier }; ensureCompanyVehicle(state,state.npcs.food_courier); state.npcs.food_courier.shift=[0,1440]; state.npcs.food_courier.npcRoster=Array(7).fill([0,1440]); state.npcs.food_courier.needs.health=100;
  for (const worker of Object.values(state.npcs)) {
    Object.assign(worker,{zone:'cafe',x:23,y:8,hospitalUntil:0,jailUntil:0});
    for (const key of Object.keys(worker.needs) as (keyof Actor['needs'])[]) worker.needs[key] = 100;
  }
  const goals = new Map<string,{zone:string;point:Point}>();
  const service = new RestaurantService(state,{
    goal:(actor,zone,point,activity)=>{goals.set(actor.id,{zone,point});actor.activity=activity;},
    stop:id=>{goals.delete(id);},activeShift:actor=>state.minutes >= (actor.shift?.[0] || 0) && state.minutes < (actor.shift?.[1] || 1440),
    transaction:(actor,amount,reason)=>{actor.cash+=amount;state.ledger.push({actor:actor.id,at:state.minutes,amount,reason});},
    eat:(actor,item)=>{if((actor.inventory[item] || 0)>0){actor.inventory[item]--;actor.needs.hunger=Math.min(100,actor.needs.hunger+(FOOD_MENU.find(dish=>dish.id===item)?.hunger || 0));}return 'Eaten';},
    say:()=>{},props:zone=>state.furniture[zone],
  });
  const seats = state.furniture.cafe.filter(prop=>prop.kind === 'chair');
  const player = (id:string,index:number) => {
    const actor:Actor = { ...structuredClone(template),id,name:id,zone:'cafe',...restaurantSeatPoint(seats[index]),cash:1000,
      online:true,inventory:{},hospitalUntil:0,jailUntil:0,needs:{...template.needs,health:100,hunger:100,water:100,energy:100} };
    state.players[id] = actor;
    return actor;
  };
  const order = (id:string,index:number) => {
    const actor = player(id,index);
    expect(service.seatPlayer(actor,seats[index].id)).toContain('Seated');
    expect(service.orderAtTable(actor,'poha')).toContain('ordered');
    return state.dineInOrders!.find(meal=>meal.customerId===id)!;
  };
  const tick = (minutes=.25) => {state.minutes+=minutes;service.tick(minutes);};
  return {state,service,goals,seats,player,order,tick};
}

describe('restaurant assignment and receipt indexes',()=>{
  it('reserves one waiter immediately and keeps the reservation through a need break',()=>{
    const h = restaurant(), first = h.order('first',0), second = h.order('second',1), waiter = h.state.npcs.sunita;
    h.tick();
    expect(first.waiterId).toBe(waiter.id); expect(second.waiterId).toBeUndefined();
    expect(h.service.manages(waiter.id)).toBe(true);
    waiter.urgentNeed = {kind:'water',startedAt:h.state.minutes}; waiter.needs.water = 10;
    const waterGoal = {zone:'cafe',point:{x:26,y:5}};
    h.goals.set(waiter.id,waterGoal); h.tick();
    expect(first.waiterId).toBe(waiter.id); expect(second.waiterId).toBeUndefined(); expect(h.goals.get(waiter.id)).toBe(waterGoal);
    delete waiter.urgentNeed; waiter.needs.water = 100;
    Object.assign(waiter,first.servicePoint); h.tick();
    expect(first.takenBy).toBe(waiter.id); expect(first.waiterId).toBeUndefined();
    expect(second.waiterId).toBe(waiter.id); // Released and reassigned in this same pass.
    expect(first.chefId).toBe(h.state.npcs.priya.id);
  });

  it('assigns a chef once when multiple kitchen orders enter the same step',()=>{
    const h = restaurant(), first = h.order('first',0), second = h.order('second',1);
    first.status = 'ordered'; second.status = 'ordered'; h.tick();
    expect(first.status).toBe('preparing'); expect(first.chefId).toBe('priya');
    expect(second.status).toBe('ordered'); expect(second.chefId).toBeUndefined();
    expect(h.service.manages('priya')).toBe(true);
  });

  it('serves ready meals ahead of taking new orders without double assigning a waiter',()=>{
    const h = restaurant(), waiting = h.order('waiting',0), ready = h.order('ready',1);
    ready.status = 'ready'; h.tick();
    expect(ready.waiterId).toBe('sunita'); expect(waiting.waiterId).toBeUndefined();
    h.tick(); expect(ready.waiterId).toBe('sunita'); expect(waiting.waiterId).toBeUndefined();
  });

  it('batches two orders onto one courier, preserves a paused delivery, and recognizes a cancelled receipt immediately',()=>{
    const h = restaurant(), first = h.player('first',0), second = h.player('second',1), courier = h.state.npcs.food_courier;; h.state.minutes=720;
    expect(h.service.order(first,'poha')).toContain('Order placed');
    expect(h.service.order(second,'poha')).toContain('Order placed');
    h.tick();
    const [one,two] = h.state.foodOrders!;
    expect(one.courierId).toBe(courier.id); expect(two.courierId).toBe(courier.id); expect(two.deliveryFee).toBe(0); expect(h.state.ledger.filter(row=>row.reason==='Batched delivery fee credit')).toHaveLength(1);
    courier.urgentNeed = {kind:'water',startedAt:h.state.minutes}; courier.needs.water = 10;
    const expiry = one.expiresAt; h.tick(3);
    expect(one.courierId).toBe(courier.id); expect(one.expiresAt).toBe(expiry+3); expect(two.courierId).toBe(courier.id);
    delete courier.urgentNeed; courier.needs.water = 100; one.expiresAt = h.state.minutes-1; h.tick();
    expect(one.status).toBe('cancelled'); expect(h.service.hasPending(first.id)).toBe(false);
    expect(h.service.hasPending(second.id)).toBe(true);
    expect(h.state.ledger.filter(row=>row.reason==='Restaurant delivery refund')).toHaveLength(1);
  });
  it('holds NPC orders for a dispatch wave, then batches them onto one courier', () => {
    const h = restaurant();
    h.state.minutes=720; h.state.npcs.sunita.cash=1000; h.state.npcs.priya.cash=1000; h.state.npcs.sunita.zone=h.state.npcs.sunita.home; h.state.npcs.priya.zone=h.state.npcs.priya.home; h.state.npcs.sunita.needs.hunger=80; h.state.npcs.priya.needs.hunger=80;
    expect(h.service.order(h.state.npcs.sunita, 'thali')).toContain('Order placed');
    expect(h.service.order(h.state.npcs.priya, 'thali')).toContain('Order placed'); const [one,two]=h.state.foodOrders!;
    h.service.tick(1);
    expect(one.courierId).toBeUndefined(); expect(two.courierId).toBeUndefined();
    h.state.minutes += 15; h.service.tick(1);
    expect(one.courierId).toBe('food_courier'); expect(two.courierId).toBe('food_courier');
  });


  it('does not batch two meals outside the 9-1 and 5-9 windows', () => {
    expect([539,540,779,780,1019,1020,1259,1260].map(isDeliveryBatchWindow)).toEqual([false,true,true,false,false,true,true,false]);
    const h = restaurant(); h.state.minutes=480;
    const first = h.player('first',0), second = h.player('second',1);
    expect(h.service.order(first,'poha')).toContain('Order placed');
    expect(h.service.order(second,'poha')).toContain('Order placed');
    h.tick(); const [one,two] = h.state.foodOrders!;
    expect(one.courierId).toBe('food_courier'); expect(two.courierId).toBeUndefined(); expect(two.deliveryFee).toBeGreaterThan(0);
    expect(h.state.ledger.filter(row=>row.reason==='Batched delivery fee credit')).toHaveLength(0);
  });

  it('keeps a player chair reserved after eating and frees it immediately on leaving',()=>{
    const h = restaurant(), meal = h.order('first',0), first = h.state.players.first, other = h.player('other',0);
    meal.status = 'served'; meal.paidAt = h.state.minutes; first.inventory.poha = 1;
    h.tick(); expect(h.service.manages(first.id)).toBe(true);
    expect(h.service.eatAtTable(first)).toBe('Eaten');
    expect(h.service.seatPlayer(other,h.seats[0].id)).toContain('occupied');
    expect(h.service.leaveTable(first)).toContain('left');
    expect(h.service.manages(first.id)).toBe(false);
    expect(h.service.seatPlayer(other,h.seats[0].id)).toContain('Seated');
  });

  it('rebuilds ownership after source replacement and worker rosters at the next step',()=>{
    const h = restaurant(), first = h.player('first',0);
    expect(h.service.order(first,'poha')).toContain('Order placed');
    expect(h.service.hasPending(first.id)).toBe(true);
    h.state.foodOrders = h.state.foodOrders!.map(order=>({...order,status:'cancelled' as const}));
    expect(h.service.hasPending(first.id)).toBe(false);
    const meal = h.order('table',1);
    h.state.npcs.sunita.needs.health = 0;
    h.state.npcs.extra = {...structuredClone(h.state.npcs.sunita),id:'extra',job:'Restaurant server',needs:{...h.state.npcs.sunita.needs,health:100}};
    h.tick(); expect(meal.waiterId).toBe('extra');
    h.state.npcs.extra.shift = [0,h.state.minutes]; h.tick();
    expect(meal.waiterId).toBeUndefined(); expect(h.service.manages('extra')).toBe(false);
  });

  it('retains receipt limits and exact expiry boundaries while leaving unchanged histories allocated once',()=>{
    const h = restaurant();
    const meal = h.order('first',0); // An active choosing/seated order must survive archive maintenance.
    h.state.minutes = 4000;
    meal.status = 'choosing';
    const history:DineInOrder[] = Array.from({length:245},(_,index)=>({...meal,id:`receipt-${index}`,customerId:'past',status:'completed',updatedAt:index===5 ? 1120.5 : 3900}));
    h.state.dineInOrders = [...history,meal]; h.tick();
    expect(h.state.dineInOrders).toHaveLength(241);
    expect(h.state.dineInOrders!.some(order=>order.id==='receipt-4')).toBe(false);
    expect(h.state.dineInOrders!.some(order=>order.id==='receipt-5')).toBe(true);
    const retained = h.state.dineInOrders;
    h.tick(.1); expect(h.state.dineInOrders).toBe(retained);
    h.tick(.15); // 4000.5 is exactly 2880 minutes after receipt-5.
    expect(h.state.dineInOrders!.some(order=>order.id==='receipt-5')).toBe(false);
    expect(h.state.dineInOrders!.find(order=>order.id===meal.id)).toBe(meal);
    const afterExpiry = h.state.dineInOrders; h.tick(); expect(h.state.dineInOrders).toBe(afterExpiry);
  });
});
