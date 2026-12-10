import {describe,it,expect} from 'vitest';
import {Simulation} from '../shared/sim';
import {SHOP_ITEMS} from '../shared/world';
import {SHOP_LOCATIONS} from '../shared/restaurant';
import {pinWorkplaceOnDuty} from './helpers/roster';
import {HEIST_GEAR,heistDamageMultiplier,heistNightLootMultiplier} from '../shared/gang-apps';
const GUN_GEAR=['pistol','revolver','shotgun','rifle','smg','ammo','riot_shield','kevlar_vest','smoke_grenade','night_goggles'] as const;
describe('gun shop',()=>{
 it('sells every gun and gear item at the gun shop and credits revenue',()=>{
  // Buyer at the service counter (playerhome spawn is now in the apartment block).
  const s=new Simulation(); const p=s.addPlayer('p1','Buyer','male'); p.zone='gunshop'; p.x=6; p.y=12; p.cash=1000000; s.state.minutes=600; s.state.eventsEnabled=false; pinWorkplaceOnDuty(s.state,'gunshop'); for(const n of Object.values(s.state.npcs)) if(n.workplace==='gunshop') n.zone='gunshop';
  let expected=0; const cashBefore=s.state.stock.gunshop.cash||0;
  for(const item of GUN_GEAR){ expect(SHOP_LOCATIONS[item]).toContain('gunshop'); const stock=s.state.stock.gunshop[item]; expect(stock).toBeGreaterThan(0); expect(s.command('p1',{type:'buy',item,quantity:1})).toMatch(/Bought/); expect(p.inventory[item]).toBe(1); expect(s.state.stock.gunshop[item]).toBe(stock-1); expected+=SHOP_ITEMS[item].price; }
  const revenue=Object.entries(s.state.businessRevenue).filter(([k])=>k.endsWith(':gunshop')).reduce((a,[,v])=>a+(v as number),0);
  expect(revenue).toBe(expected); expect(s.state.stock.gunshop.cash).toBe(cashBefore+expected);
 });
 it('heist gear has effects: armour, smoke escape and night loot',()=>{
  for(const g of HEIST_GEAR) expect(g.shop||'').toBe('gunshop');
  expect(heistDamageMultiplier({})).toBe(1); expect(heistDamageMultiplier({kevlar_vest:1})).toBeCloseTo(0.6); expect(heistDamageMultiplier({riot_shield:1})).toBeCloseTo(0.75); expect(heistDamageMultiplier({kevlar_vest:1,riot_shield:1})).toBeCloseTo(0.45);
  expect(heistNightLootMultiplier({night_goggles:1},1200)).toBe(1.25); expect(heistNightLootMultiplier({night_goggles:1},600)).toBe(1);
  const s=new Simulation(); const p=s.addPlayer('p1','Robber','male'); p.zone='bank'; p.cash=1000; p.inventory.smoke_grenade=1; p.inventory.night_goggles=1; s.state.minutes=1200; s.state.eventsEnabled=false; s.state.stock.bank.cash=5000;
  const officer=Object.values(s.state.npcs).find(n=>/police|officer/i.test(n.role||'')) as any; expect(officer).toBeTruthy(); officer.zone='bank'; officer.x=p.x; officer.y=p.y;
  const wanted=p.wanted||0; const result=s.command('p1',{type:'crime',kind:'robbery'});
  expect(result).toMatch(/stole/i); expect(p.cash).toBe(1625); expect(p.inventory.smoke_grenade).toBe(0); expect(p.wanted||0).toBe(wanted);
 });
});
