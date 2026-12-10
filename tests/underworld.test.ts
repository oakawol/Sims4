import { describe, expect, it } from 'vitest';
import type { Actor, WorldState } from '../shared/types';
import { building, createState } from '../shared/world';
import { isOpen } from '../shared/pathfinding';
import { FENCE_POINT, LOOT_ITEMS, SECRET_ENTRANCE, UnderworldService, UNDERWORLD_ITEMS, isNight, nightId, nightLockState } from '../shared/underworld';

function fixture(saved?: WorldState) {
  const state = saved || createState();
  if(!saved) {
    state.minutes=23*60;state.eventsEnabled=false;
    state.players.p={...structuredClone(state.npcs.rahul),id:'p',name:'Night visitor',home:'playerhome',workplace:'',zone:'town',...building('grocer')!.door,cash:1000,inventory:{lockpick:3,crowbar:2},online:true};
  }
  const alerts:string[]=[],notices:string[]=[],stopped:string[]=[];
  const service=new UnderworldService(state,{
    transaction:(actor,amount,reason)=>{actor.cash+=amount;state.ledger.push({at:state.minutes,actor:actor.id,amount,reason});},
    alert:(actor,id)=>{alerts.push(`${actor.id}:${id}`);return undefined;},say:(_id,text)=>notices.push(text),stop:id=>stopped.push(id),
  });
  const tick=(minutes=1)=>{state.minutes+=minutes;service.tick(minutes);};
  return {state,service,player:state.players.p,alerts,notices,stopped,tick};
}
function openGrocer(h:ReturnType<typeof fixture>) {
  expect(h.service.command(h.player,{type:'breakIn',buildingId:'grocer',tool:'lockpick'})).toContain('Stay at the door');
  h.tick(12);expect(nightLockState(h.state,'grocer',h.player).broken).toBe(true);
}

