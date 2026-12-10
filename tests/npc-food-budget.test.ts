import { describe, expect, it } from 'vitest';
import { RestaurantService, FOOD_MENU, foodDeliveryQuote, mealDeliveryResidents } from '../shared/restaurant';
import { createState } from '../shared/world';
import type { Actor, Point, WorldState } from '../shared/types';

function restaurant(saved?: WorldState) {
  const state = saved || createState();
  if (!saved) {
    state.minutes = 500;
    for (const npc of Object.values(state.npcs)) Object.assign(npc, { zone: npc.workplace === 'cafe' ? 'cafe' : npc.home, x: 6, y: 8 });
  }
  const goals = new Map<string,{zone:string;point:Point}>();
  const service = new RestaurantService(state, {
    goal: (actor,zone,point,activity) => { goals.set(actor.id,{zone,point}); actor.activity=activity; },
    stop: id => { goals.delete(id); }, activeShift: actor => actor.workplace === 'cafe',
    transaction: (actor,amount,reason) => { actor.cash+=amount; state.ledger.push({at:state.minutes,actor:actor.id,amount,reason}); },
    eat: (actor,item) => { const menu=FOOD_MENU.find(dish=>dish.id===item)!; actor.inventory[item]--; actor.needs.hunger=Math.min(100,actor.needs.hunger+menu.hunger);actor.needs.water=Math.min(100,actor.needs.water+(menu.water||0)); return 'Meal eaten'; },
    say: () => {}, props: zone => state.furniture[zone],
  });
  const tick = (minutes=1) => {state.minutes+=minutes; service.tick(minutes);};
  const arrive = (actor:Actor) => {const goal=goals.get(actor.id)!;expect(goal).toBeTruthy();Object.assign(actor,{zone:goal.zone,...goal.point});tick();};
  const finishMeal = (actor:Actor) => {
    const order=state.dineInOrders!.find(o=>o.customerId===actor.id&&!o.result)!;
    for(let step=0;step<20&&order.status!=='completed';step++) {
      if(order.status==='walking'||order.status==='leaving')arrive(actor);
      else if(order.waiterId&&goals.has(order.waiterId))arrive(state.npcs[order.waiterId]);
      else if(order.chefId&&goals.has(order.chefId))arrive(state.npcs[order.chefId]);
      else tick(order.status==='eating'?24:4);
    }
    expect(order.result).toBe('completed');
    expect(order.status).toBe('completed');
    return order;
  };
  return {state,service,goals,tick,arrive,finishMeal};
}

