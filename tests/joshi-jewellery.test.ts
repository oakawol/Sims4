import { describe,it,expect } from 'vitest';
import { SHOP_LOCATIONS } from '../shared/restaurant';
import { SHOP_ITEMS, building, createState } from '../shared/world';
import { JEWELLERY_IDS, JEWELLERY_ITEMS } from '../shared/jewellery';
import { Simulation, restockShop } from '../shared/sim';

describe('Joshi Jewellery & Craft Market',()=>{
 it('sells jewellery only at Joshi, no food there',()=>{
   for(const id of JEWELLERY_IDS){expect(SHOP_LOCATIONS[id]).toEqual(['poha']);expect(SHOP_ITEMS[id].price).toBe(JEWELLERY_ITEMS[id].price);}
   for(const food of ['poha','jalebi','chai','thali','coffee'])expect(SHOP_LOCATIONS[food]).toEqual(['cafe']);
   expect(building('poha')?.name).toContain('Jewellery');
 });
 it('has jeweller NPC and stock, restock tops up jewellery',()=>{
   const s=createState();const kushal=s.npcs.kushal;
   expect(kushal.job).toBe('Jeweller');expect(kushal.workplace).toBe('poha');
   expect(s.stock.poha.wedding_ring).toBeGreaterThan(0);
   const stock={cash:100000,wedding_ring:0,gold_ring:0,necklace:0,earrings:0,bangles:0,bracelet:0,mangalsutra:0,craft:0};
   restockShop('poha',stock);expect(stock.wedding_ring).toBeGreaterThan(0);expect(stock.necklace).toBeGreaterThan(0);
 });
 it('gift raises affection and transfers item',()=>{
   const sim=new Simulation();const p=sim.addPlayer('p1','Tester','male');
   const npc=Object.values(sim.state.npcs)[0];p.zone=npc.zone='town';p.x=npc.x;p.y=npc.y;
   npc.relationships[p.id]={trust:80,affection:60,attraction:40,status:'friend',memories:[]};p.inventory.necklace=1;const before=npc.relationships[p.id]?.affection??5;
   const out=sim.command(p.id,{type:'giveGift',targetId:npc.id,item:'necklace'});
   expect(out).toContain('affection');expect(p.inventory.necklace).toBe(0);expect(npc.inventory.necklace).toBe(1);
   expect(npc.relationships[p.id].affection).toBeGreaterThan(before);
 });
 it('proposal auto-buys ring at Joshi only',()=>{
   const sim=new Simulation();const p=sim.addPlayer('p1','Tester','male');
   const npc=Object.values(sim.state.npcs).find(n=>n.gender==='female'&&!n.marriedTo&&!n.gangResident)!;
   sim.state.minutes=5*1440+960;sim.state.eventsEnabled=false;
   for(const a of [p,npc])Object.assign(a,{age:26,x:10,y:15,activity:'Relaxing',shift:undefined,workplace:'',job:'Unemployed',vehicle:undefined,taxiRideId:undefined,urgentNeed:undefined,taskUntil:undefined,jailUntil:0,hospitalUntil:0,online:true});
   delete npc.householdId;delete p.householdId;
   // make eligible partner
   npc.relationships[p.id]={trust:90,affection:90,attraction:80,status:'dating',memories:[]};
   p.relationships[npc.id]={trust:90,affection:90,attraction:80,status:'dating',memories:[]};
   p.cash=10000;p.zone=npc.zone='grocer';
   expect(sim.command(p.id,{type:'proposeMarriage',targetId:npc.id})).toContain('Joshi Jewellery');
   p.zone=npc.zone='poha';const out=sim.command(p.id,{type:'proposeMarriage',targetId:npc.id});
   expect(out).not.toContain('Pehle wedding ring');expect(p.cash).toBeLessThan(10000);
 });
});
