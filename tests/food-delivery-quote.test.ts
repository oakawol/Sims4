import { describe, expect, it } from 'vitest';
import { foodDeliveryQuote, FOOD_MENU, RestaurantService } from '../shared/restaurant';
import { building, createState, TOWN } from '../shared/world';
import { findPath } from '../shared/pathfinding';
import type { Actor, WorldState } from '../shared/types';

function fixture(saved?:WorldState) {
  const state=saved||createState();state.minutes=500;
  if(!saved)state.players.p={...structuredClone(state.npcs.rahul),id:'p',name:'Customer',home:'playerhome',zone:'playerhome',...building('playerhome')!.interior.spawn,inventory:{},cash:2000,online:true};
  const notices:string[]=[];
  const service=new RestaurantService(state,{
    goal:(actor,_zone,_point,activity)=>{actor.activity=activity;},stop:()=>{},activeShift:()=>true,
    transaction:(actor,amount,reason)=>{actor.cash+=amount;state.ledger.push({at:state.minutes,actor:actor.id,amount,reason});},
    eat:()=>'',say:(_id,text)=>notices.push(text),props:zone=>state.furniture[zone],
  });
  return {state,service,player:state.players.p,notices};
}

describe('distance-based restaurant delivery quotes',()=>{
  it('uses the same collision-aware route distance and charges more for a farther address',()=>{
    const cafe=building('cafe')!,near=foodDeliveryQuote({zone:'town',...cafe.door}),far=foodDeliveryQuote({zone:'playerhome',x:12,y:16});
    expect(near).toEqual({distance:0,fee:10});expect(far.distance).toBeGreaterThan(near.distance);expect(far.fee).toBeGreaterThan(near.fee);
    const path=findPath('town',cafe.door,building('playerhome')!.door);
    let prior=cafe.door,distance=0;for(const point of path){distance+=Math.hypot(point.x-prior.x,point.y-prior.y);prior=point;}
    expect(far.distance).toBe(Math.round(distance*10)/10);expect(far.fee).toBe(10+3*Math.ceil(Math.max(0,distance-1e-6)/10));
  });
  it('projects every indoor coordinate to that building entrance',()=>{
    const a=foodDeliveryQuote({zone:'office',x:1,y:1}),b=foodDeliveryQuote({zone:'office',x:1000,y:-1000});
    expect(a).toEqual(b);expect(a).toEqual(foodDeliveryQuote({zone:'town',...building('office')!.door}));
    expect(Number.isFinite(a.fee)).toBe(true);
  });
  it('refuses invalid or unreachable destinations without inventing a free delivery quote',()=>{
    const invalid=[{zone:'missing',x:5,y:5},{zone:'town',x:NaN,y:25},{zone:'town',x:Infinity,y:25},{zone:'town',x:-1,y:25},
      {zone:'town',x:building('office')!.x+1,y:building('office')!.y+1}];
    for(const customer of invalid)expect(foodDeliveryQuote(customer)).toEqual({distance:Infinity,fee:Infinity});
    const h=fixture(),cash=h.player.cash,stock=h.state.stock.cafe.pizza;
    Object.assign(h.player,invalid[0]);
    expect(h.service.order(h.player,'pizza',1)).toContain('cannot reach');
    expect(h.player.cash).toBe(cash);expect(h.state.stock.cafe.pizza).toBe(stock);expect(h.state.foodOrders).toHaveLength(0);expect(h.state.ledger).toHaveLength(0);
  });
  it('adds one quoted fee per order, reserves the exact portions, and records the immutable quote',()=>{
    const h=fixture(),quote=foodDeliveryQuote(h.player),cash=h.player.cash,stock=h.state.stock.cafe.water;
    const response=h.service.order(h.player,'water',5),order=h.state.foodOrders![0];
    expect(response).toContain(`₹${quote.fee} delivery`);expect(response).toContain(`${quote.distance} street steps`);
    expect(order.total).toBe(5*12+quote.fee);expect(order.deliveryFee).toBe(quote.fee);expect(order.deliveryDistance).toBe(quote.distance);
    expect(h.player.cash).toBe(cash-order.total);expect(h.state.stock.cafe.water).toBe(stock-5);
    expect(h.state.ledger.filter(entry=>entry.actor===h.player.id)).toHaveLength(1);
    expect(h.service.order(h.player,'water',1)).toContain('already');expect(h.player.cash).toBe(cash-order.total);
  });
  it('places multiple menu items in one delivery and refunds/restocks every line together',()=>{
    const h=fixture(),quote=foodDeliveryQuote(h.player),cash=h.player.cash;
    const stock=Object.fromEntries(['poha','samosa','water'].map(item=>[item,h.state.stock.cafe[item]]));
    const items=[{item:'poha',quantity:2},{item:'samosa',quantity:1},{item:'water',quantity:2}];
    const response=h.service.order(h.player,items),order=h.state.foodOrders![0];
    expect(response).toContain('Poha ×2');expect(response).toContain('Punjabi samosa');expect(response).toContain('Water bottle ×2');
    expect(order.items).toEqual(items);expect(order.total).toBe(25*2+35+12*2+quote.fee);
    expect(h.player.cash).toBe(cash-order.total);
    for(const [item,count] of Object.entries({poha:2,samosa:1,water:2}))expect(h.state.stock.cafe[item]).toBe(stock[item]-count);
    const loaded=fixture(JSON.parse(JSON.stringify(h.state)));
    loaded.state.minutes=loaded.state.foodOrders![0].expiresAt+1;loaded.service.tick(.25);
    expect(loaded.state.foodOrders![0].status).toBe('cancelled');expect(loaded.player.cash).toBe(cash);
    for(const item of Object.keys(stock))expect(loaded.state.stock.cafe[item]).toBe(stock[item]);
  });
  it('rejects invalid or oversized delivery carts without charging or reserving stock',()=>{
    const h=fixture(),cash=h.player.cash,stock=h.state.stock.cafe;
    for(const items of [[],[{item:'no-such-dish',quantity:1}],[{item:'poha',quantity:6}],[{item:'poha',quantity:4},{item:'water',quantity:2}]])
      expect(h.service.order(h.player,items)).toMatch(/Choose|Order/);
    expect(h.player.cash).toBe(cash);expect(h.state.foodOrders).toHaveLength(0);expect(h.state.stock.cafe).toEqual(stock);
  });
  it('never reprices a pending delivery after moving or reloading and refunds the exact original total once',()=>{
    let h=fixture();const cash=h.player.cash,stock=h.state.stock.cafe.pizza;
    h.service.order(h.player,'pizza',2);const original=structuredClone(h.state.foodOrders![0]);
    Object.assign(h.player,{zone:'town',...building('cafe')!.door});
    expect(foodDeliveryQuote(h.player).fee).not.toBe(original.deliveryFee);
    h=fixture(JSON.parse(JSON.stringify(h.state)));h.service.tick(.25);
    const restored=h.state.foodOrders![0];expect(restored.total).toBe(original.total);expect(restored.deliveryFee).toBe(original.deliveryFee);expect(restored.deliveryDistance).toBe(original.deliveryDistance);
    h.state.minutes=restored.expiresAt+1;h.service.tick(.25);
    expect(restored.status).toBe('cancelled');expect(h.player.cash).toBe(cash);expect(h.state.stock.cafe.pizza).toBe(stock);
    h.service.tick(.25);expect(h.player.cash).toBe(cash);expect(h.state.ledger.filter(entry=>entry.reason==='Restaurant delivery refund')).toHaveLength(1);
  });
  it('leaves historical totals without quote metadata unchanged on reload',()=>{
    const h=fixture();h.service.order(h.player,'poha',1);const order=h.state.foodOrders![0];
    order.total=35;order.status='delivered';delete order.deliveryFee;delete order.deliveryDistance;
    const loaded=fixture(JSON.parse(JSON.stringify(h.state)));
    expect(loaded.state.foodOrders![0].total).toBe(35);expect(loaded.state.foodOrders![0].deliveryFee).toBeUndefined();expect(loaded.state.foodOrders![0].deliveryDistance).toBeUndefined();
  });
  it('offers water and refreshing drinks with explicit water gains',()=>{
    expect(FOOD_MENU.find(item=>item.id==='water')).toMatchObject({price:12,hunger:0,water:55});
    expect(FOOD_MENU.find(item=>item.id==='nimbupani')).toMatchObject({price:35,hunger:8,water:40});
    expect(FOOD_MENU.find(item=>item.id==='lassi')).toMatchObject({price:50,hunger:20,water:30});
    expect(FOOD_MENU.find(item=>item.id==='chai')?.water).toBe(18);expect(FOOD_MENU.find(item=>item.id==='coffee')?.water).toBe(12);
  });
});