describe('night locks and persistent burglary',()=>{
  it('locks every building overnight, keeps owner/staff keys, and uses the same night across midnight',()=>{
    const h=fixture();
    expect(isNight(1319)).toBe(false);expect(isNight(1320)).toBe(true);expect(isNight(359)).toBe(true);expect(isNight(360)).toBe(false);
    expect(nightId(1439)).toBe(nightId(1441));
    // Intentional hours: restaurant (cafe) serves until midnight and
    // bar/pub/nightclub keep nightlife hours; everything else locks at 22:00.
    const lateOpen=['cafe','bar','pub','nightclub'];
    for(const id of Object.keys(h.state.furniture))expect(nightLockState(h.state,id).locked,id).toBe(!lateOpen.includes(id));
    h.state.minutes=30; // 00:30: cafe and bar closed, pub/nightclub still open
    for(const id of Object.keys(h.state.furniture))expect(nightLockState(h.state,id).locked,id).toBe(!['pub','nightclub'].includes(id));
    h.state.minutes=4*60; // 04:00: every building locked
    for(const id of Object.keys(h.state.furniture))expect(nightLockState(h.state,id).locked,id).toBe(true);
    h.state.minutes=23*60;
    expect(h.service.entryDenied(h.player,'grocer')).toContain('locked');
    expect(h.service.entryDenied(h.player,h.player.home)).toBeUndefined();
    h.player.workplace='hospital';expect(h.service.entryDenied(h.player,'hospital')).toBeUndefined();
    h.state.businesses={cafe:{ownerId:h.player.id,purchasedAt:0,price:1}};expect(h.service.entryDenied(h.player,'cafe')).toBeUndefined();
    h.state.minutes=8*60;expect(h.service.entryDenied(h.player,'grocer')).toBeUndefined();
  });
  it('requires an actual locked entrance and tool, reserves one tool once, and does not teleport the player',()=>{
    const h=fixture(),inventory=h.player.inventory.lockpick,energy=h.player.needs.energy;
    expect(h.service.command(h.player,{type:'breakIn',buildingId:'office'})).toContain('Stand beside');
    expect(h.service.command(h.player,{type:'breakIn',buildingId:'grocer',tool:'nonsense'})).toContain('Carry');
    expect(h.player.inventory.lockpick).toBe(inventory);
    expect(h.service.command(h.player,{type:'breakIn',buildingId:'grocer',tool:'lockpick'})).toContain('12 game minutes');
    expect(h.service.command(h.player,{type:'breakIn',buildingId:'grocer',tool:'lockpick'})).toContain('already in progress');
    expect(h.player.inventory.lockpick).toBe(inventory-1);expect(h.player.needs.energy).toBeLessThan(energy);
    h.tick(11);expect(h.service.entryDenied(h.player,'grocer')).toContain('locked');
    h.tick();expect(h.service.entryDenied(h.player,'grocer')).toBeUndefined();expect(h.player.zone).toBe('town');
    expect(h.alerts).toEqual(['p:grocer']);expect(h.notices.join(' ')).toContain('open until 06:00');
    expect(h.service.command(h.player,{type:'breakIn',buildingId:'grocer'})).toContain('already open');
  });
  it('cancels when moving, disconnecting or entering custody and never restores the used tool',()=>{
    for(const action of ['move','offline','jail'] as const){
      const h=fixture();h.service.command(h.player,{type:'breakIn',buildingId:'grocer',tool:'lockpick'});
      if(action==='move')h.player.x+=.5;if(action==='offline')h.player.online=false;if(action==='jail')h.player.jailUntil=h.state.minutes+30;
      h.tick(12);expect(h.state.underworld!.attempts.p).toBeUndefined();expect(h.state.underworld!.opened.grocer).toBeUndefined();expect(h.player.inventory.lockpick).toBe(2);
    }
  });
  it('resumes a saved timed attempt exactly once and resets nightly openings at dawn',()=>{
    let h=fixture();h.service.command(h.player,{type:'breakIn',buildingId:'grocer',tool:'lockpick'});h.tick(6);
    h=fixture(JSON.parse(JSON.stringify(h.state)));h.tick(6);
    // The alarm fired when the attempt began, before saving. Completing it must not report it again.
    expect(h.player.inventory.lockpick).toBe(2);expect(h.alerts).toHaveLength(0);expect(h.state.underworld!.attempts.p).toBeUndefined();
    h.tick(1);expect(h.alerts).toHaveLength(0);
    h.state.minutes=1440+6*60;expect(nightLockState(h.state,'grocer',h.player).locked).toBe(false);
    h.state.minutes=1440+22*60;expect(nightLockState(h.state,'grocer',h.player).locked).toBe(true);
  });
  it('does not spend or progress while paused and validates hunger, energy and body state',()=>{
    const h=fixture();h.state.speed=0;
    expect(h.service.command(h.player,{type:'breakIn',buildingId:'grocer'})).toContain('paused');expect(h.player.inventory.lockpick).toBe(3);
    h.state.speed=1;h.player.needs.energy=5;expect(h.service.command(h.player,{type:'breakIn',buildingId:'grocer'})).toContain('rest');
    h.player.needs.energy=80;h.player.vehicle='a';expect(h.service.command(h.player,{type:'underworldOrder',item:'lockpick'})).toContain('vehicle');
    delete h.player.vehicle;h.player.taskUntil=h.state.minutes+20;expect(h.service.command(h.player,{type:'underworldOrder',item:'lockpick'})).toContain('work task');
    delete h.player.taskUntil;h.service.command(h.player,{type:'breakIn',buildingId:'grocer'});h.state.speed=0;h.tick(12);expect(h.state.underworld!.opened.grocer).toBeUndefined();
  });
  it('offers a faster consumable crowbar with an immediate alarm',()=>{
    const h=fixture();expect(h.service.command(h.player,{type:'breakIn',buildingId:'grocer',tool:'crowbar'})).toContain('5 game minutes');
    expect(h.player.inventory.crowbar).toBe(1);expect(h.alerts).toEqual(['p:grocer']);h.tick(5);
    expect(h.service.entryDenied(h.player,'grocer')).toBeUndefined();expect(h.alerts).toHaveLength(1);
  });
  it('shares only one or two small loot items per broken-into building and preserves depletion on reload',()=>{
    let h=fixture();
    const cache=h.state.furniture.grocer.find(p=>p.kind==='loot');
    // The cache fixture is independent of migrations in Simulation.
    if(!cache)h.state.furniture.grocer.push({id:'grocer:test-loot',kind:'loot',name:'Small valuables cache',x:11,y:14});
    h.player.zone='grocer';h.player.x=12;h.player.y=15.4;
    expect(h.service.command(h.player,{type:'searchLoot'})).toContain('broken into');
    h.player.zone='town';Object.assign(h.player,building('grocer')!.door);openGrocer(h);
    h.player.zone='grocer';
    const actual=h.state.furniture.grocer.find(p=>p.kind==='loot')!;h.player.x=actual.x;h.player.y=actual.y+(actual.h||1)+.4;
    const initial=Object.values(h.player.inventory).reduce((a,b)=>a+b,0);
    let finds=0;for(let i=0;i<4;i++)if(h.service.command(h.player,{type:'searchLoot',propId:actual.id})!.startsWith('Found'))finds++;
    expect(finds).toBeGreaterThanOrEqual(1);expect(finds).toBeLessThanOrEqual(2);
    expect(Object.values(h.player.inventory).reduce((a,b)=>a+b,0)-initial).toBe(finds);
    h=fixture(JSON.parse(JSON.stringify(h.state)));expect(h.service.command(h.player,{type:'searchLoot'})).toContain('empty');
    const other:Actor={...structuredClone(h.player),id:'friend',inventory:{}};h.state.players.friend=other;
    expect(h.service.command(other,{type:'searchLoot'})).toContain('empty');
    expect(h.service.command(h.player,{type:'searchLoot',propId:'grocer:fridge'})).toContain('Move beside');
  });
  it('sells only carried loot after entering the hidden gate and never through the clothing storefront',()=>{
    const h=fixture();h.player.inventory.stolen_watch=2;
    expect(h.service.command(h.player,{type:'underworldSell',item:'stolen_watch'})).toContain('secret side gate');
    Object.assign(h.player,{zone:'tailor',...FENCE_POINT});expect(h.service.command(h.player,{type:'underworldSell',item:'stolen_watch'})).toContain('secret side gate');
    Object.assign(h.player,{zone:'town',...SECRET_ENTRANCE});expect(h.service.command(h.player,{type:'underworldGate',action:'enter'})).toContain('slipped through');
    const cash=h.player.cash;expect(h.service.command(h.player,{type:'underworldSell',item:'stolen_watch',quantity:2})).toContain('Sold 2');
    expect(h.player.cash).toBe(cash+2*LOOT_ITEMS.stolen_watch.sellPrice);expect(h.player.inventory.stolen_watch).toBe(0);
    expect(h.service.command(h.player,{type:'underworldSell',item:'stolen_watch'})).toContain('do not have');
    expect(h.service.command(h.player,{type:'underworldSell',item:'__proto__'})).toContain('Choose carried loot');
    expect(h.service.command(h.player,{type:'underworldGate',action:'leave'})).toContain('alley');expect(h.player.zone).toBe('town');expect(h.player.underworldAccess).toBeUndefined();
  });
});

