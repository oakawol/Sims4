import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building, createState, freshNeeds, SHOP_ITEMS } from '../shared/world';
import { FOOD_MENU } from '../shared/restaurant';
import { standAt } from '../shared/pathfinding';

function hydrationTown() {
  const sim=new Simulation(),player=sim.addPlayer('hydration-player','Thirsty visitor','female');
  sim.state.eventsEnabled=false;sim.state.minutes=660;
  for(const npc of Object.values(sim.state.npcs))npc.lastMeal=999;
  return {sim,player};
}

describe('persistent water need and carried drinks',()=>{
  it('adds water to old saved needs without resetting established needs or inventory',()=>{
    const {sim,player}=hydrationTown();
    Object.assign(player.needs,{hunger:41,energy:59,hygiene:63,health:78,social:28});
    player.inventory={water:2,coffee:1,poha:3};
    const old=JSON.parse(JSON.stringify(sim.state));
    delete old.players[player.id].needs.water;delete old.npcs.rahul.needs.water;
    const playerNeeds={...old.players[player.id].needs},npcNeeds={...old.npcs.rahul.needs};
    const restored=new Simulation(old);
    expect(freshNeeds().water).toBe(85);
    expect(restored.state.players[player.id].needs).toEqual({...playerNeeds,water:85});
    expect(restored.state.npcs.rahul.needs).toEqual({...npcNeeds,water:85});
    expect(restored.state.players[player.id].inventory).toEqual({water:2,coffee:1,poha:3});
  });

  it('keeps existing water values and does not resurrect missing drink stock on reload',()=>{
    const {sim,player}=hydrationTown();player.needs.water=37;
    const old=JSON.parse(JSON.stringify(sim.state));
    for(const id of ['water','nimbupani','lassi'])delete old.stock.cafe[id];
    old.stock.cafe.chai=0;
    const restored=new Simulation(old),fresh=createState();
    expect(restored.state.players[player.id].needs.water).toBe(37);
    for(const id of ['water','nimbupani','lassi']){
      expect(FOOD_MENU.find(item=>item.id===id)?.category).toBe('Drinks');
      // Missing stock migrates to 0 (b9cd1c5): reload must not resurrect sold-out stock.
      expect(restored.state.stock.cafe[id],id+' legacy stock').toBe(0);
      expect(fresh.stock.cafe[id],id+' new stock').toBeGreaterThan(0);
    }
    expect(restored.state.stock.cafe.chai).toBe(0);
  });

  it.each(['water','nimbupani','lassi','chai','coffee'])('drinks one carried %s and restores its listed water amount',id=>{
    const {sim,player}=hydrationTown(),drink=FOOD_MENU.find(item=>item.id===id)!;
    player.needs.water=10;player.needs.hunger=40;player.inventory={[id]:2};
    const cash=player.cash;
    expect(sim.command(player.id,{type:'eat',item:id})).toMatch(/drink|water|thirst/i);
    expect(player.needs.water).toBe(10+drink.water!);
    expect(player.needs.hunger).toBe(40+drink.hunger);
    expect(player.inventory[id]).toBe(1);expect(player.cash).toBe(cash);
    expect(player.activity).toMatch(/^Drinking /);
    expect((SHOP_ITEMS as Record<string,{water?:number}>)[id].water).toBe(drink.water);
  });

  it('caps hydration at 100 while a plain water bottle adds no hunger',()=>{
    const {sim,player}=hydrationTown();
    player.needs.water=92;player.needs.hunger=31;player.inventory={water:1};
    sim.command(player.id,{type:'eat',item:'water'});
    expect(player.needs.water).toBe(100);expect(player.needs.hunger).toBe(31);expect(player.inventory.water).toBe(0);
    const needs=structuredClone(player.needs);
    expect(sim.command(player.id,{type:'eat',item:'water'})).toMatch(/no |inventory/i);
    expect(player.needs).toEqual(needs);expect(player.inventory.water).toBe(0);
  });

  it('rejects an unavailable drink without inventing portions or changing needs',()=>{
    const {sim,player}=hydrationTown();player.needs.water=12;player.inventory={poha:1};
    const needs=structuredClone(player.needs),inventory={...player.inventory};
    expect(sim.command(player.id,{type:'eat',item:'lassi'})).toMatch(/no |inventory/i);
    expect(player.needs).toEqual(needs);expect(player.inventory).toEqual(inventory);
  });

  it('decays water on the shared clock and more slowly during actual sleep',()=>{
    const awake=hydrationTown(),asleep=hydrationTown();
    awake.player.needs.water=85;asleep.player.needs.water=85;asleep.player.activity='Sleeping';
    awake.sim.tick(20);asleep.sim.tick(20);
    // Slower drain (ef2d187): awake 0.05/min, sleeping 0.02/min over 20 min.
    expect(awake.player.needs.water).toBeCloseTo(84,6);
    expect(asleep.player.needs.water).toBeCloseTo(84.6,6);
    expect(awake.sim.state.minutes).toBe(680);expect(asleep.sim.state.minutes).toBe(680);
  });

  it('does not consume or decay water while paused or while the player is disconnected',()=>{
    const {sim,player}=hydrationTown();player.needs.water=40;player.inventory={water:2};
    sim.command(player.id,{type:'time',speed:0});sim.tick(20);
    expect(sim.command(player.id,{type:'eat',item:'water'})).toMatch(/paused/i);
    expect(player.needs.water).toBe(40);expect(player.inventory.water).toBe(2);
    sim.command(player.id,{type:'time',speed:1});sim.addPlayer('observer','Observer','male');sim.setOnline(player.id,false);
    const before=sim.state.minutes;sim.tick(20);
    expect(sim.state.minutes).toBe(before+20);
    expect(sim.command(player.id,{type:'eat',item:'water'})).toMatch(/join|reconnect/i);
    expect(player.needs.water).toBe(40);expect(player.inventory.water).toBe(2);
  });

  it('persists a consumed bottle and restored water without adding another portion on reload',()=>{
    const {sim,player}=hydrationTown();player.needs.water=20;player.inventory={water:2};
    sim.command(player.id,{type:'eat',item:'water'});
    let restored=new Simulation(JSON.parse(JSON.stringify(sim.state)));
    restored=new Simulation(JSON.parse(JSON.stringify(restored.state)));
    const saved=restored.state.players[player.id];
    expect(saved.needs.water).toBe(75);expect(saved.inventory.water).toBe(1);
    expect(saved.activity).toMatch(/^Drinking /);
  });

  it('lets residents drink their own carried water without automatically refilling the player',()=>{
    const {sim,player}=hydrationTown(),resident=sim.state.npcs.rahul;
    resident.needs.water=10;resident.inventory.water=1;
    Object.assign(resident,{zone:'town',x:70,y:27,activity:'Walking'});
    player.needs.water=40;player.inventory={};
    sim.tick(3);
    expect(resident.inventory.water).toBe(0);expect(resident.needs.water).toBeGreaterThan(40);
    expect(player.needs.water).toBeCloseTo(39.85,6);expect(player.inventory.water||0).toBe(0);
  });

  it('stops a barista work commute while drinking, then replans the commute after hydrating',()=>{
    const {sim}=hydrationTown(),barista=sim.state.npcs.kabir;
    sim.state.minutes=900;
    for(const npc of Object.values(sim.state.npcs))npc.lastMeal=999;
    Object.assign(barista,{zone:'town',x:65,y:45,activity:'Walking',inventory:{water:1},needs:{...barista.needs,water:85}});
    sim.tick(2.2);
    expect(barista.targetZone).toBe('cafe');
    expect(barista.activity).toContain('Preparing coffee orders');

    barista.needs.water=29;
    const oldGoalPosition={x:barista.x,y:barista.y};
    sim.tick(2);
    expect(barista.inventory.water).toBe(0);
    expect(barista.needs.water).toBeGreaterThan(80);
    expect(barista.activity).toBe('Drinking Water bottle');
    expect(barista.targetZone).toBeUndefined();
    const stoppedPosition={x:barista.x,y:barista.y};
    expect(Math.hypot(stoppedPosition.x-oldGoalPosition.x,stoppedPosition.y-oldGoalPosition.y)).toBeGreaterThan(0);
    sim.tick(.5);
    expect(barista.x).toBeCloseTo(stoppedPosition.x,5);
    expect(barista.y).toBeCloseTo(stoppedPosition.y,5);

    sim.tick(2);
    expect(barista.targetZone).toBe('cafe');
    expect(barista.activity).toContain('Preparing coffee orders');
  });

  it('lets a thirsty resident use their household sink while player water remains an explicit action',()=>{
    const {sim,player}=hydrationTown(),resident=sim.state.npcs.rahul;
    const home=building(resident.home)!,props=sim.state.furniture[home.id],sink=props.find(prop=>prop.kind==='sink')!;
    const point=standAt(home.id,{x:sink.x+(sink.w||1)/2,y:sink.y+(sink.h||1)+.7},props);
    Object.assign(resident,{zone:home.id,...point,activity:'Relaxing at home'});
    resident.needs.water=10;resident.inventory={groceries:5};
    player.needs.water=40;player.inventory={};
    sim.tick(20);
    expect(resident.needs.water).toBeGreaterThan(40);
    expect(player.needs.water).toBeCloseTo(39,6);
  });

  it('keeps water above zero and makes prolonged dehydration damage health',()=>{
    const {sim,player}=hydrationTown();Object.assign(player.needs,{water:0,hunger:100,energy:100,hygiene:100,health:100});
    sim.tick(10);
    expect(player.needs.water).toBe(0);expect(player.needs.health).toBeLessThan(100);expect(player.hospitalUntil).toBe(0);
  });
});