describe('NPC food budgets', () => {
  it('includes water in affordability and declines whole meal orders without changing stock or cash',()=>{
    const h=restaurant(),actor=h.state.npcs.rahul;
    Object.assign(actor,{zone:'cafe',job:'Unemployed',workplace:'',salary:undefined,cash:110,inventory:{}});
    const cash=actor.cash,stock={...h.state.stock.cafe};
    // ₹37 now plus ₹74 for lunch and dinner requires at least ₹111.
    h.service.serve(actor);expect(h.state.dineInOrders).toHaveLength(0);
    h.state.minutes=1200;actor.cash=36;
    expect(h.service.order(actor,'poha',1,2)).toContain('need');
    expect(h.state.foodOrders).toHaveLength(0);expect(actor.cash).toBe(36);expect(h.state.stock.cafe).toEqual(stock);
    actor.cash=cash;h.state.stock.cafe.water=0;
    expect(h.service.order(actor,'poha',1,2)).toContain('Water bottles have sold out');
    h.service.serve(actor);expect(h.state.dineInOrders).toHaveLength(0);
    expect(actor.cash).toBe(cash);expect(h.state.stock.cafe.poha).toBe(stock.poha);expect(h.state.ledger).toHaveLength(0);
    // A drink-only order is still valid and never appends another water bottle.
    expect(h.service.order(actor,'chai',1,2)).toContain('Order placed');
    expect(h.state.foodOrders![0].waterQuantity).toBeUndefined();expect(h.state.foodOrders![0].total).toBe(15+foodDeliveryQuote({...actor,zone:actor.home}).fee); // delivered to his home address
  });
  it('chooses filling affordable food and preserves cash for later meals instead of reserving an unaffordable dish', () => {
    const h=restaurant(), actor=h.state.npcs.rahul;
    Object.assign(actor,{zone:'cafe',job:'Unemployed',workplace:'',salary:undefined,cash:125,inventory:{}});
    actor.needs.hunger=25;
    h.service.serve(actor);
    const breakfast=h.state.dineInOrders![0];
    expect(breakfast.item).toBe('poha');expect(breakfast.waterQuantity).toBe(1);expect(breakfast.price).toBe(37);
    h.finishMeal(actor);
    expect(actor.cash).toBe(88);expect(actor.needs.hunger).toBeGreaterThan(25);
    h.state.minutes=800;actor.zone='cafe';h.service.serve(actor);
    expect(h.state.dineInOrders![1].price).toBeLessThanOrEqual(51);
    h.finishMeal(actor);
    expect(actor.cash).toBeGreaterThanOrEqual(37);
  });

  it('keeps even wealthy unemployed residents within a daily income budget across reload and pruned order history', () => {
    let h=restaurant(), actor=h.state.npcs.rahul;
    Object.assign(actor,{zone:'cafe',job:'Unemployed',workplace:'',salary:undefined,cash:10000,inventory:{}});
    for (const minute of [500,800,1200]) {
      h.state.minutes=minute;actor.zone='cafe';h.service.serve(actor);h.finishMeal(actor);
      const saved=JSON.parse(JSON.stringify(h.state)) as WorldState;
      saved.dineInOrders=[];
      h=restaurant(saved);actor=h.state.npcs.rahul;
    }
    const spent=10000-actor.cash;
    expect(spent).toBeGreaterThan(0);expect(spent).toBeLessThanOrEqual(240);
    expect(actor.npcFoodBudget).toEqual({day:0,spent});
    h.state.minutes=1300;h.service.serve(actor);
    const extra=h.state.dineInOrders![0];
    expect(extra?.price||0).toBeLessThanOrEqual(240-spent);
    if (extra) h.finishMeal(actor);
    expect(10000-actor.cash).toBeLessThanOrEqual(240);
    h.state.minutes=1940;actor.zone='cafe';h.service.serve(actor);
    expect(h.state.dineInOrders!.some(order=>order.createdAt>=1940)).toBe(true);
  });

  it('includes delivery fees before choosing an online meal and falls back to an affordable table without charging delivery', () => {
    const h=restaurant();h.state.minutes=600;const id=mealDeliveryResidents(h.state,0)[0], actor=h.state.npcs[id]; // morning window 9-1
    Object.assign(actor,{job:'Unemployed',workplace:'',salary:undefined,cash:111,inventory:{}});
    const stock={...h.state.stock.cafe}, fee=foodDeliveryQuote(actor).fee;
    expect(fee).toBeGreaterThan(0);
    expect(h.service.schedule(actor,false)).toBe(true);
    expect(h.state.foodOrders).toHaveLength(0);
    expect(h.state.dineInOrders).toHaveLength(1);
    expect(h.state.dineInOrders![0].price).toBe(37);
    expect(actor.cash).toBe(111);expect(h.state.stock.cafe).toEqual(stock);
  });

  it('counts an unpaid table bill as committed cash and restores a cancelled delivery budget once', () => {
    let h=restaurant(), actor=h.state.npcs.rahul;
    Object.assign(actor,{zone:'cafe',job:'Unemployed',workplace:'',salary:undefined,cash:10000,inventory:{}});
    h.state.minutes=800;
    h.service.serve(actor);
    const stock=h.state.stock.cafe.dosa,cash=actor.cash;
    expect(h.service.order(actor,'dosa',1,1)).toContain('food budget');
    expect(actor.cash).toBe(cash);expect(h.state.stock.cafe.dosa).toBe(stock);
    h.state.dineInOrders=[];
    const waterStock=h.state.stock.cafe.water;
    expect(h.service.order(actor,'poha',1,1)).toContain('Order placed');
    const total=h.state.foodOrders![0].total;
    expect(h.state.foodOrders![0].waterQuantity).toBe(1);expect(h.state.stock.cafe.water).toBe(waterStock-1);
    expect(actor.npcFoodBudget?.spent).toBe(total);
    h=restaurant(JSON.parse(JSON.stringify(h.state)));actor=h.state.npcs.rahul;
    h.state.minutes+=361;h.tick();h.tick();
    expect(h.state.foodOrders![0].status).toBe('cancelled');
    expect(actor.cash).toBe(cash);expect(actor.npcFoodBudget?.spent).toBe(0);
    expect(h.state.stock.cafe.water).toBe(waterStock);
    expect(h.state.ledger.filter(row=>row.reason==='Restaurant delivery refund')).toHaveLength(1);
  });

  it('allows explicit player purchases beyond an NPC food allowance', () => {
    const h=restaurant(), actor={...structuredClone(h.state.npcs.rahul),id:'player',online:true,cash:10000};
    h.state.players[actor.id]=actor;
    expect(h.service.order(actor,'pizza',5)).toContain('Order placed');
    expect(h.state.foodOrders![0].total).toBeGreaterThan(700);
    expect(actor.npcFoodBudget).toBeUndefined();
  });
});
