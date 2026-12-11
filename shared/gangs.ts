import { giveGangOutfit } from './clothing';
import { openCourtCase } from './court';
import type { Actor, Command, Point, Prop, WorldState } from './types';
import type { GangJobKind, GangMission, GangState } from './gang-types';
import { GANGS, type GangId } from './gang-world';
import { building } from './world';
import { onShift, propDistance } from './work';
import { lineOfSight, standAt } from './pathfinding';
import { syncWorkOutfit } from './clothing';
import { settleGangDay } from './gang-economy';
import { planHeist } from './gang-heist';
import { recordBurst } from './gunfire';

export const GANG_JOBS = {
  lab:{name:'Lab work',pay:300,limit:2,minutes:20},
  sale:{name:'Street sale',pay:450,limit:2,minutes:0},
  clash:{name:'Gang clash',pay:600,limit:1,minutes:0},
} as const;
export const GANG_PACKAGE = 'gang_drugs';
export const GANG_SALE_PRICE = 600;
const INTRO_PACKAGE = 'gang_intro';
const distance = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.y-b.y);
const healthy = (a:Actor,at:number) => a.needs.health>=30 && !(a.jailUntil>at || a.hospitalUntil>at);
const memberGang = (a:Actor) => a.gangCareer?.gang || a.gangResident?.gang;
const validGang = (value:unknown):value is GangId => value==='malwa'||value==='sarafa';
let sequence=0;
const uid = (prefix:string) => `${prefix}-${Date.now().toString(36)}-${(++sequence).toString(36)}`;

export function gangNight(at:number):boolean {const minute=((at%1440)+1440)%1440;return minute>=1200||minute<360;}
export function gangNightId(at:number):number {return Math.floor((at-1200)/1440);}
/** Calendar day whose gang night (20:00-06:00) has most recently ended. Daily production/sales/wages settle at dawn for that night, never instantly on load or on the first tick of a day. */
export function gangEconomyDueDay(at:number):number {return Math.floor((at-1800)/1440);}

export function ensureGangState(state:WorldState):GangState {
  const gangs=state.gangs ||= {factions:{} as GangState['factions']};
  for(const id of ['malwa','sarafa'] as const){
    const saved=gangs.factions[id];
    if(!saved)gangs.factions[id]={heat:0,discovered:false,lastActivityAt:state.minutes,night:gangNightId(state.minutes),budget:12000,stock:24,reservedBudget:0,lastEconomyDay:gangEconomyDueDay(state.minutes)};
    else if(saved.lastEconomyDay===undefined)saved.lastEconomyDay=gangEconomyDueDay(state.minutes);
  }
  return gangs;
}
export function gangStatus(state:WorldState,actor:Actor) {
  const night=gangNightId(state.minutes),gang=memberGang(actor);
  const quota=actor.gangQuota?.night===night?actor.gangQuota:{night,lab:0,sale:0,clash:0};
  return {night,active:gangNight(state.minutes),gang,member:!!gang,quota,
    faction:gang?state.gangs?.factions[gang]:undefined,mission:actor.gangMission,nextReset:(night+1)*1440+1200};
}

export interface GangHooks {
  goal(actor:Actor,zone:string,point:Point,activity:string):void;
  stop(id:string):void;
  transaction(actor:Actor,amount:number,reason:string,incomeKind?:'mission'):void;
  say(id:string,text:string):void;
  crime(actor:Actor,kind:string,targetId?:string):boolean;
  heat(gang:GangId,amount:number):void;
  startClash?(actor:Actor):{id:string;targetId:string;point:Point}|undefined;
  clashComplete?(actor:Actor,mission:GangMission):boolean;
  gateUsed?(actor:Actor,gang:GangId):void;
}

