import { describe, expect, it } from 'vitest';
import { createState } from '../shared/world';
import { ensureGangWorld, GANGS, type GangId } from '../shared/gang-world';
import { GangService, gangNightId, gangStatus, GANG_PACKAGE, GANG_SALE_PRICE } from '../shared/gangs';
import type { Actor, WorldState } from '../shared/types';

function fixture(saved?:WorldState){
  const state=saved||createState();ensureGangWorld(state);state.eventsEnabled=false;state.speed=1;
  if(!saved){
    state.minutes=1220;
    state.players.worker={...structuredClone(state.npcs.rahul),id:'worker',name:'New recruit',online:true,role:'coder',
      home:'playerhome',zone:'town',...GANGS.malwa.entrance,inventory:{},cash:1500,bank:2000,contacts:[],relationships:{},debt:120,rentDue:9000};
  }
  const notices:string[]=[],crimes:string[]=[],paid:string[]=[];
  const service=new GangService(state,{
    goal:()=>{},stop:()=>{},say:(_id,message)=>notices.push(message),
    transaction:(actor,amount,reason)=>{actor.cash+=amount;state.ledger.push({actor:actor.id,at:state.minutes,amount,reason});paid.push(reason);},
    crime:(_actor,kind)=>{crimes.push(kind);return false;},
    heat:(gang,amount)=>{state.gangs!.factions[gang].heat+=amount;state.gangs!.factions[gang].lastActivityAt=state.minutes;},
    startClash:()=>({id:'assigned-clash',targetId:'sarafa_enforcer1',point:{x:68,y:58}}),clashComplete:()=>true,
  });
  return {state,service,player:state.players.worker,notices,crimes,paid};
}
type Fixture=ReturnType<typeof fixture>;
function leader(h:Fixture,gang:GangId='malwa'){
  Object.assign(h.state.npcs[GANGS[gang].leaderId],{zone:'town',...GANGS[gang].entrance});
  Object.assign(h.player,{zone:'town',...GANGS[gang].entrance});
}
function intro(h:Fixture,gang:GangId='malwa'){
  leader(h,gang);
  expect(h.service.command(h.player,{type:'gangRecruit',gangId:gang,action:'start'})).toContain('Introductory job');
  const target=h.state.npcs[h.player.gangRecruitment![gang]!.targetId];
  Object.assign(h.player,{zone:target.zone,x:target.x,y:target.y});
  expect(h.service.command(h.player,{type:'gangRecruit',gangId:gang,action:'deliver'})).toContain('Parcel handed over');
  leader(h,gang);
  expect(h.service.command(h.player,{type:'gangRecruit',gangId:gang,action:'deliver'})).toContain('Invitation earned');
}
function join(h:Fixture,gang:GangId='malwa'){
  intro(h,gang);expect(h.service.command(h.player,{type:'gangRecruit',gangId:gang,action:'join'})).toContain('Joined');
}
function at(h:Fixture,suffix:'lab'|'stash'|'stairs'){
  const zone=GANGS[h.player.gangCareer?.gang||'malwa'].roomId;
  const prop=h.state.furniture[zone].find(prop=>prop.id.endsWith(':'+suffix))!;
  Object.assign(h.player,{zone,x:prop.x+.5,y:prop.y+(prop.h||1)+.7,activity:'Ready for gang work'});
}
function tick(h:Fixture,minutes:number){h.state.minutes+=minutes;h.service.tick(minutes);}
function buyer(h:Fixture,id='rahul',cash=1000){
  const actor=h.state.npcs[id];Object.assign(actor,{zone:'town',x:98,y:44,cash,jailUntil:0,hospitalUntil:0});
  // Isolate finite-cash buyer selection from unrelated town NPCs.
  for(const other of Object.values(h.state.npcs))if(!other.gangResident&&other.id!==id)other.zone=other.home;
  return actor;
}

