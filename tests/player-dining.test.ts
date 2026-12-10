import { describe, expect, it } from 'vitest';
import { RestaurantService, FOOD_MENU, restaurantSeatPoint } from '../shared/restaurant';
import { createState } from '../shared/world';
import { Simulation } from '../shared/sim';
import type { Actor, Point } from '../shared/types';

function fixture() {
  const state = createState();
  const { sunita, priya, rahul } = state.npcs;
  state.npcs = { sunita, priya }; state.minutes = 500; state.eventsEnabled = false;
  const player: Actor = { ...structuredClone(rahul), id: 'diner', name: 'Table guest', zone: 'cafe', x: 20, y: 20,
    cash: 500, inventory: {}, online: true, jailUntil: 0, hospitalUntil: 0, needs: { ...rahul.needs, hunger: 20, water: 20, health: 100 } };
  state.players[player.id] = player;
  for (const worker of [sunita,priya]) Object.assign(worker,{zone:'cafe',x:23,y:8,hospitalUntil:0,jailUntil:0});
  const goals = new Map<string,{zone:string;point:Point}>(), notices: string[] = [];
  const service = new RestaurantService(state,{
    goal:(actor,zone,point,activity)=>{goals.set(actor.id,{zone,point});actor.activity=activity;},
    stop:id=>{goals.delete(id);},activeShift:()=>true,
    transaction:(actor,amount,reason)=>{actor.cash+=amount;state.ledger.push({at:state.minutes,actor:actor.id,amount,reason});},
    eat:(actor,item)=>{if((actor.inventory[item]||0)>0){const dish=FOOD_MENU.find(i=>i.id===item);actor.inventory[item]--;actor.needs.hunger=Math.min(100,actor.needs.hunger+(dish?.hunger||0));actor.needs.water=Math.min(100,actor.needs.water+(dish?.water||0));}return 'Eaten';},
    say:(_id,message)=>{notices.push(message);},props:zone=>state.furniture[zone],
  });
  const chair = state.furniture.cafe.find(p=>p.kind==='chair')!;
  Object.assign(player,restaurantSeatPoint(chair));
  const tick = (minutes=1) => {state.minutes+=minutes;service.tick(minutes);};
  const bringStaff = () => {for(const [id,goal] of goals){if(state.npcs[id])Object.assign(state.npcs[id],{zone:goal.zone,...goal.point});}};
  const serve = () => {for(let i=0;i<30&&state.dineInOrders!.at(-1)?.status!=='served';i++){bringStaff();tick();}};
  return {state,player,service,chair,goals,tick,bringStaff,serve,notices};
}
describe('player seated restaurant service',()=>{
  it('requires a nearby free chair, reserves it once, and waits for an explicit menu choice',()=>{
    const h=fixture();h.player.zone='town';
    expect(h.service.orderAtTable(h.player,'dosa')).toContain('Sit');
    expect(h.service.seatPlayer(h.player)).toContain('Visit');
    h.player.zone='cafe';h.player.x=30;h.player.y=24;
    expect(h.service.seatPlayer(h.player,h.chair.id)).toContain('Move next');
    Object.assign(h.player,restaurantSeatPoint(h.chair));
    expect(h.service.seatPlayer(h.player,h.chair.id)).toContain('Seated');
    expect(h.service.seatPlayer(h.player,h.chair.id)).toContain('already');
    expect(h.state.dineInOrders).toHaveLength(1);
    h.tick(5);
    expect(h.state.dineInOrders![0]).toMatchObject({status:'choosing',item:'',price:0});
    expect(h.player.cash).toBe(500);expect(h.goals.has(h.player.id)).toBe(false); // idle staff may hold station goals
    const other={...structuredClone(h.player),id:'other'};h.state.players.other=other;
    expect(h.service.seatPlayer(other,h.chair.id)).toContain('occupied');
  });
  it('checks dish, cash and stock on the server without accepting an invalid order',()=>{
    const h=fixture();h.service.seatPlayer(h.player,h.chair.id);
    expect(h.service.orderAtTable(h.player,'not-food')).toContain('Choose');
    h.player.cash=0;expect(h.service.orderAtTable(h.player,'pizza')).toContain('need');
    h.player.cash=500;h.state.stock.cafe.pizza=0;
    expect(h.service.orderAtTable(h.player,'pizza')).toContain('sold out');
    expect(h.state.dineInOrders![0].status).toBe('choosing');
    expect(h.state.ledger.filter(l=>l.actor===h.player.id)).toHaveLength(0);
  });
  it('uses a physical waiter and chef, bills once on serving, waits for Eat, and keeps the player at the chair',()=>{
    const h=fixture(),stock=h.state.stock.cafe.dosa;
    h.service.seatPlayer(h.player,h.chair.id);
    expect(h.service.orderAtTable(h.player,'dosa')).toContain('ordered');
    expect(h.service.orderAtTable(h.player,'pizza')).toContain('already');
    h.tick();
    expect(h.state.dineInOrders![0].status).toBe('seated');
    expect(h.player.cash).toBe(500);expect(h.state.stock.cafe.dosa).toBe(stock);
    expect(h.player.inventory.dosa||0).toBe(0);expect(h.player.needs.hunger).toBe(20);
    h.serve();
    const order=h.state.dineInOrders![0];
    expect(order.status).toBe('served');expect(order.takenBy).toBeTruthy();
    expect(order.servedAt).toBeDefined();expect(order.foodGivenAt).toBeDefined();
    expect(h.state.stock.cafe.dosa).toBe(stock-1);expect(h.player.cash).toBe(445);
    expect(h.player.inventory.dosa).toBe(1);expect(h.player.needs.hunger).toBe(20);
    h.tick(24);h.tick(5);
    expect(order.status).toBe('served');expect(h.player.inventory.dosa).toBe(1);
    expect(h.player.needs.hunger).toBe(20);
    expect(h.service.eatAtTable(h.player)).toBe('Eaten');
    expect(h.service.eatAtTable(h.player)).toContain('Wait for');
    h.tick();
    expect(order.status).toBe('completed');expect(h.player.zone).toBe('cafe');
    expect(h.player).toMatchObject(restaurantSeatPoint(h.chair));
    expect(h.player.needs.hunger).toBe(65);expect(h.player.inventory.dosa).toBe(0);
    expect(h.goals.has(h.player.id)).toBe(false);
    expect(h.state.ledger.filter(l=>l.actor===h.player.id&&l.reason==='Meal at Aangan Family Restaurant')).toHaveLength(1);
    expect(h.player.activity).toBe('emote:sit');
  });
  it('cancels an unserved meal and returns its reserved stock exactly once without a bill',()=>{
    const h=fixture(),stock=h.state.stock.cafe.pasta;
    h.service.seatPlayer(h.player,h.chair.id);h.service.orderAtTable(h.player,'pasta');h.tick();
    h.bringStaff();h.tick();
    expect(h.state.dineInOrders![0].stockReserved).toBe(true);
    expect(h.service.leaveTable(h.player)).toContain('without a charge');
    expect(h.state.stock.cafe.pasta).toBe(stock);expect(h.player.cash).toBe(500);
    h.service.leaveTable(h.player);h.tick();
    expect(h.state.stock.cafe.pasta).toBe(stock);expect(h.state.dineInOrders![0].status).toBe('cancelled');
  });
  it('reverses a paid but unserved dine-in meal exactly once, without double credit',()=>{
    const h=fixture(),stock=h.state.stock.cafe.pasta;
    h.service.seatPlayer(h.player,h.chair.id);h.service.orderAtTable(h.player,'pasta');h.tick();h.bringStaff();h.tick();
    const order=h.state.dineInOrders![0],cash=h.player.cash;
    order.paidAt=h.state.minutes;h.player.cash-=order.price;
    h.service.leaveTable(h.player);h.tick();h.service.leaveTable(h.player);h.tick();
    expect(order.status).toBe('cancelled');expect(order.refundedAt).toBeDefined();
    expect(h.player.cash).toBe(cash);expect(h.state.stock.cafe.pasta).toBe(stock);
    expect(h.state.ledger.filter(l=>l.actor===h.player.id&&l.reason==='Restaurant meal refund')).toHaveLength(1);
  });

  it('releases a disconnected player seat without sending the player to an NPC routine',()=>{
    const h=fixture();h.service.seatPlayer(h.player,h.chair.id);
    h.player.online=false;h.tick();
    expect(h.state.dineInOrders![0].status).toBe('cancelled');expect(h.goals.has(h.player.id)).toBe(false);
  });
  it('chair interaction opens a real reservation and moving cancels it through simulation commands',()=>{
    const simulation=new Simulation();simulation.addPlayer('guest','Restaurant guest','female');
    simulation.state.minutes=500;simulation.state.eventsEnabled=false;
    const p=simulation.state.players.guest,chair=simulation.state.furniture.cafe.find(p=>p.kind==='chair')!;
    Object.assign(p,{zone:'cafe',...restaurantSeatPoint(chair)});
    expect(simulation.command(p.id,{type:'interact',propId:chair.id})).toContain('Seated');
    expect(simulation.command(p.id,{type:'restaurantOrder',item:'poha'})).toContain('ordered');
    simulation.command(p.id,{type:'move',dx:1,dy:0});
    expect(simulation.state.dineInOrders!.find(o=>o.customerId===p.id)?.status).toBe('cancelled');
    expect(p.cash).toBe(2500);
  });
  it('packs a served meal into persistent inventory when moving, without a second charge or stock refund',()=>{
    const h=fixture(),stock=h.state.stock.cafe.dosa;
    h.service.seatPlayer(h.player,h.chair.id);h.service.orderAtTable(h.player,'dosa');h.serve();
    expect(h.service.leaveTable(h.player)).toContain('Inventory');
    h.player.x+=5;h.tick(300);
    expect(h.state.dineInOrders![0].status).toBe('cancelled');
    expect(h.player.inventory.dosa).toBe(1);expect(h.player.needs.hunger).toBe(20);
    expect(h.player.cash).toBe(445);expect(h.state.stock.cafe.dosa).toBe(stock-1);
    const restored=new Simulation(structuredClone(h.state));
    const p=restored.state.players[h.player.id];restored.state.speed=1;
    expect(restored.command(p.id,{type:'eat',item:'dosa'})).toContain('Meal eaten');
    expect(p.inventory.dosa).toBe(0);expect(p.needs.hunger).toBe(65);
    expect(restored.command(p.id,{type:'eat',item:'dosa'})).toContain('No food');
    expect(p.needs.hunger).toBe(65);
    expect(restored.state.ledger.filter(l=>l.actor===p.id&&l.reason==='Meal at Aangan Family Restaurant')).toHaveLength(1);
  });
  it('keeps a served player portion through reload until explicitly eaten through Inventory',()=>{
    const h=fixture();h.service.seatPlayer(h.player,h.chair.id);h.service.orderAtTable(h.player,'dosa');h.serve();
    const simulation=new Simulation(structuredClone(h.state)),p=simulation.state.players[h.player.id];
    simulation.state.speed=1;simulation.tick(30);
    expect(simulation.state.dineInOrders![0].status).toBe('served');
    expect(p.inventory.dosa).toBe(1);
    expect(simulation.command(p.id,{type:'eat',item:'dosa'})).toContain('Meal eaten');
    expect(simulation.state.dineInOrders![0].status).toBe('completed');
    expect(p.inventory.dosa).toBe(0);
    expect(simulation.command(p.id,{type:'restaurantEat'})).toContain('Wait for');
  });
  it('allows only human food from Inventory and consumes exactly the selected item',()=>{
    const simulation=new Simulation();simulation.addPlayer('hungry','Hungry guest','male');
    const p=simulation.state.players.hungry;p.inventory={pistol:1,medicine:1,petfood:2,dosa:2,poha:1};p.needs.hunger=10;
    for(const item of ['pistol','medicine','petfood'])expect(simulation.command(p.id,{type:'eat',item})).toContain('not food');
    expect(p.inventory).toMatchObject({pistol:1,medicine:1,petfood:2});expect(p.needs.hunger).toBe(10);
    expect(simulation.command(p.id,{type:'eat',item:'dosa'})).toContain('Meal eaten');
    expect(p.inventory.dosa).toBe(1);expect(p.inventory.poha).toBe(1);expect(p.needs.hunger).toBe(55);
  });

  it('keeps the occupied chair reserved after eating until the player moves or leaves',()=>{
    const h=fixture();h.service.seatPlayer(h.player,h.chair.id);h.service.orderAtTable(h.player,'dosa');h.serve();
    h.service.eatAtTable(h.player);
    const other={...structuredClone(h.player),id:'second-guest'};h.state.players[other.id]=other;
    expect(h.service.seatPlayer(other,h.chair.id)).toContain('occupied');
    h.tick(181);
    expect(h.service.seatPlayer(other,h.chair.id)).toContain('occupied');
    expect(h.service.orderAtTable(h.player,'chai')).toContain('ordered');
    h.service.leaveTable(h.player);
    expect(h.service.seatPlayer(other,h.chair.id)).toContain('Seated');
  });

  it('accepts the selected dish cart sent by the menu rather than requiring a singular item field',()=>{
    const simulation=new Simulation();simulation.addPlayer('cart-guest','Cart guest','female');
    simulation.state.minutes=500;simulation.state.eventsEnabled=false;
    const p=simulation.state.players['cart-guest'],chair=simulation.state.furniture.cafe.find(p=>p.kind==='chair')!;
    Object.assign(p,{zone:'cafe',...restaurantSeatPoint(chair),cash:500,inventory:{}});
    expect(simulation.command(p.id,{type:'restaurantSeat',seatId:chair.id})).toContain('Seated');
    const items=[{item:'poha',quantity:1},{item:'water',quantity:4}];
    expect(simulation.command(p.id,{type:'restaurantOrder',items})).toContain('ordered');
    expect(simulation.state.dineInOrders).toHaveLength(1);
    expect(simulation.state.dineInOrders![0]).toMatchObject({customerId:p.id,status:'seated',item:'poha',items,price:73});
    expect(p.cash).toBe(500);expect(p.inventory.poha||0).toBe(0);
    expect(simulation.command(p.id,{type:'restaurantOrder',items})).toContain('already');
    expect(simulation.state.dineInOrders).toHaveLength(1);
  });

  it.each([
    ['empty cart',[]],
    ['unknown dish',[{item:'poha',quantity:1},{item:'not-food',quantity:1}]],
    ['missing item',[{quantity:1}]],
    ['missing quantity',[{item:'poha'}]],
    ['zero quantity',[{item:'poha',quantity:0}]],
    ['negative quantity',[{item:'poha',quantity:-1}]],
    ['fractional quantity',[{item:'poha',quantity:1.5}]],
    ['non-finite quantity',[{item:'poha',quantity:Infinity}]],
    ['text quantity',[{item:'poha',quantity:'1'}]],
    ['more than five portions',[{item:'poha',quantity:3},{item:'water',quantity:3}]],
    ['duplicate lines exceeding five portions',[{item:'poha',quantity:3},{item:'poha',quantity:3}]],
    ['null line',[{item:'poha',quantity:1},null]],
    ['object in place of cart',{item:'poha',quantity:1}],
  ])('rejects a malformed %s atomically without stock, cash or order changes',(_label,items)=>{
    const h=fixture();h.service.seatPlayer(h.player,h.chair.id);
    const before=structuredClone({order:h.state.dineInOrders![0],stock:h.state.stock.cafe,inventory:h.player.inventory,cash:h.player.cash});
    h.service.orderAtTable(h.player,items);
    expect(h.state.dineInOrders![0]).toEqual(before.order);
    expect(h.state.stock.cafe).toEqual(before.stock);
    expect(h.player.inventory).toEqual(before.inventory);expect(h.player.cash).toBe(before.cash);
    expect(h.state.ledger.filter(entry=>entry.actor===h.player.id)).toHaveLength(0);
  });

  it('validates the entire cart price and requested quantities before accepting any dish',()=>{
    const h=fixture();h.service.seatPlayer(h.player,h.chair.id);
    const items=[{item:'poha',quantity:1},{item:'water',quantity:4}],pohaStock=h.state.stock.cafe.poha;
    h.player.cash=60;
    expect(h.service.orderAtTable(h.player,items)).toContain('need');
    expect(h.state.dineInOrders![0]).toMatchObject({status:'choosing',item:'',price:0});
    h.player.cash=500;h.state.stock.cafe.water=3;
    expect(h.service.orderAtTable(h.player,items)).toMatch(/stock|sold out/);
    expect(h.state.dineInOrders![0]).toMatchObject({status:'choosing',item:'',price:0});
    expect(h.state.stock.cafe.poha).toBe(pohaStock);expect(h.state.stock.cafe.water).toBe(3);
    expect(h.player.cash).toBe(500);expect(h.player.inventory).toEqual({});
  });

  it('combines duplicate dish lines, serves every portion, charges once and eats the entire order',()=>{
    const h=fixture(),stock={poha:h.state.stock.cafe.poha,water:h.state.stock.cafe.water};
    h.service.seatPlayer(h.player,h.chair.id);
    expect(h.service.orderAtTable(h.player,[{item:'poha',quantity:1},{item:'water',quantity:2},{item:'poha',quantity:2}])).toContain('ordered');
    const order=h.state.dineInOrders![0];
    expect(order.items).toEqual([{item:'poha',quantity:3},{item:'water',quantity:2}]);
    expect(order.price).toBe(99);expect(h.player.cash).toBe(500);
    h.serve();
    expect(order.status).toBe('served');expect(h.player.cash).toBe(401);
    expect(h.player.inventory).toMatchObject({poha:3,water:2});
    expect(h.state.stock.cafe.poha).toBe(stock.poha-3);expect(h.state.stock.cafe.water).toBe(stock.water-2);
    const bills=()=>h.state.ledger.filter(entry=>entry.actor===h.player.id&&entry.reason==='Meal at Aangan Family Restaurant');
    expect(bills()).toHaveLength(1);expect(bills()[0].amount).toBe(-99);
    h.tick(30);expect(order.status).toBe('served');expect(h.player.inventory.poha).toBe(3);
    h.service.eatAtTable(h.player);
    expect(order.status).toBe('completed');expect(order.eatenAt).toBeDefined();
    expect(h.player.inventory).toMatchObject({poha:0,water:0});
    expect(h.player.needs.hunger).toBe(100);expect(h.player.needs.water).toBe(100);
    expect(h.service.eatAtTable(h.player)).toContain('Wait for');
    expect(h.player.cash).toBe(401);expect(bills()).toHaveLength(1);
  });

  it('returns all reserved cart quantities exactly once when an unserved order is cancelled after reload',()=>{
    const h=fixture(),stock={poha:h.state.stock.cafe.poha,water:h.state.stock.cafe.water};
    h.service.seatPlayer(h.player,h.chair.id);
    h.service.orderAtTable(h.player,[{item:'poha',quantity:2},{item:'water',quantity:3}]);
    h.tick();h.bringStaff();h.tick();
    expect(h.state.dineInOrders![0].stockReserved).toBe(true);
    expect(h.state.stock.cafe.poha).toBe(stock.poha-2);expect(h.state.stock.cafe.water).toBe(stock.water-3);
    const simulation=new Simulation(structuredClone(h.state)),p=simulation.state.players[h.player.id];
    expect(simulation.state.dineInOrders![0].items).toEqual([{item:'poha',quantity:2},{item:'water',quantity:3}]);
    expect(simulation.command(p.id,{type:'restaurantLeave'})).toContain('without a charge');
    expect(simulation.state.stock.cafe.poha).toBe(stock.poha);expect(simulation.state.stock.cafe.water).toBe(stock.water);
    simulation.command(p.id,{type:'restaurantLeave'});
    expect(simulation.state.stock.cafe.poha).toBe(stock.poha);expect(simulation.state.stock.cafe.water).toBe(stock.water);
    expect(p.cash).toBe(500);expect(p.inventory).toEqual({});
    expect(simulation.state.ledger.filter(entry=>entry.actor===p.id)).toHaveLength(0);
  });

  it('rejects a whole cart if another order takes the remaining stock before the waiter arrives',()=>{
    const h=fixture(),pohaStock=h.state.stock.cafe.poha;
    h.service.seatPlayer(h.player,h.chair.id);
    h.service.orderAtTable(h.player,[{item:'poha',quantity:1},{item:'water',quantity:2}]);
    h.state.stock.cafe.water=1;h.tick();h.bringStaff();h.tick();
    const order=h.state.dineInOrders![0];
    expect(order.status).toBe('rejected');expect(order.stockReserved).toBeFalsy();
    expect(h.state.stock.cafe.poha).toBe(pohaStock);expect(h.state.stock.cafe.water).toBe(1);
    expect(h.player.cash).toBe(500);expect(h.player.inventory).toEqual({});
  });

  it('persists every served cart line and consumes only its portions after reload, keeping other inventory',()=>{
    const h=fixture();h.player.inventory={poha:2,water:1,pasta:1};
    h.service.seatPlayer(h.player,h.chair.id);
    h.service.orderAtTable(h.player,[{item:'poha',quantity:3},{item:'water',quantity:2}]);h.serve();
    const orderId=h.state.dineInOrders![0].id;
    expect(h.player.inventory).toMatchObject({poha:5,water:3,pasta:1});
    const simulation=new Simulation(structuredClone(h.state)),p=simulation.state.players[h.player.id];
    const order=simulation.state.dineInOrders!.find(entry=>entry.id===orderId)!;
    expect(order.status).toBe('served');
    expect(order.items).toEqual([{item:'poha',quantity:3},{item:'water',quantity:2}]);
    simulation.command(p.id,{type:'restaurantEat'});
    expect(order.status).toBe('completed');expect(order.eatenAt).toBeDefined();
    expect(p.inventory).toMatchObject({poha:2,water:1,pasta:1});
    expect(p.needs.hunger).toBe(100);expect(p.needs.water).toBe(100);expect(p.cash).toBe(401);
    expect(simulation.command(p.id,{type:'restaurantEat'})).toContain('Wait for');
    expect(p.inventory).toMatchObject({poha:2,water:1,pasta:1});
    expect(simulation.state.ledger.filter(entry=>entry.actor===p.id&&entry.reason==='Meal at Aangan Family Restaurant')).toHaveLength(1);
  });

  it('tracks a secondary drink eaten through Inventory across reload before eating the rest of the cart',()=>{
    const h=fixture();h.player.inventory={poha:2,water:2};
    h.service.seatPlayer(h.player,h.chair.id);
    h.service.orderAtTable(h.player,[{item:'poha',quantity:1},{item:'water',quantity:4}]);h.serve();
    const orderId=h.state.dineInOrders![0].id;
    const simulation=new Simulation(structuredClone(h.state)),p=simulation.state.players[h.player.id];
    expect(p.inventory).toMatchObject({poha:3,water:6});
    expect(simulation.command(p.id,{type:'eat',item:'water'})).not.toContain('No food');
    const partial=simulation.state.dineInOrders!.find(entry=>entry.id===orderId)!;
    expect(partial.status).toBe('served');expect(partial.eatenAt).toBeUndefined();
    expect(p.inventory).toMatchObject({poha:3,water:5});expect(p.needs.water).toBe(75);
    expect(p.needs.hunger).toBe(20);expect(p.cash).toBe(427);

    const restored=new Simulation(structuredClone(simulation.state)),guest=restored.state.players[p.id];
    restored.command(guest.id,{type:'restaurantEat'});
    expect(restored.state.dineInOrders!.find(entry=>entry.id===orderId)).toMatchObject({status:'completed'});
    expect(guest.inventory).toMatchObject({poha:2,water:2});
    expect(guest.needs.hunger).toBe(52);expect(guest.needs.water).toBe(100);expect(guest.cash).toBe(427);
    expect(restored.command(guest.id,{type:'restaurantEat'})).toContain('Wait for');
    expect(guest.inventory).toMatchObject({poha:2,water:2});
    expect(restored.state.ledger.filter(entry=>entry.actor===guest.id&&entry.reason==='Meal at Aangan Family Restaurant')).toHaveLength(1);
  });


  it('eats only the selected served items and keeps the rest on the table/inventory',()=>{
    const h=fixture();h.service.seatPlayer(h.player,h.chair.id);
    h.service.orderAtTable(h.player,[{item:'poha',quantity:2},{item:'water',quantity:2}]);h.serve();
    const order=h.state.dineInOrders![0];
    expect(order.status).toBe('served');
    expect(h.player.inventory).toMatchObject({poha:2,water:2});
    // Invalid selections change nothing.
    for(const bad of [[],[{item:'poha',quantity:3}],[{item:'pizza',quantity:1}],[{item:'poha',quantity:0}],[{item:'poha',quantity:1.5}]]){
      expect(h.service.eatAtTable(h.player,bad)).toMatch(/Select|not on your table/);
      expect(h.player.inventory).toMatchObject({poha:2,water:2});expect(order.status).toBe('served');
    }
    // Eat 1 poha only: needs rise for poha, water stays untouched.
    const hunger=h.player.needs.hunger,water=h.player.needs.water;
    expect(h.service.eatAtTable(h.player,[{item:'poha',quantity:1}])).toContain('Still on your table');
    expect(h.player.inventory).toMatchObject({poha:1,water:2});
    expect(h.player.needs.hunger).toBeGreaterThan(hunger);expect(h.player.needs.water).toBe(water);
    expect(order.status).toBe('served');expect(order.eatenAt).toBeUndefined();
    expect(order.eatenItems).toEqual([{item:'poha',quantity:1}]);
    // Duplicate lines combine; eating the rest completes the order.
    expect(h.service.eatAtTable(h.player,[{item:'poha',quantity:1},{item:'water',quantity:1},{item:'water',quantity:1}])).toBe('Eaten');
    expect(order.status).toBe('completed');expect(order.eatenAt).toBeDefined();
    expect(h.player.inventory).toMatchObject({poha:0,water:0});
  });

  it('selected eat via command leaves unselected portions for later, entire eat finishes',()=>{
    const h=fixture();h.service.seatPlayer(h.player,h.chair.id);
    h.service.orderAtTable(h.player,[{item:'poha',quantity:1},{item:'water',quantity:1}]);h.serve();
    const simulation=new Simulation(structuredClone(h.state)),p=simulation.state.players[h.player.id];
    const order=simulation.state.dineInOrders!.find(entry=>entry.customerId===p.id&&entry.status==='served')!;
    expect(simulation.command(p.id,{type:'restaurantEat',items:[{item:'water',quantity:1}]})).toContain('Still on your table');
    expect(p.inventory).toMatchObject({poha:1,water:0});expect(order.status).toBe('served');
    // Leave keeps the unselected paid portion in Inventory.
    expect(simulation.command(p.id,{type:'restaurantLeave'})).toContain('Inventory');
    expect(p.inventory).toMatchObject({poha:1,water:0});
  });
});
