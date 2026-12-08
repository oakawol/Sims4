import { expect, it } from 'vitest';
import { NightlifeService, type NightlifeHooks } from '../shared/nightlife';
import { createState, freshNeeds } from '../shared/world';

it('staggered Friday/Saturday crowds admit roughly 70% of eligible adults within capacity and preserve duty and rest',()=>{
  for(const night of [4,5]) {
    const state=createState(),template=structuredClone(state.npcs.rahul);state.npcs={};state.minutes=night*1440+960;
    for(const venue of ['bar','pub','nightclub']){
      const id=`staff-${venue}`,staff=structuredClone(template);
      Object.assign(staff,{id,job:'Bartender',workplace:venue,zone:venue,activity:'Serving customers',npcRoster:Array.from({length:7},()=>[0,2000]),needs:freshNeeds()});state.npcs[id]=staff;
    }
    const attendees=Array.from({length:100},(_,index)=>{
      const actor=structuredClone(template);Object.assign(actor,{id:`guest-${index}`,age:25,job:'Unemployed',role:undefined,shift:undefined,npcRoster:[],workplace:'',home:'playerhome',zone:'playerhome',activity:'Relaxing',cash:5000,bank:5000,needs:freshNeeds(),rentDue:undefined});state.npcs[actor.id]=actor;return actor;
    });
    const exclusions=['essential','sleeping','minor','poor','urgent','dehydrated'].map((id,index)=>{
      const actor=structuredClone(attendees[index]);actor.id=id;
      if(id==='minor')actor.age=17;if(id==='poor')actor.cash=0;if(id==='urgent')actor.urgentNeed={kind:'food',startedAt:state.minutes};if(id==='dehydrated')actor.needs.water=10;
      state.npcs[id]=actor;return actor;
    });
    const hooks:NightlifeHooks={goal(actor,zone,point,activity){Object.assign(actor,{zone,x:point.x,y:point.y,activity});},stop(){},transaction(actor,amount){actor.cash+=amount;},say(){},props:zone=>state.furniture[zone]||[],activeShift:actor=>actor.id==='essential'||actor.id.startsWith('staff-'),restWindow:actor=>actor.id==='sleeping'};
    const service=new NightlifeService(state,hooks),arrivals=new Set<number>();
    for(let minute=960;minute<1680;minute+=5){
      state.minutes=night*1440+minute;
      for(const actor of [...attendees,...exclusions])service.think(actor);
      for(const venue of ['bar','pub','nightclub']){
        const visiting=attendees.filter(a=>a.leisure?.venueId===venue);expect(visiting.length).toBeLessThanOrEqual(venue==='nightclub'?28:18);
        const standing=visiting.flatMap(a=>a.leisure?.socialPoint?[`${a.leisure.socialPoint.x},${a.leisure.socialPoint.y}`]:[]);
        expect(new Set(standing).size).toBe(standing.length);
      }
      attendees.forEach(a=>{if(a.leisure)arrivals.add(a.leisure.startedAt);});
    }
    const count=attendees.filter(actor=>actor.lastNightlifeVisitAt!==undefined).length;
    expect(count).toBeGreaterThanOrEqual(60);expect(count).toBeLessThanOrEqual(80);expect(arrivals.size).toBeGreaterThan(10);
    expect(exclusions.every(actor=>actor.lastNightlifeVisitAt===undefined)).toBe(true);
    const previous=attendees.map(actor=>actor.lastNightlifeVisitAt);
    state.minutes=night*1440+1500;for(const actor of attendees)service.think(actor);
    expect(attendees.map(actor=>actor.lastNightlifeVisitAt)).toEqual(previous);
  }
});