describe('physical gang recruitment and careers',()=>{
  it('recruits at the public street meeting point while keeping the private hatch locked until invited',()=>{
    const h=fixture(),recruiter=h.state.npcs[GANGS.malwa.leaderId];
    Object.assign(h.player,{zone:'town',...GANGS.malwa.entrance});
    expect(recruiter.zone).toBe(GANGS.malwa.roomId);

    expect(h.service.command(h.player,{type:'gangGate',gangId:'malwa',action:'enter'})).toContain('invited members');
    expect(h.service.command(h.player,{type:'gangRecruit',gangId:'malwa',action:'start'})).toContain('Introductory job');
    const associate=h.state.npcs[h.player.gangRecruitment!.malwa!.targetId];
    Object.assign(h.player,{zone:associate.zone,x:associate.x,y:associate.y});
    expect(h.service.command(h.player,{type:'gangRecruit',gangId:'malwa',action:'deliver'})).toContain('Parcel handed over');
    Object.assign(h.player,{zone:'town',...GANGS.malwa.entrance});
    expect(h.service.command(h.player,{type:'gangRecruit',gangId:'malwa',action:'deliver'})).toContain('Invitation earned');
    expect(h.service.command(h.player,{type:'gangRecruit',gangId:'malwa',action:'join'})).toContain('Joined');
    expect(h.player.gangCareer?.gang).toBe('malwa');
  });
  it('requires an actual introduction and explicit membership while preserving housing, sanctions and career progress',()=>{
    const h=fixture();
    h.player.employment={role:'coder',day:0,hiredAt:500,attendanceMinutes:30,scheduledMinutes:60,tasks:1,misses:2,fines:80,extraShift:30,extraWorkdays:0,reviewEligible:true};
    const bills={home:h.player.home,cash:h.player.cash,bank:h.player.bank,rentDue:h.player.rentDue,debt:h.player.debt};
    leader(h);
    expect(h.service.command(h.player,{type:'gangRecruit',gangId:'malwa',action:'join'})).toContain('first');
    expect(h.player.gangCareer).toBeUndefined();
    intro(h);
    expect(h.player.role).toBe('coder');expect(h.player.gangCareer).toBeUndefined();
    expect(h.player.discoveredGangs).toContain('malwa');
    expect(h.service.command(h.player,{type:'gangRecruit',gangId:'malwa',action:'join'})).toContain('legal employment has ended');
    expect(h.player.gangCareer).toEqual({gang:'malwa',joinedAt:1220});
    expect(h.player.role).toBeUndefined();expect(h.player.employment).toBeUndefined();
    expect(h.player.previousEmployment).toMatchObject({misses:2,fines:80});
    expect(h.player).toMatchObject(bills);expect(h.player.salary).toBe(0);expect(h.player.shift).toEqual([1200,1800]);
    expect(h.service.command(h.player,{type:'gangLeave'})).toContain('Apply for legal work');
    expect(h.player.gangCareer).toBeUndefined();expect(h.player).toMatchObject(bills);
  });
  it('gates actual hatches by membership, permits daytime access and lets tired members leave at the stairs',()=>{
    const h=fixture();leader(h);
    expect(h.service.command(h.player,{type:'gangGate',gangId:'malwa',action:'enter'})).toContain('invited members');
    join(h);h.state.minutes=600;
    expect(h.service.command(h.player,{type:'gangGate',gangId:'sarafa',action:'enter'})).toContain('invited members');
    h.player.x+=10;
    expect(h.service.command(h.player,{type:'gangGate',gangId:'malwa',action:'enter'})).toContain('Stand beside');
    Object.assign(h.player,GANGS.malwa.entrance);
    expect(h.service.command(h.player,{type:'gangGate',gangId:'malwa',action:'enter'})).toContain('Entered');
    at(h,'stairs');h.player.needs.energy=1;h.player.needs.hunger=1;
    expect(h.service.command(h.player,{type:'gangGate',action:'leave'})).toContain('climbed back');
    expect(h.player).toMatchObject({zone:'town',...GANGS.malwa.entrance});
  });
  it('expires introductory parcels once without consuming a later parcel',()=>{
    const h=fixture();leader(h);
    h.service.command(h.player,{type:'gangRecruit',gangId:'malwa',action:'start'});
    tick(h,1441);expect(h.player.inventory.gang_intro).toBe(0);expect(h.player.gangRecruitment?.malwa).toBeUndefined();
    leader(h,'sarafa');h.state.minutes=2*1440+1220;
    h.service.command(h.player,{type:'gangRecruit',gangId:'sarafa',action:'start'});
    tick(h,.25);expect(h.player.inventory.gang_intro).toBe(1);
  });
  it('replaces an expired saved introduction without duplicating its parcel before a tick',()=>{
    let h=fixture();leader(h);
    h.service.command(h.player,{type:'gangRecruit',gangId:'malwa',action:'start'});
    h.state.minutes+=1440;
    h=fixture(structuredClone(h.state));leader(h,'sarafa');
    expect(h.service.command(h.player,{type:'gangRecruit',gangId:'sarafa',action:'start'})).toContain('Introductory job');
    expect(h.player.gangRecruitment?.malwa).toBeUndefined();
    expect(h.player.inventory.gang_intro).toBe(1);
    tick(h,.25);expect(h.player.inventory.gang_intro).toBe(1);
    const target=h.state.npcs[h.player.gangRecruitment!.sarafa!.targetId];
    Object.assign(h.player,{zone:target.zone,x:target.x,y:target.y});
    h.service.command(h.player,{type:'gangRecruit',gangId:'sarafa',action:'deliver'});
    expect(h.player.inventory.gang_intro).toBe(0);
  });
});

