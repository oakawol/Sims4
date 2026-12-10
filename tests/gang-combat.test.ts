import { describe, expect, it } from 'vitest';
import { Simulation } from '../shared/sim';
import { GANGS } from '../shared/gang-world';
import { freshNeeds } from '../shared/world';
import type { Actor } from '../shared/types';

function fixture(){
  const sim=new Simulation(),player=sim.addPlayer('gang-player','Night worker','female');
  sim.state.minutes=1220;sim.state.eventsEnabled=false;sim.state.animals=[];
  Object.assign(player,{gang:'malwa',gangCareer:{gang:'malwa',joinedAt:1200},discoveredGangs:['malwa'],
    job:'Malwa Riders member',workplace:'gang_malwa',shift:[1200,1800],workdays:7,salary:0,rentDue:1e9});
  sim.state.gangs!.nextClashAt=1e9;
  // Keep these encounter fixtures independent of residents' rotating rest days.
  for(const actor of Object.values(sim.state.npcs))if(actor.gangResident){
    actor.npcRoster=Array.from({length:7},()=>[1200,1800]);
  }
  return {sim,player,combat:(sim as any).gangCombat};
}
function advance(sim:Simulation,minutes:number){for(let i=0;i<minutes;i++)sim.tick(1);}
function atSupply(actor:Actor){Object.assign(actor,{zone:'gang_malwa',x:23,y:11,needs:freshNeeds()});}
function allDayOfficer(actor:Actor,x:number,y:number){
  Object.assign(actor,{zone:'town',x,y,shift:[0,1440],workdays:7,npcRoster:Array.from({length:7},()=>[0,1440]),needs:freshNeeds(),lastMeal:1e9});
}

