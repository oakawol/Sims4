import { describe, expect, it } from 'vitest';
import type { Actor } from '../shared/types';
import { Simulation } from '../shared/sim';
import { createState, freshNeeds } from '../shared/world';
import { remoteWorkStatus } from '../shared/remote-work';
import { propDistance } from '../shared/work';
import { homeDesk } from '../shared/resident-life';

const DAY=1440;

function town(at=540){
  const sim=new Simulation();sim.addPlayer('observer','Home-work observer','female');
  sim.state.eventsEnabled=false;sim.state.minutes=at;
  const actor=sim.state.npcs.rahul;
  Object.assign(actor,{zone:actor.home,x:12,y:14,cash:0,bank:0,needs:freshNeeds(),
    workdays:5,lastMeal:1e9,rentDue:1e9,inventory:{groceries:10},lastPaidDay:-1});
  sim.state.npcs={[actor.id]:actor};
  return {sim,actor};
}
function advance(sim:Simulation,minutes:number){
  while(minutes>0){const step=Math.min(minutes,10);sim.tick(step);minutes-=step;}
}
function waitUntil(sim:Simulation,condition:()=>boolean,minutes:number){
  for(let i=0;i<minutes&&!condition();i++)sim.tick(1);
  expect(condition()).toBe(true);
}
function wages(sim:Simulation,actor:Actor){
  return sim.state.ledger.filter(row=>row.actor===actor.id&&row.reason==='Daily wages');
}
function resetMorning(sim:Simulation,actor:Actor,day:number){
  sim.state.minutes=day*DAY+540;
  Object.assign(actor,{zone:actor.home,x:12,y:14,needs:freshNeeds(),activity:'Getting ready at home',lastMeal:1e9});
}