describe('gang jobs and finite nighttime economy',()=>{
  it('pays only actual lab work once, reloads progress, and shares the nightly quota through midnight and gang changes',()=>{
    let h=fixture();join(h);at(h,'lab');
    const stock=h.state.gangs!.factions.malwa.stock,cash=h.player.cash;
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'lab'})).toContain('Lab task started');
    tick(h,10);expect(h.player.cash).toBe(cash);expect(h.player.gangMission?.progress).toBe(10);
    h=fixture(structuredClone(h.state));tick(h,10);
    expect(h.player.cash).toBe(cash+300);expect(h.player.gangMission).toBeUndefined();
    expect(h.state.gangs!.factions.malwa.stock).toBe(stock+2);tick(h,1);expect(h.player.cash).toBe(cash+300);
    h.state.minutes=1450;expect(gangNightId(1220)).toBe(gangNightId(1450));
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'lab'})).toContain('Lab task started');tick(h,20);
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'lab'})).toContain('nightly');
    expect(h.service.command(h.player,{type:'gangLeave'})).toContain('left the gang');
    h.player.gangCareer={gang:'sarafa',joinedAt:h.state.minutes};h.player.gang='sarafa';at(h,'lab');
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'lab'})).toContain('nightly');
    h.state.minutes=2660;tick(h,.25);
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'lab'})).toContain('Lab task started');
  });
  it('reserves one real package and buyer payment, pays a physical sale once and refunds cancellation only once',()=>{
    let h=fixture();join(h);at(h,'stash');const customer=buyer(h);const cash=h.player.cash,customerCash=customer.cash;
    const stock=h.state.gangs!.factions.malwa.stock;
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'sale'})).toContain('Package collected');
    expect(h.player.inventory[GANG_PACKAGE]).toBe(1);expect(customer.cash).toBe(customerCash-GANG_SALE_PRICE);
    expect(h.state.gangs!.factions.malwa.stock).toBe(stock-1);
    expect(h.service.command(h.player,{type:'gangJob',action:'complete'})).toContain('Meet');expect(h.player.cash).toBe(cash);
    h=fixture(structuredClone(h.state));const restoredBuyer=h.state.npcs[customer.id];
    Object.assign(h.player,{zone:restoredBuyer.zone,x:restoredBuyer.x,y:restoredBuyer.y});
    expect(h.service.command(h.player,{type:'gangJob',action:'complete'})).toContain('Earned ₹450');
    expect(h.player.cash).toBe(cash+450);expect(h.player.inventory[GANG_PACKAGE]).toBe(0);
    expect(h.service.command(h.player,{type:'gangJob',action:'complete'})).toContain('no active');
    expect(h.player.cash).toBe(cash+450);expect(h.crimes).toContain('drug sale');
    at(h,'stash');restoredBuyer.cash=1000;
    h.service.command(h.player,{type:'gangJob',action:'accept',kind:'sale'});
    h.service.command(h.player,{type:'gangJob',action:'cancel'});
    expect(restoredBuyer.cash).toBe(1000);expect(h.player.inventory[GANG_PACKAGE]).toBe(0);
    h.service.command(h.player,{type:'gangJob',action:'cancel'});expect(restoredBuyer.cash).toBe(1000);
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'sale'})).toContain('nightly');
  });
  it('guards poverty, depleted stock, body state and funds without awarding unlimited income',()=>{
    const h=fixture();join(h);buyer(h,'rahul',1000);leader(h);
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'sale'})).toContain('underground supply counter');
    at(h,'stash');buyer(h,'rahul',20);
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'sale'})).toContain('No adult buyer');
    expect(h.player.gangMission).toBeUndefined();expect(h.player.gangQuota?.sale||0).toBe(0);
    h.state.gangs!.factions.malwa.stock=0;
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'sale'})).toContain('empty');
    at(h,'lab');h.state.gangs!.factions.malwa.budget=299;
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'lab'})).toContain('cannot fund');
    h.state.gangs!.factions.malwa.budget=12000;h.state.minutes=600;
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'lab'})).toContain('20:00');
    h.state.minutes=1220;h.state.speed=0;
    expect(h.service.command(h.player,{type:'gangJob',action:'accept',kind:'lab'})).toContain('paused');
  });
  it('allows tired or injured members to cancel commitments and leave without work eligibility',()=>{
    const h=fixture();join(h);at(h,'stash');const customer=buyer(h);
    h.service.command(h.player,{type:'gangJob',action:'accept',kind:'sale'});
    const cash=h.player.cash;
    Object.assign(h.player,{vehicle:'parked-car',taskUntil:h.state.minutes+12});
    Object.assign(h.player.needs,{energy:1,hunger:1,health:12});
    expect(h.service.command(h.player,{type:'gangJob',action:'cancel'})).toContain('cancelled');
    expect(customer.cash).toBe(1000);expect(h.player.cash).toBe(cash);expect(h.player.gangMission).toBeUndefined();
    expect(h.player.gangQuota?.sale).toBe(1);
    expect(h.service.command(h.player,{type:'gangLeave'})).toContain('left the gang');
    expect(h.player.gangCareer).toBeUndefined();expect(h.player.vehicle).toBe('parked-car');
    expect(h.player.taskUntil).toBe(h.state.minutes+12);
  });
  it.each(['buyer injured','buyer jailed','missing parcel','membership changed'] as const)('unwinds an impossible sale promptly and only once: %s',reason=>{
    const h=fixture();join(h);at(h,'stash');const customer=buyer(h),cash=h.player.cash;
    h.service.command(h.player,{type:'gangJob',action:'accept',kind:'sale'});
    expect(customer.cash).toBe(400);
    if(reason==='buyer injured')customer.needs.health=20;
    else if(reason==='buyer jailed')customer.jailUntil=h.state.minutes+90;
    else if(reason==='missing parcel')h.player.inventory[GANG_PACKAGE]=0;
    else h.player.gangCareer!.gang='sarafa';
    h.player.online=false;
    tick(h,.25);
    expect(h.player.gangMission).toBeUndefined();expect(customer.cash).toBe(1000);
    expect(h.player.cash).toBe(cash);expect(h.player.inventory[GANG_PACKAGE]).toBe(0);
    expect(h.state.gangs!.factions.malwa.reservedBudget).toBe(0);
    tick(h,.25);expect(customer.cash).toBe(1000);
    if(reason==='missing parcel')expect(h.state.gangs!.factions.malwa.stock).toBe(23); // initial stock 24, one parcel taken
  });
  it('cancels lab work when leaving its bench, pauses offline and pays no task interrupted by custody or dawn',()=>{
    const h=fixture();join(h);at(h,'lab');const cash=h.player.cash;
    h.service.command(h.player,{type:'gangJob',action:'accept',kind:'lab'});h.player.online=false;
    tick(h,19);expect(h.player.gangMission?.progress).toBe(0);expect(h.player.cash).toBe(cash);
    h.player.online=true;h.player.x=3;tick(h,1);expect(h.player.gangMission).toBeUndefined();expect(h.player.cash).toBe(cash);
    at(h,'lab');h.service.command(h.player,{type:'gangJob',action:'accept',kind:'lab'});h.player.jailUntil=h.state.minutes+90;
    tick(h,20);expect(h.player.gangMission).toBeUndefined();expect(h.player.cash).toBe(cash);
    h.player.jailUntil=0;h.state.minutes=3*1440+1790;h.player.gangQuota=undefined;
    h.service.command(h.player,{type:'gangJob',action:'accept',kind:'lab'});tick(h,15);
    expect(h.player.gangMission).toBeUndefined();expect(h.player.cash).toBe(cash);
  });
  it('settles daily production, sales and wages once at dawn, not on the first night tick',()=>{
    const h=fixture(),npc=h.state.npcs.malwa_lab,cash=npc.cash,stock=h.state.gangs!.factions.malwa.stock;
    tick(h,20);expect(npc.cash).toBe(cash);expect(h.state.gangs!.factions.malwa.stock).toBe(stock);
    h.state.minutes=1440+360;tick(h,.25);
    expect(npc.cash).toBe(cash+1400);expect(h.paid.filter(reason=>reason==='Gang wages')).toHaveLength(16);
    tick(h,60);expect(npc.cash).toBe(cash+1400);expect(h.paid.filter(reason=>reason==='Gang wages')).toHaveLength(16);
  });
  it('runs real resident lab work through the same quota, stock and payment path',()=>{
    const h=fixture(),npc=h.state.npcs.malwa_lab;
    const bench=h.state.furniture.gang_malwa.find(prop=>prop.id.endsWith(':lab'))!;
    Object.assign(npc,{zone:'gang_malwa',x:bench.x+.5,y:bench.y+2.7});const cash=npc.cash;
    expect(h.service.think(npc)).toBe(true);expect(npc.gangMission?.kind).toBe('lab');
    tick(h,20);expect(npc.cash).toBe(cash+300);expect(npc.gangQuota?.lab).toBe(1);
    expect(h.service.think(npc)).toBe(true);tick(h,20);expect(npc.cash).toBe(cash+600);
    h.service.think(npc);tick(h,20);expect(npc.cash).toBe(cash+600);
    expect(gangStatus(h.state,npc).quota.lab).toBe(2);
  });
});