describe('gang pressure, raids and physical confrontations',()=>{
  it('keeps a guarded entrance secret until an officer witnesses actual hatch use',()=>{
    const {sim,player,combat}=fixture();
    const recruiter=sim.state.npcs.malwa_recruiter,officer=sim.state.npcs.rajesh;
    Object.assign(recruiter,{zone:'town',...GANGS.malwa.entrance});
    allDayOfficer(officer,100,43);officer.facing='left';
    sim.state.npcs={[recruiter.id]:recruiter,[officer.id]:officer};
    Object.assign(player,{zone:'town',...GANGS.malwa.entrance});
    combat.heat('malwa',60);combat.tick(.25);
    expect(sim.state.gangs!.factions.malwa.discovered).toBe(false);
    expect(sim.state.gangs!.factions.malwa.raid).toBeUndefined();
    expect(sim.command(player.id,{type:'gangGate',gangId:'malwa',action:'enter'})).toContain('Entered');
    expect(sim.state.gangs!.factions.malwa.discovered).toBe(true);
    expect(player.zone).toBe('gang_malwa');
    combat.tick(.25);expect(sim.state.gangs!.factions.malwa.raid?.status).toBe('approaching');
  });

  it('investigates heat without knowing the hatch, physically raids with two officers and confiscates evidence without arresting innocent members',()=>{
    const {sim,player,combat}=fixture();atSupply(player);
    const guilty=sim.addPlayer('caught-runner','Caught runner','male');
    Object.assign(guilty,{zone:'gang_malwa',x:19,y:17,gang:'malwa',gangCareer:{gang:'malwa',joinedAt:1200},rentDue:1e9});
    guilty.inventory.gang_drugs=1;
    const officers=[sim.state.npcs.rajesh,sim.state.npcs.kavita,sim.state.npcs.arjun];
    officers.forEach((officer,index)=>allDayOfficer(officer,100+index*.4,44));
    sim.state.npcs=Object.fromEntries(officers.map(officer=>[officer.id,officer]));
    combat.heat('malwa',30);combat.tick(.25);
    expect(sim.state.gangs!.factions.malwa.raid).toBeUndefined();
    expect(officers.some(officer=>officer.targetZone==='town'&&officer.activity.includes('Investigating'))).toBe(true);
    combat.heat('malwa',30);combat.tick(.25);
    expect(sim.state.gangs!.factions.malwa.heat).toBe(60);
    expect(sim.state.gangs!.factions.malwa.discovered).toBe(false);
    expect(sim.state.gangs!.factions.malwa.raid).toBeUndefined();

    // An investigated entrance can be raided; responding officers still walk.
    sim.state.gangs!.factions.malwa.discovered=true;combat.tick(.25);
    const raid=sim.state.gangs!.factions.malwa.raid!;
    expect(raid.officerIds).toHaveLength(2);expect(raid.status).toBe('approaching');
    expect(officers.every(officer=>officer.zone==='town')).toBe(true);
    for(let i=0;i<80&&raid.status!=='resolved';i++)sim.tick(1);
    expect(raid.enteredAt).toBeDefined();expect(raid.status).toBe('resolved');
    expect(guilty.jailUntil).toBeGreaterThan(sim.state.minutes);expect(guilty.zone).toBe('police');
    expect(guilty.inventory.gang_drugs).toBe(0);
    expect(guilty.crimeMemory?.some(record=>record.kind==='gang contraband possession'&&record.identified)).toBe(true);
    expect(sim.state.gangs!.factions.malwa.stock).toBe(0);
    expect(player.zone).toBe('gang_malwa');expect(player.jailUntil).toBe(0);expect(player.wanted).toBe(0);
    const firstRaid=raid.id;combat.heat('malwa',100);advance(sim,2);
    expect(sim.state.gangs!.factions.malwa.raid!.id).toBe(firstRaid);
    expect(raid.officerIds.length).toBeLessThanOrEqual(2);
  });

  it('requires personal participation in the assigned clash, then pays once only after returning to a gang contact',()=>{
    const {sim,player,combat}=fixture();atSupply(player);
    const crewIds=['malwa_enforcer1','malwa_enforcer2','sarafa_enforcer1','sarafa_enforcer2'];
    sim.state.npcs=Object.fromEntries(crewIds.map(id=>[id,sim.state.npcs[id]]));
    const cash=player.cash;
    expect(sim.command(player.id,{type:'gangJob',action:'accept',kind:'clash'})).toContain('Gang clash accepted');
    const mission=player.gangMission!,clash=sim.state.gangs!.clashes!.find(item=>item.id===mission.clashId)!;
    expect(clash.actorIds).toHaveLength(4);
    expect(clash.actorIds.every(id=>sim.state.npcs[id].targetZone==='town')).toBe(true);
    expect(sim.command(player.id,{type:'gangJob',action:'complete'})).toContain('not complete');
    expect(player.cash).toBe(cash);
    // Put real crews together at their scheduled street objective, then fight.
    const enemy=sim.state.npcs[mission.targetId!];
    for(const [index,id]of clash.actorIds.entries()){
      Object.assign(sim.state.npcs[id],{zone:'town',x:clash.point.x+(id.startsWith('malwa')?-1:1),y:clash.point.y+index*.25,needs:freshNeeds()});
      (sim as any).goals.delete(id);
    }
    Object.assign(player,{zone:'town',x:enemy.x-1,y:enemy.y});
    expect(sim.command(player.id,{type:'crime',kind:'assault',targetId:enemy.id})).toContain('was injured');
    expect(clash.participants[player.id].damage).toBeGreaterThanOrEqual(10);
    for(let i=0;i<6;i++){sim.state.minutes+=1;combat.tick(1);}
    expect(clash.participants[player.id].minutes).toBeGreaterThanOrEqual(5);
    sim.state.minutes=clash.expiresAt+.25;combat.tick(.25);
    expect(clash.status).toBe('resolved');
    expect(sim.command(player.id,{type:'gangJob',action:'complete'})).toContain('Return');
    atSupply(player);
    expect(sim.command(player.id,{type:'gangJob',action:'complete'})).toContain('Earned ₹600');
    expect(player.cash).toBe(cash+600);
    expect(sim.command(player.id,{type:'gangJob',action:'complete'})).toContain('no active');
    expect(player.cash).toBe(cash+600);
  });

  it('makes real bystanders flee stray fire while respecting disabled player-target damage and a paused town',()=>{
    const {sim,player,combat}=fixture();
    sim.state.eventsEnabled=true;
    const crewIds=['malwa_enforcer1','sarafa_enforcer1'];
    const bystander=sim.state.npcs.rahul;
    sim.state.npcs=Object.fromEntries([...crewIds,'rahul'].map(id=>[id,sim.state.npcs[id]]));
    combat.startClash();const clash=sim.state.gangs!.clashes![0];
    crewIds.forEach((id,index)=>Object.assign(sim.state.npcs[id],{zone:'town',x:clash.point.x+index*2,y:clash.point.y,needs:freshNeeds()}));
    Object.assign(bystander,{zone:'town',x:clash.point.x+1,y:clash.point.y+1});
    const health=bystander.needs.health;
    sim.state.minutes+=4;combat.tick(4);
    expect(bystander.needs.health).toBeLessThan(health);
    expect(bystander.gangFleeUntil).toBeGreaterThan(sim.state.minutes);
    expect(bystander.targetZone).toBe(bystander.home);
    expect(bystander.activity).toContain('Fleeing gang violence');
    const other=sim.addPlayer('friend','Friend','male');Object.assign(player,{zone:'town',x:80,y:57});Object.assign(other,{zone:'town',x:81,y:57});
    const otherHealth=other.needs.health;
    expect(sim.command(player.id,{type:'crime',kind:'assault',targetId:other.id})).toContain('disabled');
    expect(other.needs.health).toBe(otherHealth);
    const frozen=structuredClone(sim.state.gangs);sim.state.speed=0;
    combat.tick(20);sim.tick(20);
    expect(sim.state.gangs).toEqual(frozen);
    player.online=false;other.online=false;sim.state.speed=1;const clock=sim.state.minutes;sim.tick(20);
    expect(sim.state.minutes).toBe(clock);
  });

  it('pays a surviving enforcer after actual participation and a physical return, with no second clash wage that night',()=>{
    const {sim,combat}=fixture(),gangs=(sim as any).gangs;
    sim.state.eventsEnabled=true;
    const crewIds=['malwa_enforcer1','sarafa_enforcer1'];
    sim.state.npcs=Object.fromEntries(crewIds.map(id=>[id,sim.state.npcs[id]]));
    const worker=sim.state.npcs.malwa_enforcer1,cash=worker.cash;
    combat.startClash();const clash=sim.state.gangs!.clashes![0];
    gangs.tick(.25);
    expect(worker.gangMission?.clashId).toBe(clash.id);expect(worker.cash).toBe(cash);
    expect(worker.gangQuota?.clash).toBe(1);
    crewIds.forEach((id,index)=>{
      Object.assign(sim.state.npcs[id],{zone:'town',x:clash.point.x+index*2,y:clash.point.y,needs:freshNeeds()});
      (sim as any).goals.delete(id);
    });
    for(let i=0;i<8;i++){sim.state.minutes++;combat.tick(1);}
    expect(clash.participants[worker.id]).toMatchObject({minutes:8,damage:20});
    expect(worker.cash).toBe(cash);
    sim.state.minutes=clash.expiresAt+.25;combat.tick(.25);gangs.think(worker);
    expect(worker.targetZone).toBe('gang_malwa');expect(worker.activity).toContain('Returning for gang clash payment');
    expect(worker.cash).toBe(cash);
    atSupply(worker);(sim as any).goals.delete(worker.id);gangs.think(worker);
    expect(worker.cash).toBe(cash+600);expect(worker.gangMission).toBeUndefined();
    const payments=sim.state.ledger.filter(row=>row.actor===worker.id&&row.reason==='Gang clash job completed');
    expect(payments).toHaveLength(1);
    gangs.think(worker);expect(worker.cash).toBe(cash+600);
    // Subsequent automatic fights carry risk but cannot reserve another wage.
    combat.startClash();gangs.tick(.25);expect(worker.gangMission).toBeUndefined();
    expect(worker.cash).toBe(cash+600);
  });

  it('clears an expired patrol and assigns each officer to only one physical raid',()=>{
    const {sim,combat}=fixture();
    const officers=[sim.state.npcs.rajesh,sim.state.npcs.kavita,sim.state.npcs.arjun,sim.state.npcs.imtiyaz];
    officers.forEach((officer,index)=>allDayOfficer(officer,100+index,44));
    sim.state.npcs=Object.fromEntries(officers.map(officer=>[officer.id,officer]));
    const malwa=sim.state.gangs!.factions.malwa,sarafa=sim.state.gangs!.factions.sarafa;
    Object.assign(malwa,{heat:60,lastActivityAt:sim.state.minutes,discovered:true,patrolOfficerId:officers[0].id,patrolUntil:sim.state.minutes-1});
    Object.assign(sarafa,{heat:60,lastActivityAt:sim.state.minutes,discovered:true});
    combat.tick(.25);
    expect(malwa.raid?.officerIds).toHaveLength(2);expect(sarafa.raid?.officerIds).toHaveLength(2);
    const assigned=[...malwa.raid!.officerIds,...sarafa.raid!.officerIds];
    expect(new Set(assigned).size).toBe(4);
    expect(malwa.patrolOfficerId).toBeUndefined();
  });

  it('searches physical rooms without tracking contraband through a wall, then arrests observed possession',()=>{
    const {sim,player,combat}=fixture(),officer=sim.state.npcs.rajesh;
    // Clear floor east of the sleeping-quarters partition; x=13,y=6 is
    // inside the crew wardrobe, where nobody can stand or see from.
    allDayOfficer(officer,16,6);Object.assign(officer,{zone:'gang_malwa',facing:'left'});
    sim.state.npcs={[officer.id]:officer};
    Object.assign(player,{zone:'gang_malwa',x:11.3,y:6,inventory:{gang_drugs:1}});
    const faction=sim.state.gangs!.factions.malwa;
    Object.assign(faction,{heat:60,discovered:true,lastRaidNight:0,raid:{id:'search-regression',night:0,officerIds:[officer.id],startedAt:sim.state.minutes,status:'searching'}});
    combat.tick(.25);
    expect(officer.activity).toContain('Searching gang hideout rooms');
    expect(officer.target).not.toEqual({x:player.x,y:player.y});
    expect(player.wanted).toBe(0);expect(player.jailUntil).toBe(0);
    Object.assign(player,{x:16,y:7});
    combat.tick(.25);
    expect(player.jailUntil).toBeGreaterThan(sim.state.minutes);
    expect(player.zone).toBe('police');expect(player.inventory.gang_drugs).toBe(0);
  });

  it('lets an urgent recovery route keep control of a thirsty enforcer during an active clash',()=>{
    const {sim,combat}=fixture(),gangs=(sim as any).gangs;
    sim.state.eventsEnabled=true;
    const ids=['malwa_enforcer1','malwa_enforcer2','sarafa_enforcer1','sarafa_enforcer2'];
    sim.state.npcs=Object.fromEntries(ids.map(id=>[id,sim.state.npcs[id]]));
    combat.startClash();const clash=sim.state.gangs!.clashes![0];
    ids.forEach((id,index)=>Object.assign(sim.state.npcs[id],{zone:'town',x:clash.point.x+(id.startsWith('malwa')?-1:1),y:clash.point.y+index*.1,needs:freshNeeds()}));
    gangs.tick(.25);
    const thirsty=sim.state.npcs.malwa_enforcer1;
    thirsty.needs.water=0;thirsty.urgentNeed={kind:'water',startedAt:sim.state.minutes};
    (sim as any).setGoal(thirsty,'gang_malwa',{x:7.5,y:20.8},'Drinking water','need');
    const target=structuredClone(thirsty.target);
    sim.state.minutes+=4;combat.tick(4);
    expect(clash.status).toBe('fighting');
    expect(thirsty.activity).toContain('Drinking water');expect(thirsty.targetZone).toBe('gang_malwa');
    expect(thirsty.target).toEqual(target);
    expect(clash.participants[thirsty.id]?.damage||0).toBe(0);
  });

  it('both gangs gunfight from cover and police are dispatched during the clash',()=>{
    const {sim,combat}=fixture();sim.state.eventsEnabled=true;
    const ids=['malwa_enforcer1','malwa_enforcer2','sarafa_enforcer1','sarafa_enforcer2'];
    const officers=Object.values(sim.state.npcs).filter(n=>n.job==='Police officer').slice(0,4);
    sim.state.npcs=Object.fromEntries([...ids.map(id=>[id,sim.state.npcs[id]]),...officers.map(o=>[o.id,o])]);
    combat.startClash();const clash=sim.state.gangs!.clashes![0];
    ids.forEach((id,index)=>{const a=sim.state.npcs[id];Object.assign(a,{zone:'town',x:clash.point.x+(id.startsWith('malwa')?-4:4),y:clash.point.y,needs:freshNeeds()});a.inventory.ammo=0;a.inventory.pistol=0;});
    officers.forEach((o,index)=>allDayOfficer(o,clash.point.x+30+index,clash.point.y+20));
    const healthBefore=Object.fromEntries(ids.map(id=>[id,sim.state.npcs[id].needs.health]));
    sim.state.minutes+=2;combat.tick(2);
    expect(clash.status).toBe('fighting');
    // Armed by gang supply despite starting empty, tracers from both sides.
    expect(ids.every(id=>sim.state.npcs[id].inventory.pistol>=1)).toBe(true);
    const shots=sim.state.gunfire?.shots||[];
    expect(shots.some(sh=>ids.slice(0,2).includes(sh.shooterId))).toBe(true);
    expect(shots.some(sh=>ids.slice(2).includes(sh.shooterId))).toBe(true);
    expect(ids.some(id=>id.startsWith('malwa')&&sim.state.npcs[id].needs.health<healthBefore[id])).toBe(true);
    expect(ids.some(id=>id.startsWith('sarafa')&&sim.state.npcs[id].needs.health<healthBefore[id])).toBe(true);
    expect(Object.keys(clash.coverPoints||{})).toHaveLength(4);
    // Police dispatched immediately, while clash still fighting.
    expect(clash.policeDispatchedAt).toBeDefined();
    expect(clash.policeResponderIds).toHaveLength(2); // severe cap 4, but never over half of 4 on-duty
    expect(officers.filter(o=>clash.policeResponderIds!.includes(o.id)).every(o=>o.activity.includes('responding to gang clash')&&o.assignedIncident===clash.id)).toBe(true);
  });
});
