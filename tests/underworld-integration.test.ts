import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { building, createState, ensureUnderworldFixtures, TOWN } from '../shared/world';
import { findPath, isOpen, lineOfSight, standAt } from '../shared/pathfinding';
import { canReachLoot, FENCE_POINT, LOOT_ITEMS, nightId, nightLockState, SECRET_ENTRANCE } from '../shared/underworld';

function town(minutes=1330) {
  const sim=new Simulation();sim.addPlayer('p','Night visitor','female');
  sim.state.minutes=minutes;sim.state.eventsEnabled=false;sim.state.npcs={};
  return {sim,p:sim.state.players.p};
}

describe('night locks, secret shop and carried items through simulation commands',()=>{
  it('searches the stash beside an occupied bed without tracing through the bedroom partition',()=>{
    const {sim,p}=town(),zone='home_shop',props=sim.state.furniture[zone],cache=props.find(prop=>prop.kind==='loot')!;
    Object.assign(p,{zone,x:4.5,y:7.4});
    sim.state.underworld!.opened[zone]={night:nightId(sim.state.minutes),by:[p.id]};
    const resident=structuredClone(p);Object.assign(resident,{id:'sleeper',home:zone,activity:'Sleeping',sleepBedId:`${zone}:bed1`});
    sim.state.npcs[resident.id]=resident;
    expect(isOpen(zone,p.x,p.y,props)).toBe(true);
    const oldApproach=standAt(zone,{x:cache.x+(cache.w||1)/2,y:cache.y+(cache.h||1)+.4},props);
    // standAt now resolves the south-of-cache point (inside the bedroom
    // partition's collision band) to the clear north side of the stash,
    // the same side the player is on, so sight to it is not traced
    // through the partition.
    expect(oldApproach.y).toBeLessThan(8);
    expect(lineOfSight(zone,p,oldApproach,props)).toBe(true);
    expect(canReachLoot(p,cache,props)).toBe(true);
    expect(sim.command(p.id,{type:'searchLoot',propId:cache.id})).toMatch(/^Found /);
    expect(Object.keys(LOOT_ITEMS).reduce((total,item)=>total+(p.inventory[item]||0),0)).toBe(1);
    expect(resident.activity).toBe('Sleeping');expect(p.activity).not.toBe('Sleeping');
  });

  it('still blocks searching through a real wall and leaves the stash untouched',()=>{
    const {sim,p}=town(),zone='home_shop',props=sim.state.furniture[zone],cache=props.find(prop=>prop.kind==='loot')!;
    Object.assign(p,{zone,x:3,y:9});
    sim.state.underworld!.opened[zone]={night:nightId(sim.state.minutes),by:[p.id]};
    expect(isOpen(zone,p.x,p.y,props)).toBe(true);
    expect(canReachLoot(p,cache,props)).toBe(false);
    expect(sim.command(p.id,{type:'searchLoot',propId:cache.id})).toContain('Move around the furniture');
    expect(Object.keys(LOOT_ITEMS).some(item=>p.inventory[item]>0)).toBe(false);
    expect(sim.state.underworld!.loot[zone]).toBeUndefined();
    Object.assign(p,{x:4.5,y:7.4});
    expect(sim.command(p.id,{type:'interact',propId:cache.id})).toMatch(/^Found /);
  });

  it('locks entry at night, opens after a physical attempt, shares scarce loot and sells only at the secret counter',()=>{
    const {sim,p}=town(),place=building('grocer')!;
    Object.assign(p,{zone:'town',...place.door,inventory:{lockpick:1}});
    expect(sim.command(p.id,{type:'enter',buildingId:place.id})).toContain('locked');
    expect(sim.command(p.id,{type:'breakIn',buildingId:place.id,tool:'lockpick'})).toContain('12 game minutes');
    expect(p.inventory.lockpick).toBe(0);sim.tick(6);
    expect(nightLockState(sim.state,place.id,p).locked).toBe(true);
    const restored=new Simulation(JSON.parse(JSON.stringify(sim.state)));restored.state.npcs={};
    const player=restored.state.players.p;restored.tick(7);
    expect(nightLockState(restored.state,place.id,player).broken).toBe(true);
    expect(restored.state.incidents.some(incident=>incident.kind==='crime')).toBe(false);
    expect(player.crimeMemory).toEqual([expect.objectContaining({kind:expect.stringContaining('burglary'),identified:false,witnessIds:[]})]);
    expect(restored.command(player.id,{type:'enter',buildingId:place.id})).toContain('Entered');
    expect(restored.command(player.id,{type:'searchLoot'})).toContain('Move beside');
    const cache=restored.state.furniture[place.id].find(prop=>prop.kind==='loot')!;
    Object.assign(player,{x:cache.x,y:cache.y+1});
    for(let i=0;i<4;i++)restored.command(player.id,{type:'searchLoot',propId:cache.id});
    const loot=Object.keys(LOOT_ITEMS).filter(item=>player.inventory[item]>0),total=loot.reduce((n,item)=>n+player.inventory[item],0);
    expect(total).toBeGreaterThanOrEqual(1);expect(total).toBeLessThanOrEqual(2);
    expect(restored.command(player.id,{type:'searchLoot',propId:cache.id})).toContain('empty');
    expect(restored.command(player.id,{type:'crime',kind:'shop'})).toContain('empty');
    const item=loot[0],cash=player.cash;
    expect(restored.command(player.id,{type:'underworldSell',item,quantity:1})).toContain('secret');
    expect(player.cash).toBe(cash);
    Object.assign(player,{zone:'town',...SECRET_ENTRANCE});
    expect(restored.command(player.id,{type:'underworldGate',action:'enter'})).toContain('secret gate');
    expect(player).toMatchObject({zone:'tailor',underworldAccess:true,...FENCE_POINT});
    expect(restored.command(player.id,{type:'underworldSell',item,quantity:1})).toContain('Sold');
    expect(player.cash).toBe(cash+LOOT_ITEMS[item].sellPrice);
    expect(restored.command(player.id,{type:'exit'})).toContain('alley');
    expect(player).toMatchObject({zone:'town',...SECRET_ENTRANCE});expect(player.underworldAccess).toBeUndefined();
  });

  it('cancels lock picking on movement or disconnect and keeps home access and free exits at night',()=>{
    const {sim,p}=town(),place=building('office')!;
    Object.assign(p,{zone:'town',...place.door,inventory:{lockpick:2}});
    sim.command(p.id,{type:'breakIn',buildingId:place.id});
    sim.command(p.id,{type:'move',dx:1,dy:0});expect(sim.state.underworld!.attempts.p).toBeUndefined();
    sim.command(p.id,{type:'breakIn',buildingId:place.id});
    sim.setOnline(p.id,false);expect(sim.state.underworld!.attempts.p).toBeUndefined();sim.setOnline(p.id,true);
    expect(p.inventory.lockpick).toBe(0);
    Object.assign(p,{zone:'town',...building(p.home)!.door});
    expect(sim.command(p.id,{type:'enter',buildingId:p.home})).toContain('Entered');
    expect(sim.command(p.id,{type:'exit'})).toContain('Outside');
    sim.state.minutes=360;Object.assign(p,place.door);
    expect(sim.command(p.id,{type:'enter',buildingId:place.id})).toContain('Entered');
    sim.state.minutes=1330;Object.assign(p,place.interior.spawn);
    expect(sim.command(p.id,{type:'exit'})).toContain('Outside');
  });

  it('delivers tools outside by a temporary visitor, then removes the visitor without adding a resident',()=>{
    const {sim,p}=town(500),cash=p.cash,count=Object.keys(sim.state.npcs).length;
    expect(sim.command(p.id,{type:'underworldOrder',item:'lockpick',quantity:1})).toContain('placed');
    expect(p.inventory.lockpick||0).toBe(0);expect(p.cash).toBeLessThan(cash);
    const order=sim.state.underworld!.deliveries[0];expect(order.courier).toBeTruthy();
    sim.tick(20);expect(p.inventory.lockpick||0).toBe(0); // Waiting inside cannot complete a handoff.
    sim.command(p.id,{type:'exit'});sim.tick(3);
    expect(p.inventory.lockpick).toBe(1);expect(order.deliveredAt).toBeDefined();
    const restored=new Simulation(JSON.parse(JSON.stringify(sim.state)));restored.state.npcs={};restored.tick(30);
    expect(restored.state.players.p.inventory.lockpick).toBe(1);
    expect(restored.state.underworld!.deliveries[0].courier).toBeUndefined();
    expect(restored.state.underworld!.deliveries[0].status).toBe('delivered');
    expect(Object.keys(sim.state.npcs)).toHaveLength(count);
    expect(restored.state.ledger.filter(row=>row.actor===p.id&&row.reason.startsWith('Underworld order:'))).toHaveLength(1);
  });

  it('eats only carried human food, uses medicine and feeds a nearby owned dog from inventory actions',()=>{
    const {sim,p}=town(500);p.inventory={poha:2,medicine:1,petfood:2};p.needs.hunger=20;p.needs.health=50;
    expect(sim.command(p.id,{type:'eat',item:'poha'})).toContain('Meal eaten');expect(p.inventory.poha).toBe(1);expect(p.needs.hunger).toBe(52);
    expect(sim.command(p.id,{type:'eat',item:'petfood'})).toContain('not food');expect(p.inventory.petfood).toBe(2);
    expect(sim.command(p.id,{type:'useItem',item:'medicine'})).toContain('Used one');expect(p.needs.health).toBe(75);expect(p.inventory.medicine).toBe(0);
    const dog=sim.state.animals[0];Object.assign(dog,{owner:p.id,zone:p.zone,x:p.x+1,y:p.y,hunger:20});
    expect(sim.command(p.id,{type:'pet',animalId:dog.id})).toContain('enjoyed');expect(dog.hunger).toBe(100);expect(p.inventory.petfood).toBe(1);
    sim.state.speed=0;sim.command(p.id,{type:'eat',item:'poha'});expect(p.inventory.poha).toBe(1);
  });
});

