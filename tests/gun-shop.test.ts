import {describe,it,expect} from 'vitest';
import {Simulation} from '../shared/sim';
import {SHOP_ITEMS} from '../shared/world';
import {SHOP_LOCATIONS} from '../shared/restaurant';
import {pinWorkplaceOnDuty} from './helpers/roster';
const GUN_GEAR=['pistol','revolver','shotgun','rifle','smg','ammo'] as const;
describe('gun shop',()=>{
 it('sells every gun and gear item at the gun shop and credits revenue',()=>{
  const s=new Simulation(); const p=s.addPlayer('p1','Buyer','male'); p.zone='gunshop'; p.cash=1000000; s.state.minutes=600; s.state.eventsEnabled=false; pinWorkplaceOnDuty(s.state,'gunshop'); for(const n of Object.values(s.state.npcs)) if(n.workplace==='gunshop') n.zone='gunshop';
  let expected=0; const cashBefore=s.state.stock.gunshop.cash||0;
  for(const item of GUN_GEAR){ expect(SHOP_LOCATIONS[item]).toContain('gunshop'); const stock=s.state.stock.gunshop[item]; expect(stock).toBeGreaterThan(0); expect(s.command('p1',{type:'buy',item,quantity:1})).toMatch(/Bought/); expect(p.inventory[item]).toBe(1); expect(s.state.stock.gunshop[item]).toBe(stock-1); expected+=SHOP_ITEMS[item].price; }
  const revenue=Object.entries(s.state.businessRevenue).filter(([k])=>k.endsWith(':gunshop')).reduce((a,[,v])=>a+(v as number),0);
  expect(revenue).toBe(expected); expect(s.state.stock.gunshop.cash).toBe(cashBefore+expected);
 });
});