/** All recruitment, stock, escrow and wages are settled by the simulation. */
export class GangService {
  constructor(private state:WorldState,private hooks:GangHooks){ensureGangState(state);}
  private actors(){return [...Object.values(this.state.players),...Object.values(this.state.npcs)];}
  private props(zone:string){return this.state.furniture[zone] || building(zone)?.interior.props || [];}
  private near(actor:Actor,other:Actor|undefined,radius=3){return !!other&&actor.zone===other.zone&&distance(actor,other)<=radius&&healthy(other,this.state.minutes)&&lineOfSight(actor.zone,actor,other,this.props(actor.zone));}
  private atRecruiter(actor:Actor,gang:GangId){
    const leader=this.state.npcs[GANGS[gang].leaderId];
    return this.near(actor,leader)||gangNight(this.state.minutes)&&actor.zone==='town'&&distance(actor,GANGS[gang].entrance)<=3;
  }
  private atContact(actor:Actor,gang:GangId){
    if(this.near(actor,this.state.npcs[GANGS[gang].leaderId]))return true;
    return actor.zone===GANGS[gang].roomId&&this.props(actor.zone).some(prop=>prop.id.endsWith(':stash')&&propDistance(actor,prop)<=2.5);
  }
  private problem(actor:Actor){
    if(this.state.speed<=0)return 'The shared town is paused.';
    if(this.state.players[actor.id] && !actor.online)return 'Reconnect before taking gang work.';
    if(!healthy(actor,this.state.minutes))return 'Recover or finish your sentence before gang work.';
    if(actor.vehicle)return 'Park and leave your vehicle first.';
    if(actor.taskUntil)return 'Finish your current work task first.';
    if(actor.needs.energy<12||actor.needs.hunger<10)return 'Eat and rest before gang work.';
  }
  command(actor:Actor,command:Command):string|undefined {
    if(!['gangRecruit','gangJob','gangGate','gangLeave'].includes(command.type))return;
    // Cancelling a commitment grants no work, travel or reward, and must remain
    // possible when the player is hungry, tired, in a vehicle or doing a task.
    if(command.type==='gangLeave'||command.type==='gangJob'&&command.action==='cancel'){
      if(this.state.speed<=0)return 'The shared town is paused.';
      if(this.state.players[actor.id]&&!actor.online)return 'Reconnect before changing your gang commitments.';
      if(actor.jailUntil>this.state.minutes||actor.hospitalUntil>this.state.minutes||actor.needs.health<6)return 'Recover or finish your sentence before changing your gang commitments.';
      return command.type==='gangLeave'?this.leave(actor):this.cancel(actor,'Gang task cancelled.');
    }
    // Exiting never requires energy or another paid task to be completed.
    if(command.type==='gangGate'&&command.action==='leave'){
      if(this.state.speed<=0)return 'The shared town is paused.';
      if(this.state.players[actor.id]&&!actor.online)return 'Reconnect before leaving the hideout.';
      if(actor.jailUntil>this.state.minutes||actor.hospitalUntil>this.state.minutes||actor.needs.health<6)return 'Recover or finish your sentence before travelling.';
      return this.gate(actor,command);
    }
    const problem=this.problem(actor);if(problem)return problem;
    if(command.type==='gangGate')return this.gate(actor,command);
    if(command.type==='gangRecruit')return this.recruit(actor,command);
    if(command.action==='complete')return this.complete(actor);
    if(command.action!=='accept')return 'Choose a gang job or complete your current job.';
    const kind=command.kind;if(kind!=='lab'&&kind!=='sale'&&kind!=='clash')return 'Choose lab work, a sale or a gang clash.';
    return this.accept(actor,kind);
  }
  private recruit(actor:Actor,command:Command):string {
    if(!validGang(command.gangId))return 'Choose Malwa Riders or Sarafa Crew.';
    const gang=command.gangId,group=GANGS[gang],leader=this.state.npcs[group.leaderId],action=command.action;
    if(actor.gangCareer)return 'Leave your current gang before applying to another.';
    if(actor.gangMission)return 'Complete or cancel your current gang task first.';
    const record=actor.gangRecruitment?.[gang];
    if(action==='start'){
      if(!gangNight(this.state.minutes))return 'Meet the recruiter at the secret hatch after 20:00.';
      if(!this.atRecruiter(actor,gang))return 'Meet the recruiter in person at the marked street meeting point after 20:00.';
      if(record?.status==='invited')return 'Your invitation is ready. Joining ends your legal job; rent and existing debts remain.';
      if(record&&record.expiresAt>this.state.minutes)return 'Finish your introductory delivery first.';
      if(Object.values(actor.gangRecruitment||{}).some(entry=>entry&&entry.status!=='invited'&&entry.expiresAt>this.state.minutes))return 'Finish the introductory delivery you already accepted first.';
      const associate=Object.values(this.state.npcs).find(n=>n.gang===gang&&!n.gangResident&&healthy(n,this.state.minutes));
      if(!associate)return 'The contact is unavailable. Try another night.';
      // Replacing an expired saved introduction can happen before the next tick.
      // Clear its old parcel first so the replacement never duplicates it.
      this.expireIntroductions(actor);
      actor.gangRecruitment ||= {};
      actor.gangRecruitment[gang]={status:'accepted',startedAt:this.state.minutes,expiresAt:this.state.minutes+1440,targetId:associate.id};
      actor.inventory[INTRO_PACKAGE]=(actor.inventory[INTRO_PACKAGE]||0)+1;
      this.contact(actor,leader!);
      this.contact(actor,associate);
      return `Introductory job: take this sealed parcel to ${associate.name}, then return to ${leader!.name}. You have one game day. No membership or pay has been granted yet.`;
    }
    if(!record)return 'Ask the recruiter for an introductory delivery first.';
    if(record.status!=='invited'&&record.expiresAt<=this.state.minutes)return 'The introductory delivery expired. Ask the recruiter again.';
    if(action==='deliver'){
      if(record.status==='accepted'){
        const target=this.state.npcs[record.targetId];
        // Recruitment contacts can stand beside large furniture; proximity is
        // enough for a handoff even when the prop blocks the LOS ray.
        if(!target||actor.zone!==target.zone||distance(actor,target)>3||!healthy(target,this.state.minutes))return 'Meet the marked contact in person to hand over the introductory parcel.';
        if(!(actor.inventory[INTRO_PACKAGE]>0))return 'The introductory parcel is missing. Return to the recruiter after this job expires.';
        actor.inventory[INTRO_PACKAGE]--;record.status='delivered';
        return 'Parcel handed over. Return to your recruiter for an invitation.';
      }
      if(!this.atRecruiter(actor,gang))return 'Return to your recruiter at the marked street meeting point.';
      record.status='invited';actor.discoveredGangs ||= [];
      if(!actor.discoveredGangs.includes(gang))actor.discoveredGangs.push(gang);
      return `Invitation earned: ${group.name}. Joining ends your normal job, but your home, rent, debt and police record remain. Accept Join gang to start this full-time career.`;
    }
    if(action==='join'){
      if(record.status!=='invited')return 'Complete the introduction and earn an invitation first.';
      if(!this.atRecruiter(actor,gang))return 'Meet your recruiter at the marked street meeting point to accept membership.';
      // Career progress and sanctions remain available when returning to legal work.
      if(actor.employment){actor.previousEmployment=structuredClone(actor.employment);if(actor.employment.rewards){actor.careerProgress ||= {};actor.careerProgress[actor.employment.role]=actor.employment.rewards;}}
      delete actor.role;delete actor.employment;delete actor.workplaceMessages;
      delete actor.delivery;delete actor.deliveryTrip;delete actor.deliveryVehicleId;
      actor.gang=gang;actor.gangCareer={gang,joinedAt:this.state.minutes};
      actor.job=`${group.name} member`;actor.workplace=group.roomId;actor.shift=[1200,1800];actor.workdays=7;actor.salary=0;
      actor.taskProgress=0;giveGangOutfit(actor,gang);syncWorkOutfit(actor,this.state.minutes);this.hooks.stop(actor.id);
      return `Joined ${group.name}. Your legal employment has ended. Work 20:00–06:00 through Underworld; your home, rent, debt and police record remain unchanged.`;
    }
    return 'Choose an introductory job, deliver the parcel or accept your invitation.';
  }
  private contact(actor:Actor,npc:Actor){
    if(!actor.contacts.includes(npc.id))actor.contacts.push(npc.id);
    if(!npc.contacts.includes(actor.id))npc.contacts.push(actor.id);
    actor.relationships[npc.id] ||= {trust:35,affection:5,attraction:0,status:'gang contact',memories:['Met through an underworld introduction.']};
    npc.relationships[actor.id] ||= {trust:35,affection:5,attraction:0,status:'gang contact',memories:['Met through an underworld introduction.']};
  }
  private expireIntroductions(actor:Actor){
    if(!actor.gangRecruitment)return;
    for(const [id,record] of Object.entries(actor.gangRecruitment))if(record&&record.status!=='invited'&&record.expiresAt<=this.state.minutes){
      if(record.status==='accepted'&&actor.inventory[INTRO_PACKAGE]>0)actor.inventory[INTRO_PACKAGE]--;
      delete actor.gangRecruitment![id as GangId];
    }
  }
  private leave(actor:Actor):string {
    if(!actor.gangCareer){delete actor.gang;return 'You left your old gang association. Existing relationships and police records remain.';}
    if(actor.gangMission)this.cancel(actor,'Gang job abandoned.');
    delete actor.gangCareer;delete actor.gang;actor.job='Unemployed';actor.workplace='';actor.workdays=0;actor.salary=0;delete actor.shift;
    this.hooks.stop(actor.id);actor.activity='Left the gang';
    return 'You left the gang. Your home, bills, career progress and criminal record remain. Apply for legal work in WorkPlace.';
  }
  private gate(actor:Actor,command:Command):string {
    const current=(Object.values(GANGS) as typeof GANGS[GangId][]).find(group=>group.roomId===actor.zone);
    if(command.action==='leave'){
      if(!current)return 'You are not inside a gang hideout.';
      const stairs=this.props(actor.zone).find(prop=>prop.id.endsWith(':stairs'));
      if(!stairs||propDistance(actor,stairs)>3)return 'Move beside the underground stairs to leave.';
      if(actor.gangMission?.kind==='lab')this.cancel(actor,'Lab task cancelled when leaving the hideout.');
      this.hooks.gateUsed?.(actor,current.id);
      this.hooks.stop(actor.id);actor.zone='town';Object.assign(actor,current.entrance);actor.activity='Leaving the underground hideout';
      return 'You climbed back into the alley.';
    }
    if(command.action!=='enter'||!validGang(command.gangId))return 'Choose a gang entrance.';
    const gang=command.gangId,group=GANGS[gang];
    if(memberGang(actor)!==gang||!actor.discoveredGangs?.includes(gang))return 'Only invited members may use this secret hatch.';
    if(actor.zone!=='town'||distance(actor,group.entrance)>2)return 'Stand beside your gang’s secret hatch.';
    const room=building(group.roomId);if(!room)return 'This hideout is unavailable.';
    this.hooks.gateUsed?.(actor,gang);
    this.hooks.stop(actor.id);actor.zone=room.id;Object.assign(actor,room.interior.spawn);actor.activity='Inside the underground hideout';
    return `Entered ${group.name} underground base.`;
  }
  private quota(actor:Actor){
    const night=gangNightId(this.state.minutes);
    if(actor.gangQuota?.night!==night)actor.gangQuota={night,lab:0,sale:0,clash:0};
    return actor.gangQuota;
  }
  private availableBuyer(actor:Actor,gang:GangId):Actor|undefined {
    return Object.values(this.state.npcs).filter(buyer=>!buyer.gangResident&&buyer.id!==actor.id&&buyer.job!=='Police officer'&&buyer.gang!==gang&&healthy(buyer,this.state.minutes)&&buyer.cash>=GANG_SALE_PRICE&&buyer.zone==='town'
      &&!this.actors().some(other=>other.gangMission?.targetId===buyer.id))
      .sort((a,b)=>distance(actor.zone==='town'?actor:GANGS[gang].entrance,a)-distance(actor.zone==='town'?actor:GANGS[gang].entrance,b))[0];
  }
  private accept(actor:Actor,kind:GangJobKind):string {
    const gang=memberGang(actor);if(!gang)return 'Join a gang career before taking gang jobs.';
    if(!gangNight(this.state.minutes))return 'Gang jobs operate from 20:00 until 06:00.';
    if(actor.gangMission)return 'Complete or cancel your current gang job first.';
    if(kind!=='lab'&&!this.atContact(actor,gang))return 'Meet your leader or stand beside your base’s supply counter.';
    const quota=this.quota(actor),job=GANG_JOBS[kind],faction=ensureGangState(this.state).factions[gang];
    const role=(actor as any).gangApp?.role as string|undefined;
    const roleMatch=(kind==='lab'&&role==='produce')||(kind==='sale'&&role==='sell');
    const limit=job.limit+(roleMatch?1:0), pay=roleMatch?Math.round(job.pay*1.25):job.pay;
    if(quota[kind]>=limit)return `Your nightly ${job.name.toLowerCase()} limit is ${limit}${roleMatch?' (role bonus included)':''}. It resets at 20:00, including across gang changes.`;
    if(faction.raid&&faction.raid.status!=='resolved')return 'Your base is under police pressure. Jobs resume after the raid ends.';
    if(faction.budget<pay)return 'The gang cannot fund another reward tonight.';
    const mission:GangMission={id:uid('gang-job'),kind,gang,night:quota.night,startedAt:this.state.minutes,expiresAt:(quota.night+1)*1440+360,reward:pay,progress:0,package:false,buyerReserved:0};
    if(kind==='lab'){
      const station=this.props(GANGS[gang].roomId).find(prop=>prop.id.endsWith(':lab'));
      if(actor.zone!==GANGS[gang].roomId||!station||propDistance(actor,station)>2.5)return 'Stand beside the drug-lab workbench inside your hideout.';
      mission.stationId=station.id;
    }else if(kind==='sale'){
      if(actor.zone!==GANGS[gang].roomId||!this.props(actor.zone).some(prop=>prop.id.endsWith(':stash')&&propDistance(actor,prop)<=2.5))return 'Collect sale packages at your underground supply counter.';
      if(faction.stock<1)return 'The shared drug-package stock is empty. Finish lab work first.';
      const buyer=this.availableBuyer(actor,gang);if(!buyer)return 'No adult buyer has enough available cash nearby. Try later tonight.';
      mission.targetId=buyer.id;mission.package=true;mission.buyerReserved=GANG_SALE_PRICE;
      faction.stock--;actor.inventory[GANG_PACKAGE]=(actor.inventory[GANG_PACKAGE]||0)+1;
      this.hooks.transaction(buyer,-GANG_SALE_PRICE,'Gang purchase escrow');
    }else{
      const clash=this.hooks.startClash?.(actor);if(!clash)return 'No rival clash is available. Try when healthy crews are on the streets.';
      mission.clashId=clash.id;mission.targetId=clash.targetId;
    }
    quota[kind]++;faction.budget-=pay;faction.reservedBudget+=pay;actor.gangMission=mission;
    actor.activity=kind==='lab'?'Working in the drug lab':kind==='sale'?'Carrying a gang drug package':'Joining a gang clash';
    this.hooks.stop(actor.id);this.hooks.heat(gang,kind==='clash'?2:0); // hidden lab/stash work is unwitnessed; heat comes from public crimes
    return kind==='lab'?`Lab task started. Stay at this workbench for 20 game minutes; reward ₹${pay}${roleMatch?' (produce role bonus)':''}.`:
      kind==='sale'?`Package collected. Meet ${this.state.npcs[mission.targetId!].name} in person and complete the handoff for ₹${pay}${roleMatch?' (sell role bonus)':''}.`:
      `Gang clash accepted. Take part in the marked fight, then return to your gang contact for ₹${pay}.`;
  }
  private complete(actor:Actor):string {
    const mission=actor.gangMission;if(!mission)return 'You have no active gang job.';
    if(memberGang(actor)!==mission.gang)return this.cancel(actor,'Gang membership changed; the task failed.');
    if(!gangNight(this.state.minutes)||mission.expiresAt<=this.state.minutes)return this.cancel(actor,'The night ended; the job expired without pay.');
    if(mission.kind==='lab')return 'Lab work completes after twenty actual minutes beside the workstation.';
    if(mission.kind==='sale'){
      const buyer=this.state.npcs[mission.targetId!];
      if(!buyer||!healthy(buyer,this.state.minutes))return this.cancel(actor,'The buyer is unavailable. The reserved payment was refunded.');
      if(!this.near(actor,buyer))return 'Meet your marked buyer in person to hand over the package.';
      if(!(actor.inventory[GANG_PACKAGE]>0))return this.cancel(actor,'Your package is missing. No sale was paid.');
      actor.inventory[GANG_PACKAGE]--;mission.package=false;mission.buyerReserved=0;
      const faction=ensureGangState(this.state).factions[mission.gang];
      faction.budget+=GANG_SALE_PRICE; // no cap: sale revenue must not vanish
      this.hooks.heat(mission.gang,1);this.hooks.crime(actor,'drug sale',buyer!.id);
      return this.pay(actor,mission);
    }
    if(!this.atContact(actor,mission.gang))return 'Return to your gang contact after the confrontation.';
    if(!this.hooks.clashComplete?.(actor,mission))return 'The assigned confrontation is not complete. You must personally participate and survive.';
    return this.pay(actor,mission);
  }
  private pay(actor:Actor,mission:GangMission):string {
    // Clear first so subsequent commands or reloads cannot pay the same job.
    delete actor.gangMission;actor.taskProgress=0;actor.activity='Gang job completed';
    const faction=ensureGangState(this.state).factions[mission.gang];
    faction.reservedBudget=Math.max(0,faction.reservedBudget-mission.reward);
    this.hooks.transaction(actor,mission.reward,`Gang ${mission.kind} job completed`,'mission');
    const message=`Gang job complete. Earned ₹${mission.reward}.`;this.hooks.say(actor.id,message);return message;
  }
  cancel(actor:Actor,reason='Gang task cancelled.'):string {
    const mission=actor.gangMission;if(!mission)return 'You have no active gang job.';
    const faction=ensureGangState(this.state).factions[mission.gang];
    // A confiscated or lost parcel cannot reappear in stock on cancellation.
    if(mission.package&&actor.inventory[GANG_PACKAGE]>0){
      actor.inventory[GANG_PACKAGE]--;
      if(actor.zone===GANGS[mission.gang].roomId&&this.atContact(actor,mission.gang))faction.stock=Math.min(60,faction.stock+1);
    }
    const buyer=mission.targetId?this.state.npcs[mission.targetId]:undefined;
    if(mission.buyerReserved&&buyer)this.hooks.transaction(buyer,mission.buyerReserved,'Gang purchase escrow refunded');
    faction.reservedBudget=Math.max(0,faction.reservedBudget-mission.reward);
    if(faction.night===mission.night)faction.budget+=mission.reward;
    delete actor.gangMission;actor.taskProgress=0;actor.activity='Gang task cancelled';this.hooks.say(actor.id,reason);
    return reason+' No reward was paid; the accepted job still uses its nightly allowance.';
  }
  tick(minutes:number):void {
    if(minutes<=0||this.state.speed<=0)return;
    const gangs=ensureGangState(this.state),night=gangNightId(this.state.minutes);
    for(const faction of Object.values(gangs.factions))if(faction.night!==night){faction.night=night;} const day=Math.floor(this.state.minutes/1440);const allActors=this.actors();for(const [gid,faction] of Object.entries(gangs.factions)){const members=allActors.filter(a=>a.gangResident?.gang===gid);const dueDay=gangEconomyDueDay(this.state.minutes);if(dueDay>(faction.lastEconomyDay??dueDay)){const buyers=allActors.filter(a=>!a.gangResident&&!a.online&&a.cash>=600&&a.zone!==a.workplace&&!((a.engagedUntil??0)>this.state.minutes)).sort((x,y)=>((x.id.length+dueDay)%9)-((y.id.length+dueDay)%9)).slice(0,20);settleGangDay(gid,faction as any,members,buyers,dueDay,(a,amt,r)=>this.hooks.transaction(a,amt,r),(faction as any).aiExportTarget,{exportHandled:true,exportSold:(faction as any).lastExportNight===dueDay?(faction.lastExport??0):0});}}const aid=(this.state as any).communityAid;
    // Physical heist: one shared run per gang/day. Members + police travel
    // to Community Aid Bhavan and the raid resolves once at 21:00 (or 45 min
    // after a late start) — loot leaves the fund exactly once, so a player
    // participant's share comes out of the gang budget, never double-dipped.
    const runs=((this.state as any).heistRuns??={}) as Record<string,any>;
    for(const [gid,faction] of Object.entries(gangs.factions)){
      const members=allActors.filter(a=>a.gangResident?.gang===gid);
      const key=gid+':'+day; let run=runs[key];
      if(!run&&aid){const heist=planHeist(gid,day,aid.balance??0);
        if(heist){run=runs[key]={gang:gid,day,gangWins:heist.gangWins,policeCount:heist.policeCount,loot:heist.loot,finePerMember:heist.finePerMember,stage:'gather',resolveAt:Math.max(day*1440+1260,this.state.minutes+45),participants:[],settled:false};
          (faction as any).lastHeistDay=day;(faction as any).lastHeist=heist;}}
      if(!run||run.settled)continue;
      const door=building('community_aid')!.door;
      if(run.stage==='gather'&&this.state.minutes>=run.resolveAt-30){
        run.stage='raid';
        members.slice(0,3).forEach((m,i)=>{this.hooks.goal(m,'town',{x:door.x-3+i,y:door.y+2},'Heist — Community Aid Bhavan raid');});
        Object.values(this.state.npcs).filter(a=>a.job==='Police officer').slice(0,Math.min(run.policeCount,6)).forEach((o,i)=>{this.hooks.goal(o,'town',{x:door.x+3,y:door.y+2+i},'Heist response — Community Aid Bhavan');o.speech={text:'Police! Hathiyaar phenko!',until:this.state.minutes+3};});
      }
      if(this.state.minutes<run.resolveAt)continue;
      run.settled=true;run.stage='done';
      const officers=Object.values(this.state.npcs).filter(a=>a.job==='Police officer').slice(0,3);
      members.slice(0,3).forEach((m,i)=>{const o=officers[i%Math.max(1,officers.length)];if(o)recordBurst(this.state,{...m,x:door.x-3+i,y:door.y+2,zone:'town'} as Actor,{...o,x:door.x+3,y:door.y+2+i*.5} as Actor,{shots:3,hits:0,side:'gang',zone:'town'});m.activity='Gang fight - firing at police';});
      officers.forEach((o,i)=>{const m=members[i%Math.max(1,members.length)];if(m){recordBurst(this.state,{...o,x:door.x+3,y:door.y+2+i*.5,zone:'town'} as Actor,{...m,x:door.x-3+i,y:door.y+2} as Actor,{shots:3,hits:run.gangWins?0:1,damagePerHit:3,side:'police',zone:'town',delayBaseMs:420});o.activity='Police - firing back from cover';}});
      const present=(a:Actor)=>a.zone==='community_aid'||(a.zone==='town'&&distance(a,door)<14);
      if(run.gangWins){
        const loot=Math.min(run.loot,Math.max(0,(aid?.balance??0)-0));
        if(aid)aid.balance-=loot; faction.budget+=loot; run.lootPaid=loot;
        for(const pid of run.participants||[]){const p=this.state.players[pid];if(!p||!present(p))continue;
          const share=Math.floor(loot/Math.max(1,members.length+1));
          faction.budget-=share;p.wanted=Math.min(5,(p.wanted||0)+1);
          this.hooks.transaction(p,share,'Heist loot share');
          this.hooks.say(pid,`Heist succeeded at Community Aid Bhavan. Your share is ₹${share}. Wanted level increased.`);}
      }else{
        for(const m of members){const fine=Math.min(run.finePerMember,Math.max(0,m.cash));if(fine>0)this.hooks.transaction(m,-fine,'Heist fine');if(aid)aid.balance+=fine;m.jailUntil=this.state.minutes+1440;}
        for(const pid of run.participants||[]){const p=this.state.players[pid];if(!p||!present(p))continue;
          p.wanted=Math.min(5,Math.max(4,(p.wanted||0)+2));
          const courtCase=openCourtCase(p,this.state.minutes,run.finePerMember,1440,{source:'heist',charges:['Armed Heist','Gang Syndicate']});
          p.wanted=0;p.jailUntil=this.state.minutes+1440;p.zone='police';p.activity='In police custody — Adalat hearing pending';
          this.hooks.say(pid,`Heist failed — police ne gher liya. Adalat hearing: Armed Heist · ${courtCase.wantedStars}★ · fine ₹${courtCase.fine}. Police app me bail/lawyer/guilty chuno.`);}
      }
    }
    for(const actor of allActors){
      this.expireIntroductions(actor);
      // A crew order reserves the same wage and nightly allowance as a player
      // contract. Merely joining its roster never counts as paid participation.
      if(actor.gangResident&&actor.gangResident.duty!=='leader'&&onShift(actor,this.state.minutes)&&!actor.gangMission&&healthy(actor,this.state.minutes)&&!actor.urgentNeed){
        const clash=gangs.clashes?.find(item=>item.status!=='resolved'&&item.actorIds.includes(actor.id));
        const gang=actor.gangResident.gang,faction=gangs.factions[gang],quota=this.quota(actor);
        if(clash&&quota.clash<GANG_JOBS.clash.limit&&faction.budget>=GANG_JOBS.clash.pay&&gangNight(this.state.minutes)){
          const enemy=clash.actorIds.map(id=>this.state.npcs[id]).find(other=>other&&memberGang(other)!==gang);
          actor.gangMission={id:uid('gang-job'),kind:'clash',gang,night:quota.night,startedAt:this.state.minutes,
            expiresAt:(quota.night+1)*1440+360,reward:GANG_JOBS.clash.pay,clashId:clash.id,targetId:enemy?.id,
            progress:0,package:false,buyerReserved:0};
          quota.clash++;faction.budget-=GANG_JOBS.clash.pay;faction.reservedBudget+=GANG_JOBS.clash.pay;
        }
      }
      const mission=actor.gangMission;if(!mission)continue;
      if(actor.gangResident&&!onShift(actor,this.state.minutes)){this.cancel(actor,'Your duty ended; the crew task was handed back.');continue;}
      if(mission.expiresAt<=this.state.minutes||!gangNight(this.state.minutes)){this.cancel(actor,'Gang job expired at dawn.');continue;}
      if(memberGang(actor)!==mission.gang){this.cancel(actor,'Gang membership changed; the task failed.');continue;}
      if(!healthy(actor,this.state.minutes)){this.cancel(actor,'Injury or custody interrupted the gang job.');continue;}
      if(mission.kind==='sale'){
        const buyer=this.state.npcs[mission.targetId!];
        if(!buyer||!healthy(buyer,this.state.minutes)){this.cancel(actor,'The buyer is unavailable. The reserved payment was refunded.');continue;}
        if(!(actor.inventory[GANG_PACKAGE]>0)){this.cancel(actor,'Your package is missing. No sale was paid.');continue;}
      }
      if(this.state.players[actor.id]&&!actor.online)continue;
      if(actor.urgentNeed)continue;
      if(mission.kind==='lab'){
        const station=this.props(actor.zone).find(prop=>prop.id===mission.stationId);
        if(actor.zone!==GANGS[mission.gang].roomId||!station||propDistance(actor,station)>3||actor.vehicle){this.cancel(actor,'Lab task cancelled: stay beside the workstation.');continue;}
        mission.progress=Math.min(20,mission.progress+minutes);actor.taskProgress=mission.progress/20*100;actor.activity='Working in the drug lab';
        if(mission.progress>=20){gangs.factions[mission.gang].stock=Math.min(60,gangs.factions[mission.gang].stock+(((actor as any).gangApp?.role==='produce')?3:2));this.hooks.crime(actor,'drug production');this.pay(actor,mission);} // hidden-base lab work: no heat unless police enter
      }
    }
  }
  /** Called after needs and rest checks: gangs never override medical care or sleep. */
  think(actor:Actor):boolean {
    const resident=actor.gangResident;if(!resident)return false;
    const gang=resident.gang,group=GANGS[gang];
    if(!gangNight(this.state.minutes)||!onShift(actor,this.state.minutes))return false;
    if(!healthy(actor,this.state.minutes)||actor.urgentNeed)return false;
    const mission=actor.gangMission;
    if(mission){
      if(mission.kind==='lab')return true;
      const target=mission.targetId?this.state.npcs[mission.targetId]:undefined;
      if(mission.kind==='sale'){
        if(this.near(actor,target))this.complete(actor);
        else if(target)this.hooks.goal(actor,target.zone,{x:target.x,y:target.y},'Meeting a drug buyer');
        else this.cancel(actor,'The buyer became unavailable.');
        return true;
      }
      if(mission.kind==='clash'){
        const clash=this.state.gangs?.clashes?.find(item=>item.id===mission.clashId);
        if(!clash||clash.status==='resolved'){
          if(!this.hooks.clashComplete?.(actor,mission)){this.cancel(actor,'The gang clash ended without qualifying paid participation.');return true;}
          const counter=this.props(group.roomId).find(prop=>prop.id.endsWith(':stash'));
          if(this.atContact(actor,gang)&&actor.zone===group.roomId)this.complete(actor);
          else if(counter)this.hooks.goal(actor,group.roomId,standAt(group.roomId,{x:counter.x+.5,y:counter.y+(counter.h||1)+.7},this.props(group.roomId)),'Returning for gang clash payment');
          else this.cancel(actor,'The gang payment counter is unavailable.');
        }
        return true;
      }
      return true;
    }
    if(resident.duty==='leader'){
      // The visible night recruiter introduces players without exposing the base.
      this.hooks.goal(actor,'town',group.entrance,'Meeting gang recruits');return true;
    }
    if(resident.duty==='enforcer'){
      const rank=Number(actor.id.match(/(\d+)$/)?.[1]||1)-1;
      const stops=gang==='malwa'?[{x:190,y:94},{x:188,y:100},{x:196,y:100},{x:190,y:90}]:[{x:112,y:74},{x:116,y:74},{x:126,y:74},{x:129,y:70}];
      const stop=stops[(Math.floor(this.state.minutes/8)+rank)%stops.length];
      this.hooks.goal(actor,'town',standAt('town',stop),'Patrolling gang territory');return true;
    }
    const quota=this.quota(actor),kind=resident.duty==='lab'?'lab':'sale';
    if(quota[kind]>=GANG_JOBS[kind].limit){this.hooks.goal(actor,group.roomId,{x:12,y:12},'Resting at the gang base');return true;}
    const prop=this.props(group.roomId).find(p=>p.id.endsWith(kind==='lab'?':lab':':stash'));
    if(!prop)return true;
    if(actor.zone===group.roomId&&propDistance(actor,prop)<=2.5){
      // Lab benches also count as a nearby base contact for resident work.
      const result=this.accept(actor,kind);
      if(!actor.gangMission)actor.activity=result;
    }else this.hooks.goal(actor,group.roomId,standAt(group.roomId,{x:prop.x+.5,y:prop.y+(prop.h||1)+.7},this.props(group.roomId)),kind==='lab'?'Going to the drug lab':'Collecting a gang package');
    return true;
  }
}