describe('additive underworld rooms and reachable stashes',()=>{
  it('keeps existing decorations and adds fixtures exactly once to an old save',()=>{
    const state=createState();
    for(const props of Object.values(state.furniture))for(let i=props.length-1;i>=0;i--)if(props[i].id.includes(':underworld-'))props.splice(i,1);
    const bought={id:'my-chair',kind:'chair',name:'My chair',x:8,y:8,rotation:90};state.furniture.tailor.push(bought);
    expect(ensureUnderworldFixtures(state)).toBe(true);expect(state.furniture.tailor).toContainEqual(bought);
    const after=JSON.stringify(state.furniture);expect(ensureUnderworldFixtures(state)).toBe(false);expect(JSON.stringify(state.furniture)).toBe(after);
  });
  it('places each stash on reachable floor and keeps the dealer inaccessible from the public storefront',()=>{
    const state=createState();
    for(const place of TOWN.buildings.filter(place=>place.id!=='playerhome')) {
      const props=state.furniture[place.id],cache=props.find(prop=>prop.kind==='loot')!,point={x:cache.x+.3,y:cache.y+.3};
      expect(cache,place.id).toBeTruthy();expect(isOpen(place.id,point.x,point.y,props),place.id).toBe(true);
      expect(findPath(place.id,place.interior.spawn,point,props).length,place.id).toBeGreaterThan(0);
    }
    expect(isOpen('tailor',FENCE_POINT.x,FENCE_POINT.y,state.furniture.tailor)).toBe(true);
    expect(findPath('tailor',building('tailor')!.interior.spawn,FENCE_POINT,state.furniture.tailor)).toEqual([]);
    expect(findPath('town',building('tailor')!.door,SECRET_ENTRANCE).length).toBeGreaterThan(0);
  });
});