describe('software residents working from home',()=>{
  it('uses a real home laptop on two working days, keeps wages through reload, then returns to the office',()=>{
    let {sim,actor}=town();
    expect(remoteWorkStatus(actor,sim.state.minutes).used).toBe(0);
    waitUntil(sim,()=>actor.activity==='Coding at home laptop',100);
    const desk=sim.state.furniture[actor.home].find(prop=>prop.kind==='desk')!;
    expect(actor.zone).toBe(actor.home);expect(propDistance(actor,desk)).toBeLessThanOrEqual(2.5);
    expect(actor.facing).toBe('up');
    expect(remoteWorkStatus(actor,sim.state.minutes)).toMatchObject({used:1,today:true,verified:true});
    expect(actor.cash).toBe(0);expect(actor.npcCareer!.productiveMinutes).toBeLessThan(12);
    waitUntil(sim,()=>wages(sim,actor).length===1,160);
    expect(wages(sim,actor).reduce((sum,row)=>sum+row.amount,0)).toBe(actor.salary);
    const firstPay=actor.cash;
    sim=new Simulation(structuredClone(sim.state));actor=sim.state.npcs.rahul;
    sim.state.npcs={[actor.id]:actor};
    advance(sim,30);
    expect(remoteWorkStatus(actor,sim.state.minutes).used).toBe(1);
    expect(wages(sim,actor)).toHaveLength(1);expect(actor.cash).toBe(firstPay);

    resetMorning(sim,actor,3); // Thursday is the second home day.
    waitUntil(sim,()=>actor.activity==='Coding at home laptop',100);
    expect(remoteWorkStatus(actor,sim.state.minutes)).toMatchObject({used:2,remaining:0,verified:true});
    waitUntil(sim,()=>wages(sim,actor).length===2,160);
    expect(wages(sim,actor).reduce((sum,row)=>sum+row.amount,0)).toBe((actor.salary||0)*2);expect(actor.cash).toBeGreaterThan(firstPay); // bills may settle between the sampled days

    resetMorning(sim,actor,4); // Friday must be an office shift.
    waitUntil(sim,()=>actor.zone==='office'&&actor.activity==='Coding at laptop',100);
    expect(remoteWorkStatus(actor,sim.state.minutes)).toMatchObject({used:2,today:false,remaining:0});
    expect(actor.targetZone).toBeUndefined();
  });

  it('counts no home attendance while travelling, away from the laptop, on a break or on a day off',()=>{
    const {sim,actor}=town();
    // Hold ordinary decisions to isolate payroll's physical work requirements.
    Object.assign(actor,{zone:actor.home,x:1.5,y:15,activity:'Coding at home laptop',engagedUntil:1e9});
    advance(sim,120);
    expect(remoteWorkStatus(actor,sim.state.minutes).used).toBe(0);
    expect(actor.npcWork).toBeUndefined();expect(wages(sim,actor)).toHaveLength(0);

    const desk=sim.state.furniture[actor.home].find(prop=>prop.kind==='desk')!;
    Object.assign(actor,{x:desk.x,y:desk.y+(desk.h||1)+.7,activity:'Walking · Coding at home laptop'});
    advance(sim,10);expect(actor.npcWork).toBeUndefined();
    actor.activity='Relaxing at home';advance(sim,10);
    expect(actor.npcWork).toBeUndefined();

    sim.state.minutes=5*DAY+600;actor.needs=freshNeeds();actor.activity='Coding at home laptop';
    advance(sim,120);
    expect(remoteWorkStatus(actor,sim.state.minutes).used).toBe(0);
    expect(actor.npcWork).toBeUndefined();expect(wages(sim,actor)).toHaveLength(0);
  });

  it('resets the two-day allowance next week without giving managers or other jobs home shifts',()=>{
    const {sim,actor}=town();
    actor.remoteWork={week:0,days:[1,3],verifiedDays:[1,3]};
    resetMorning(sim,actor,7);
    waitUntil(sim,()=>actor.activity==='Coding at home laptop',100);
    expect(remoteWorkStatus(actor,sim.state.minutes)).toMatchObject({week:1,used:1,remaining:1,today:true});
    expect(actor.remoteWork!.days).toEqual([7]);

    const manager=structuredClone(actor);
    Object.assign(manager,{id:'home-work-manager',job:'Office manager',remoteWork:undefined,activity:'Getting ready at home'});
    sim.state.npcs={[manager.id]:manager};
    waitUntil(sim,()=>manager.zone==='office'&&manager.activity==='Reviewing project tasks',100);
    expect(manager.remoteWork).toBeUndefined();
  });

  it('stagger shared-household days so developers never pile onto the same home laptop',()=>{
    const {sim}=town(540),all=createState().npcs;
    const peers=['aditi','tanya','yash'].map(id=>all[id]);
    sim.state.npcs=Object.fromEntries(peers.map(actor=>[actor.id,actor]));
    // Apartment conversion: the three developers now live in separate
    // flats of the same block, each with its own desk — there is no longer
    // one shared household laptop. The stagger rotation itself (one home
    // worker per day, counts [1,2,2]) is unchanged and asserted below;
    // what must hold now is that each peer's desk is their own flat's.
    const ownDesks=peers.map(actor=>homeDesk(sim.state,actor,false));
    expect(ownDesks.every(Boolean)).toBe(true);
    expect(new Set(ownDesks.map(desk=>desk!.id)).size).toBe(3);
    expect(new Set(ownDesks.map(desk=>desk!.flatId)).size).toBe(3);
    for(let day=0;day<5;day++){
      peers.forEach(actor=>{
        resetMorning(sim,actor,day);
        Object.assign(actor,{rentDue:1e9,lastMeal:1e9,inventory:{groceries:10}});
      });
      advance(sim,100);
      const homeWorkers=peers.filter(actor=>actor.activity==='Coding at home laptop');
      expect(homeWorkers,`Day ${day+1} has just one home-laptop worker`).toHaveLength(1);
      expect(peers.filter(actor=>actor.zone==='office'&&actor.activity==='Coding at laptop')).toHaveLength(2);
      expect(propDistance(homeWorkers[0],homeDesk(sim.state,homeWorkers[0],false)!)).toBeLessThanOrEqual(2.5);
      expect(remoteWorkStatus(homeWorkers[0],sim.state.minutes).verified).toBe(true);
    }
    const counts=peers.map(actor=>remoteWorkStatus(actor,sim.state.minutes).used);
    expect(counts.sort()).toEqual([1,2,2]);
    expect(new Set(peers.map(actor=>homeDesk(sim.state,actor,false)!.id)).size).toBe(3);
  });
});
