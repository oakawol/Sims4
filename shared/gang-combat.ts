import type { Actor, Point, WorldState } from './types';
import { GANGS, type GangId } from './gang-world';
import type { GangClash, GangMission } from './gang-types';
import { ensureGangState, gangNight, gangNightId } from './gangs';
import { building } from './world';
import { lineOfSight } from './pathfinding';
import { npcNeedsRecovery } from './npc-needs';
import { onShift } from './work';

export const GANG_PATROL_HEAT=30;
export const GANG_RAID_HEAT=60;
const sites:Point[]=[{x:79,y:43.8},{x:68,y:55.5},{x:95,y:59}];
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const living=(a:Actor,at:number)=>a.needs.health>25&&a.jailUntil<=at&&a.hospitalUntil<=at&&a.online!==false;
let sequence=0;
interface CombatHooks {
  goal(actor:Actor,zone:string,point:Point,activity:string):void;
  stop(id:string):void;
  injure(actor:Actor,damage:number,reason:string):void;
  crime(actor:Actor,kind:string,targetId?:string):boolean;
  arrest(actor:Actor):void;
  visible(observer:Actor,target:Actor):boolean;
  news(title:string,body:string):void;
}

/** Saved clashes and physical police activity share the ordinary town clock. */
export class GangCombat {
  constructor(private state:WorldState,private hooks:CombatHooks){ensureGangState(state);}
  private get data(){return this.state.gangs!;}
  private actors(){return [...Object.values(this.state.players),...Object.values(this.state.npcs)];}
  private actor(id:string){return this.state.players[id]||this.state.npcs[id];}
  private faction(a:Actor):GangId|undefined{return a.gangCareer?.gang||a.gangResident?.gang;}
  private props(zone:string){return this.state.furniture[zone]||building(zone)?.interior.props||[];}
  heat(id:GangId,amount:number){
    const faction=this.data.factions[id];
    faction.heat=Math.max(0,Math.min(100,faction.heat+amount));
    if(amount>0)faction.lastActivityAt=this.state.minutes;
  }
  busy(actor:Actor):boolean{
    return this.assigned(actor);
  }
  private assigned(actor:Actor,ownPatrol?:GangId):boolean{
    return !!this.data.clashes?.some(clash=>clash.status!=='resolved'&&clash.actorIds.includes(actor.id))
      ||Object.entries(this.data.factions).some(([id,faction])=>id!==ownPatrol&&faction.patrolOfficerId===actor.id&&(faction.patrolUntil??0)>this.state.minutes)
      ||Object.values(this.data.factions).some(faction=>faction.raid&&faction.raid.status!=='resolved'&&faction.raid.officerIds.includes(actor.id));
  }
  private officerAvailable(a:Actor,ownPatrol?:GangId){
    return a.job==='Police officer'&&living(a,this.state.minutes)&&!a.vehicle&&!npcNeedsRecovery(a)&&!this.assigned(a,ownPatrol)
      &&onShift(a,this.state.minutes,Object.keys(this.state.npcs).indexOf(a.id))
      &&!this.state.incidents.some(incident=>incident.responderId===a.id&&!['resolved','treated','extinguished'].includes(incident.status));
  }
  startClash(actor?:Actor):{id:string;targetId:string;point:Point}|undefined{
    if(!gangNight(this.state.minutes))return;
    const active=this.data.clashes?.find(clash=>clash.status!=='resolved');
    if(active){
      const enemy=actor&&active.actorIds.map(id=>this.actor(id)).find(other=>other&&this.faction(other)!==this.faction(actor)&&living(other,this.state.minutes)
        &&(!other.gangResident||onShift(other,this.state.minutes)&&!npcNeedsRecovery(other)));
      if(actor&&enemy)return {id:active.id,targetId:enemy.id,point:active.point};
      return;
    }
    const crews=(['malwa','sarafa'] as GangId[]).map(id=>Object.values(this.state.npcs).filter(a=>a.gangResident?.gang===id&&a.gangResident.duty==='enforcer'
      &&onShift(a,this.state.minutes)&&living(a,this.state.minutes)&&!a.wanted&&!a.gangMission&&!npcNeedsRecovery(a)&&!this.busy(a)).slice(0,2));
    if(crews.some(crew=>!crew.length))return;
    const night=gangNightId(this.state.minutes),point=sites[Math.abs(Math.floor(this.state.minutes/90))%sites.length];
    const clash:GangClash={id:`clash-${night}-${Math.floor(this.state.minutes)}-${++sequence}`,night,point:{...point},actorIds:crews.flat().map(a=>a.id),
      startedAt:this.state.minutes,expiresAt:this.state.minutes+70,status:'travelling',participants:{},lastStrikeAt:this.state.minutes};
    (this.data.clashes||=[]).push(clash);this.data.nextClashAt=this.state.minutes+90;
    for(const a of crews.flat()){
      const offset=this.faction(a)==='malwa'?-1.5:1.5;
      this.hooks.goal(a,'town',{x:point.x+offset,y:point.y+a.id.length%2},'Travelling to rival gang confrontation');
    }
    this.hooks.news('Rival crews gather after dark','Gang members are moving toward a street confrontation. Nearby residents should leave the area.');
    if(actor){const enemy=crews.flat().find(other=>this.faction(other)!==this.faction(actor));if(enemy)return{id:clash.id,targetId:enemy.id,point:clash.point};}
  }
  recordHit(actor:Actor,target:Actor,damage:number){
    const clash=this.data.clashes?.find(item=>item.status!=='resolved'&&item.actorIds.includes(target.id));
    if(!clash||!Number.isFinite(damage)||damage<=0||!living(actor,this.state.minutes)||!living(target,this.state.minutes)
      ||actor.gangMission?.clashId!==clash.id||this.faction(actor)===this.faction(target)||actor.zone!=='town'||target.zone!=='town'||distance(actor,clash.point)>12)return;
    const progress=clash.participants[actor.id]||={damage:0,minutes:0};progress.damage+=Math.min(damage,target.needs.health);
    this.heat(this.faction(actor)!,3);
  }
  clashComplete(actor:Actor,mission:GangMission):boolean{
    const clash=this.data.clashes?.find(item=>item.id===mission.clashId),participation=clash?.participants[actor.id];
    return !!clash&&clash.status==='resolved'&&!!participation&&participation.minutes>=5&&participation.damage>=10&&living(actor,this.state.minutes);
  }
  flee(actor:Actor):boolean{
    if(!actor.gangFleeUntil||actor.gangFleeUntil<=this.state.minutes)return false;
    if(actor.gangResident||actor.job==='Police officer'||actor.job==='Paramedic'||actor.job==='Firefighter')return false;
    if(actor.zone===actor.home||actor.activity.startsWith('Fleeing gang violence')||actor.activity.includes('Fleeing gang violence'))return true;
    this.hooks.goal(actor,actor.home,building(actor.home)!.interior.spawn,'Fleeing gang violence');return true;
  }
  tick(minutes:number){
    if(minutes<=0||this.state.speed<=0)return;
    const at=this.state.minutes;
    this.data.lastHeatTick=at;
    // Expired patrol markers cannot reclaim officers already attending another
    // case, recovering, or assigned to the other gang's investigation.
    for(const id of ['malwa','sarafa'] as GangId[]){
      const faction=this.data.factions[id],officer=this.state.npcs[faction.patrolOfficerId||''];
      if(!officer||(faction.patrolUntil??0)<=at||!this.officerAvailable(officer,id)){
        delete faction.patrolOfficerId;delete faction.patrolUntil;
      }
    }
    for(const id of ['malwa','sarafa'] as GangId[]){
      const faction=this.data.factions[id];
      if(at-faction.lastActivityAt>60)this.heat(id,-minutes*.08);
      this.discover(id);
      this.pressure(id);
    }
    if(gangNight(at)&&at>=(this.data.nextClashAt??(Math.floor(at/1440)*1440+1230)))this.startClash();
    for(const clash of this.data.clashes||[])if(clash.status!=='resolved')this.fight(clash,minutes);
    this.data.clashes=(this.data.clashes||[]).filter(clash=>clash.status!=='resolved'||at-clash.startedAt<1440);
  }
  observeGate(member:Actor,id:GangId){
    const faction=this.data.factions[id];if(faction.discovered)return;
    const target={...member,zone:'town',...GANGS[id].entrance};
    if(Object.values(this.state.npcs).some(officer=>officer.job==='Police officer'&&living(officer,this.state.minutes)&&this.hooks.visible(officer,target))){
      faction.discovered=true;this.hooks.news('Police discover a concealed gang entrance',`Officers witnessed someone using a hidden ${GANGS[id].name} entrance.`);
    }
  }
  private discover(id:GangId){
    const faction=this.data.factions[id];if(faction.discovered)return;
    const gang=GANGS[id];
    const officers=Object.values(this.state.npcs).filter(a=>a.job==='Police officer'&&living(a,this.state.minutes));
    // Officers need to see an actual crew member using the hatch, or follow a
    // wanted gang suspect underground. Heat alone never reveals a secret room.
    for(const member of this.actors().filter(a=>this.faction(a)===id&&a.online!==false)){
      const followed=member.zone===gang.roomId&&member.wanted>0&&officers.some(officer=>officer.zone===gang.roomId);
      if(followed){faction.discovered=true;this.hooks.news('Police discover a concealed gang entrance',`Officers followed an identified suspect into the ${gang.name} hideout.`);return;}
    }
  }
  private pressure(id:GangId){
    const faction=this.data.factions[id],gang=GANGS[id],at=this.state.minutes;
    if(faction.raid&&faction.raid.status!=='resolved'){this.raid(id);return;}
    if(!gangNight(at))return;
    if(faction.heat>=GANG_RAID_HEAT&&faction.discovered&&faction.lastRaidNight!==gangNightId(at)){
      const assigned=faction.patrolOfficerId?this.state.npcs[faction.patrolOfficerId]:undefined;
      const officers=[...(assigned&&this.officerAvailable(assigned,id)?[assigned]:[]),
        ...Object.values(this.state.npcs).filter(a=>a.id!==assigned?.id&&this.officerAvailable(a))].slice(0,2);
      if(!officers.length)return;
      delete faction.patrolOfficerId;delete faction.patrolUntil;
      faction.lastRaidNight=gangNightId(at);
      faction.raid={id:`raid-${id}-${faction.lastRaidNight}`,night:faction.lastRaidNight,officerIds:officers.map(a=>a.id),startedAt:at,status:'approaching'};
      this.hooks.news('Police raid mobilised',`A police team is approaching the discovered ${gang.name} hideout.`);
      for(const officer of officers)this.hooks.goal(officer,'town',gang.entrance,'Approaching concealed gang entrance for raid');
      return;
    }
    if(faction.heat>=GANG_PATROL_HEAT&&at-(faction.lastPatrolAt??-1e9)>=60){
      const officer=Object.values(this.state.npcs).find(a=>this.officerAvailable(a));
      if(officer){faction.lastPatrolAt=at;faction.patrolOfficerId=officer.id;faction.patrolUntil=at+30;this.hooks.goal(officer,'town',gang.entrance,'Investigating reported nighttime gang activity');}
    }
  }
  private raid(id:GangId){
    const faction=this.data.factions[id],raid=faction.raid!,gang=GANGS[id],at=this.state.minutes;
    const officers=raid.officerIds.map(officerId=>this.state.npcs[officerId]).filter(a=>a&&living(a,at)&&!npcNeedsRecovery(a));
    if(!officers.length||at-raid.startedAt>100){this.endRaid(id);return;}
    const room=building(gang.roomId)!;
    for(const officer of officers){
      if(officer.zone!==gang.roomId){this.hooks.goal(officer,gang.roomId,room.interior.spawn,'Entering discovered gang hideout for raid');continue;}
      raid.status='searching';raid.enteredAt??=at;
      const suspects=this.actors().filter(a=>a.id!==officer.id&&a.zone===gang.roomId&&a.online!==false&&living(a,at));
      const suspect=suspects.filter(a=>((a.inventory.gang_drugs||0)>0||a.gangMission?.kind==='lab'&&a.gangMission.progress>0||a.wanted>0)
        &&this.hooks.visible(officer,a)).sort((a,b)=>distance(officer,a)-distance(officer,b))[0];
      if(suspect){
        this.hooks.goal(officer,gang.roomId,suspect,'Searching gang hideout · approaching suspect');
        if(!suspect.wanted)this.hooks.crime(suspect,'gang contraband possession');
        if(distance(officer,suspect)<1.5){suspect.inventory.gang_drugs=0;this.hooks.arrest(suspect);}
      }else{
        // Search physical rooms rather than tracking unseen contraband through
        // walls. Two officers cover different areas during the same search.
        const checkpoints=[{x:23,y:11},{x:23,y:7},{x:11.3,y:11.5},{x:7,y:17.5}];
        const phase=Math.floor((at-raid.enteredAt)/5)+raid.officerIds.indexOf(officer.id)*2;
        this.hooks.goal(officer,gang.roomId,checkpoints[phase%checkpoints.length],'Searching gang hideout rooms and supply counter');
      }
      if(distance(officer,{x:23,y:11})<3){
        faction.stock=0;
        const stock=this.state.stock[gang.roomId];if(stock){stock.ingredients=0;stock.gang_drugs=0;}
      }
    }
    if(raid.enteredAt!==undefined&&at-raid.enteredAt>=20){this.heat(id,-25);this.endRaid(id);}
  }
  private endRaid(id:GangId){
    const raid=this.data.factions[id].raid!;raid.status='resolved';
    for(const officerId of raid.officerIds){const officer=this.state.npcs[officerId];if(officer&&living(officer,this.state.minutes))this.hooks.goal(officer,'police',building('police')!.interior.spawn,'Returning from gang raid');}
  }
  private fight(clash:GangClash,minutes:number){
    // A resident's urgent need owns its complete recovery route. Do not send
    // thirsty or exhausted crew back into combat after the ordinary AI helps them.
    const at=this.state.minutes,crew=clash.actorIds.map(id=>this.actor(id)).filter((a):a is Actor=>!!a&&living(a,at)&&(!a.gangResident||onShift(a,at)&&!npcNeedsRecovery(a)));
    for(const id of clash.actorIds){const actor=this.actor(id);if(actor?.gangResident&&!onShift(actor,at)){this.hooks.stop(id);actor.activity='Leaving the gang confrontation';}}
    if(at>=clash.expiresAt||!gangNight(at)||!crew.some(a=>this.faction(a)==='malwa')||!crew.some(a=>this.faction(a)==='sarafa')){
      clash.status='resolved';this.hooks.news('Nighttime gang clash ends','A rival confrontation has ended. Police and emergency responders are attending injuries.');
      for(const a of crew){this.hooks.stop(a.id);a.activity='Leaving the gang confrontation';}
      return;
    }
    for(const player of Object.values(this.state.players))if(player.online&&player.gangMission?.clashId===clash.id&&player.zone==='town'&&distance(player,clash.point)<=10&&living(player,at)){
      const progress=clash.participants[player.id]||={damage:0,minutes:0};progress.minutes+=minutes;player.gangMission.progress=progress.minutes;
    }
    for(const member of crew)if(member.gangMission?.clashId===clash.id&&member.zone==='town'&&distance(member,clash.point)<=10){
      const progress=clash.participants[member.id]||={damage:0,minutes:0};progress.minutes+=minutes;member.gangMission.progress=progress.minutes;
    }
    for(const a of crew){
      const players=Object.values(this.state.players).filter(player=>player.online&&player.gangMission?.clashId===clash.id&&this.faction(player)!==this.faction(a)&&player.zone==='town'&&distance(player,clash.point)<10&&living(player,at));
      const officers=Object.values(this.state.npcs).filter(officer=>officer.job==='Police officer'&&officer.zone==='town'&&distance(officer,clash.point)<8&&living(officer,at));
      const enemy=[...crew.filter(other=>this.faction(other)!==this.faction(a)),...officers,...players].filter(other=>other.zone==='town').sort((left,right)=>distance(a,left)-distance(a,right))[0];
      if(!enemy){if(a.zone!=='town')this.hooks.goal(a,'town',clash.point,'Travelling to rival gang confrontation');continue;}
      if(a.zone!=='town'||distance(a,enemy)>4){this.hooks.goal(a,'town',enemy,'Pursuing rival during gang clash');continue;}
      if(!lineOfSight('town',a,enemy))continue;
      clash.status='fighting';this.hooks.stop(a.id);a.activity='Gang fight · firing at rivals';
      a.facing=Math.abs(enemy.x-a.x)>Math.abs(enemy.y-a.y)?enemy.x>a.x?'right':'left':enemy.y>a.y?'down':'up';
    }
    if(clash.status!=='fighting'||at-clash.lastStrikeAt<4)return;
    clash.lastStrikeAt=at;
    for(const a of crew.filter(member=>member.zone==='town'&&member.activity.startsWith('Gang fight'))){
      // Earlier shots in this volley may already have incapacitated a shooter.
      if(!living(a,at))continue;
      const target=[...crew.filter(other=>this.faction(other)!==this.faction(a)),...Object.values(this.state.players).filter(p=>p.online&&p.gangMission?.clashId===clash.id&&this.faction(p)!==this.faction(a)),
        ...Object.values(this.state.npcs).filter(n=>n.job==='Police officer')].find(other=>other.zone==='town'&&living(other,at)&&distance(a,other)<=4&&lineOfSight('town',a,other));
      if(!target)continue;
      this.recordHit(a,target,5);this.hooks.injure(target,5,'gang gunfire');this.hooks.crime(a,'gang gun assault',target.id);this.heat(this.faction(a)!,2);
      const bystanders=Object.values(this.state.npcs).filter(n=>!n.gangResident&&n.job!=='Police officer'&&n.zone==='town'&&distance(n,target)<4&&living(n,at));
      for(const bystander of bystanders){bystander.gangFleeUntil=at+30;this.hooks.injure(bystander,2,'stray gunfire during gang violence');this.flee(bystander);}
    }
  }
}
