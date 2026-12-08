import { expect, it } from 'vitest';
import { createState } from '../shared/world';
import { alcoholLevel, DRINKS, drinkInventoryKey, NightlifeService, venueOpen, type NightlifeHooks } from '../shared/nightlife';
import type { Actor, WorldState } from '../shared/types';

it('keeps staffed bar purchases, alcohol decay, blackout and saved outings authoritative', () => {
  let state = createState(); state.minutes = 1100;
  const buyer = structuredClone(state.npcs.rahul);
  Object.assign(buyer, {id:'nightlife-player',online:true,job:'Unemployed',workplace:'',zone:'bar',x:5,y:6,cash:2500,inventory:{}});
  state.players[buyer.id] = buyer;
  const bartender = state.npcs.ajay;
  Object.assign(bartender,{job:'Bartender',workplace:'bar',zone:'bar',jailUntil:0,hospitalUntil:0});
  let blackouts = 0;
  const makeService = (): NightlifeService => {
    const hooks: NightlifeHooks = {
      goal(actor,zone,point,activity){Object.assign(actor,{zone,...point,activity});},stop(){},say(){},
      transaction(actor,amount,reason){actor.cash += amount;state.ledger.push({actor:actor.id,amount,reason,at:state.minutes});},
      props:zone => state.furniture[zone] || [],activeShift:actor => actor.job === 'Bartender',restWindow:()=>false,
      blackout(actor){blackouts++;actor.hospitalUntil=state.minutes+120;},
    };
    return new NightlifeService(state,hooks);
  };
  let service = makeService();
  expect(venueOpen('pub',1500)).toBe(true); expect(venueOpen('nightclub',1650)).toBe(true); expect(venueOpen('bar',1450)).toBe(false);
  expect(service.command(buyer,{type:'buyDrink',item:'beer',quantity:1})).toContain('Bought');
  expect(buyer.cash).toBe(2500-DRINKS.beer.price); expect(buyer.inventory[drinkInventoryKey('beer')]).toBe(1);
  expect(service.command(buyer,{type:'buyDrink',item:'wine',quantity:1.5})).toContain('one and five');
  bartender.zone = bartender.home;
  expect(service.command(buyer,{type:'buyDrink',item:'wine'})).toContain('bartender');
  bartender.zone='bar';
  expect(service.command(buyer,{type:'drink',item:'beer'})).toContain('finished'); expect(alcoholLevel(buyer,state.minutes)).toBe(18);
  buyer.inventory[drinkInventoryKey('water')]=1;
  service.command(buyer,{type:'drink',item:'water'}); expect(alcoholLevel(buyer,state.minutes)).toBe(18);
  buyer.inventory[drinkInventoryKey('spirits')]=3;
  service.command(buyer,{type:'drink',item:'spirits'});service.command(buyer,{type:'drink',item:'spirits'});
  expect(alcoholLevel(buyer,state.minutes)).toBe(82);
  expect(service.command(buyer,{type:'buyDrink',item:'beer'})).toContain('refuses');
  service.command(buyer,{type:'drink',item:'spirits'}); expect(blackouts).toBe(1);
  const cash = buyer.cash, stock = state.stock.bar[drinkInventoryKey('beer')];
  buyer.leisure={venueId:'bar',night:0,startedAt:1090,leaveAt:1190,nextDrinkAt:1150,drinks:1};
  state=JSON.parse(JSON.stringify(state)) as WorldState; service=makeService();
  const restored=state.players[buyer.id];
  expect(restored.leisure?.drinks).toBe(1);expect(restored.intoxication?.level).toBe(100);
  expect(restored.cash).toBe(cash);expect(state.stock.bar[drinkInventoryKey('beer')]).toBe(stock);
  state.minutes+=60;service.tick(60);expect(alcoholLevel(restored,state.minutes)).toBe(88);expect(blackouts).toBe(1);
  restored.online=false;state.minutes+=60;service.tick(60);expect(alcoholLevel(restored,state.minutes)).toBe(88);
  restored.online=true;state.minutes+=440;service.tick(440);expect(alcoholLevel(restored,state.minutes)).toBe(0);
  expect(restored.intoxication?.hangoverUntil).toBeGreaterThan(state.minutes);
});