describe('temporary underworld courier visits',()=>{
  it('rejects invalid, duplicate and unaffordable orders without spending or giving goods',()=>{
    const h=fixture(),cash=h.player.cash;
    for(const item of ['nothing','__proto__','toString'])expect(h.service.command(h.player,{type:'underworldOrder',item})).toContain('Choose an underworld');
    for(const quantity of [0,-1,1.5,6,NaN,'2'])expect(h.service.command(h.player,{type:'underworldOrder',item:'lockpick',quantity})).toContain('between one and five');
    expect(h.player.cash).toBe(cash);expect(h.state.underworld!.deliveries).toHaveLength(0);
    h.player.cash=0;expect(h.service.command(h.player,{type:'underworldOrder',item:'lockpick'})).toContain('need');
    h.player.cash=cash;expect(h.service.command(h.player,{type:'underworldOrder',item:'lockpick'})).toContain('placed');
    expect(h.service.command(h.player,{type:'underworldOrder',item:'lockpick'})).toContain('already');
    expect(h.player.cash).toBe(cash-UNDERWORLD_ITEMS.lockpick.price);expect(h.player.inventory.lockpick).toBe(3);
  });
  it('walks a visitor to the player, hands over once, walks away and disappears without becoming a resident',()=>{
    let h=fixture(),npcs=Object.keys(h.state.npcs).length;
    h.service.command(h.player,{type:'underworldOrder',item:'lockpick',quantity:2});const cash=h.player.cash;
    let order=h.state.underworld!.deliveries[0],start={...order.courier!};
    expect(order.courier!.zone).toBe('town');expect(h.state.npcs[order.courier!.id]).toBeUndefined();
    h.tick(1);expect(distance(start,order.courier!)).toBeGreaterThan(0);expect(isOpen('town',order.courier!.x,order.courier!.y)).toBe(true);
    h=fixture(JSON.parse(JSON.stringify(h.state)));order=h.state.underworld!.deliveries[0];
    for(let i=0;i<120&&order.status==='outbound';i++)h.tick(.5);
    expect(order.status).toBe('leaving');expect(h.player.inventory.lockpick).toBe(5);expect(h.player.cash).toBe(cash);
    expect(distance(h.player,order.courier!)).toBeLessThanOrEqual(2.4);
    for(let i=0;i<180&&order.courier;i++)h.tick(.5);
    expect(order.status).toBe('delivered');expect(order.courier).toBeUndefined();expect(h.player.inventory.lockpick).toBe(5);
    expect(Object.keys(h.state.npcs)).toHaveLength(npcs);expect(h.state.ledger.filter(l=>l.reason.startsWith('Underworld order:'))).toHaveLength(1);
  });
  it('waits outside an indoor recipient, suspends expiry offline, and refunds unreachable visits once',()=>{
    const h=fixture();h.player.zone='playerhome';Object.assign(h.player,building('playerhome')!.interior.spawn);
    const original=h.player.inventory.lockpick;h.service.command(h.player,{type:'underworldOrder',item:'lockpick'});
    const order=h.state.underworld!.deliveries[0];for(let i=0;i<30;i++)h.tick(1);
    expect(order.status).toBe('outbound');expect(h.player.inventory.lockpick).toBe(original);
    const expires=order.expiresAt;h.player.online=false;h.tick(300);expect(order.expiresAt).toBe(expires+300);expect(order.status).toBe('outbound');
    h.player.online=true;h.state.minutes=order.expiresAt+1;h.service.tick(1);
    expect(order.status).toBe('cancelled');expect(h.player.cash).toBe(1000);h.tick(5);expect(h.player.cash).toBe(1000);
    expect(h.state.ledger.filter(l=>l.reason==='Underworld order refund')).toHaveLength(1);
  });
});

const distance=(a:{x:number;y:number},b:{x:number;y:number})=>Math.hypot(a.x-b.x,a.y-b.y);
