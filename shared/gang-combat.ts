import type { Actor, Point, WorldState } from './types';
import { GANGS, type GangId } from './gang-world';
import type { GangClash, GangMission } from './gang-types';
import { ensureGangState, gangNight, gangNightId } from './gangs';
import { building, TOWN } from './world';
import { residentAssigned } from './resident-life';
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
  notify?(text:string):void;
}

/** Saved clashes and physical police activity share the ordinary town clock. */
export class GangCombat {
  constructor(private state:WorldState,private hooks:CombatHooks){ensureGangState(state);}
  private get data(){return this.state.gangs!;}
  private actors(){return [...Object.values(this.state.players),...Object.values(this.state.npcs)];}
  private actor(id:string){return this.state.players[id]||this.state.npcs[id];}
  private faction(a:Actor|undefined):GangId|undefined{return a?.gangCareer?.gang||a?.gangResident?.gang;}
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
    return a.job==='Police officer'&&living(a,this.state.minutes)&&!a.vehicle&&!npcNeedsRecovery(a)&&!residentAssigned(this.state,a.id)&&!this.assigned(a,ownPatrol)
      &&onShift(a,this.state.minutes,Object.keys(this.state.npcs).indexOf(a.id))
      &&!this.state.incidents.some(incident=>incident.responderId===a.id&&!['resolved','treated','extinguished'].includes(incident.status));
  }
  private location(point:Point):string {
    const nearest=TOWN.buildings.slice().sort((a,b)=>distance(a.door,point)-distance(b.door,point))[0];
    return `${nearest?.name||'town streets'} (${Math.round(point.x)}, ${Math.round(point.y)})`;
  }
  private announce(title:string,body:string){this.hooks.news(title,body);this.hooks.notify?.(`${title}: ${body}`);}
  private availableEnforcer(a:Actor):boolean {
    return a.gangResident?.duty==='enforcer'&&onShift(a,this.state.minutes)&&living(a,this.state.minutes)
      &&!a.wanted&&!a.gangMission&&!npcNeedsRecovery(a)&&!residentAssigned(this.state,a.id)&&!this.busy(a)
      &&(this.state.clashCooldowns?.[a.id]||0)<=this.state.minutes;
  }
  private pairKey(a:string,b:string){return [a,b].sort().join(':');}
  private pairAvailable(a:Actor,b:Actor){return (this.state.clashCooldowns?.[this.pairKey(a.id,b.id)]||0)<=this.state.minutes;}
  startClash(actor?:Actor,encounter?:{actorIds:string[];point?:Point;immediate?:boolean}):{id:string;targetId:string;point:Point}|undefined {
    const at=this.state.minutes;
    if(!gangNight(at)||!actor&&!this.state.eventsEnabled)return;
    const active=(this.data.clashes||[]).filter(clash=>clash.status!=='resolved');
    // Player contracts can join a current encounter even when both slots are occupied.
    if(actor){
      if(!living(actor,at)||npcNeedsRecovery(actor))return;
      const joined=active.find(c=>actor.gangMission?.clashId===c.id||c.actorIds.includes(actor.id));
      const existing=joined||active.find(c=>c.actorIds.some(id=>this.faction(this.actor(id)!)===this.faction(actor)));
      if(existing){const enemy=existing.actorIds.map(id=>this.actor(id)).find((a):a is Actor=>!!a&&this.faction(a)!==this.faction(actor)&&living(a,at));if(enemy)return{id:existing.id,targetId:enemy.id,point:existing.point};}
      if(actor.gangMission||residentAssigned(this.state,actor.id)||(this.state.clashCooldowns?.[actor.id]||0)>at)return;
    }
    if(active.length>=2)return;
    let crews:Actor[][];
    if(encounter){
      const supplied=encounter.actorIds.map(id=>this.state.npcs[id]);
      if(supplied.length<2||new Set(encounter.actorIds).size!==supplied.length||supplied.some(a=>!a||!this.availableEnforcer(a)))return;
      crews=(['malwa','sarafa'] as GangId[]).map(id=>supplied.filter(a=>this.faction(a)===id));
    }else{
      crews=(['malwa','sarafa'] as GangId[]).map(id=>Object.values(this.state.npcs).filter(a=>a.gangResident?.gang===id&&this.availableEnforcer(a)).slice(0,2));
    }
    if(crews.some(crew=>!crew.length)||crews[0].some(a=>crews[1].some(b=>!this.pairAvailable(a,b))))return;
    const members=crews.flat();
    if(encounter?.immediate&&(members.length!==2||members.some(a=>a.zone!=='town')||distance(members[0],members[1])>8||!lineOfSight('town',members[0],members[1])))return;
    const point=encounter?.immediate?{x:(members[0].x+members[1].x)/2,y:(members[0].y+members[1].y)/2}:encounter?.point||sites[Math.abs(Math.floor(at/30))%sites.length];
    const night=gangNightId(at);
    const clash:GangClash={id:`clash-${night}-${Math.floor(at)}-${++sequence}`,night,point:{...point},actorIds:members.map(a=>a.id),startedAt:at,expiresAt:at+35,status:encounter?.immediate?'fighting':'travelling',participants:{},lastStrikeAt:at};
    (this.data.clashes||=[]).push(clash);
    if(encounter?.immediate){clash.startNotified=true;this.announce('Nighttime gang clash starts',`Rivals have met near ${this.location(point)}.`);}
    for(const a of members){const offset=this.faction(a)==='malwa'?-1:1;this.hooks.goal(a,'town',{x:point.x+offset,y:point.y},encounter?.immediate?'Gang fight · approaching rival':'Travelling to rival gang confrontation');}
    const enemy=members.find(other=>!actor||this.faction(other)!==this.faction(actor))!;
    return{id:clash.id,targetId:enemy.id,point:clash.point};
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
    if(this.state.eventsEnabled&&gangNight(at)&&at-(this.state.lastRivalCheckAt??-100)>=2){
      this.state.lastRivalCheckAt=at;
      const enforcers=Object.values(this.state.npcs).filter(a=>a.zone==='town'&&this.availableEnforcer(a)).sort((a,b)=>a.id.localeCompare(b.id));
      for(let i=0;i<enforcers.length;i++)for(let j=i+1;j<enforcers.length;j++){
        const a=enforcers[i],b=enforcers[j];
        if(this.faction(a)!==this.faction(b)&&this.availableEnforcer(a)&&this.availableEnforcer(b)&&distance(a,b)<=8&&lineOfSight('town',a,b))this.startClash(undefined,{actorIds:[a.id,b.id],immediate:true});
      }
    }
    if(this.state.eventsEnabled&&gangNight(at)&&at>=(this.data.nextClashAt??(Math.floor(at/1440)*1440+1230))){this.data.nextClashAt=at+30;this.startClash();}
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
        this.hooks.goal(officer,gang.roomId,suspect,'Searching gang hideout Â· approaching suspect');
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
      clash.status='resolved';const cooldowns=this.state.clashCooldowns||={};
      const participants=[...new Set([...clash.actorIds,...this.actors().filter(a=>a.gangMission?.clashId===clash.id).map(a=>a.id)])];
      for(const id of participants)cooldowns[id]=at+30;
      cooldowns[clash.actorIds.slice().sort().join(':')]=at+60;
      for(const a of participants)for(const b of participants)if(a!==b&&this.faction(this.actor(a)!)!==this.faction(this.actor(b)!))cooldowns[this.pairKey(a,b)]=at+60;
      this.announce('Nighttime gang clash ends',`The confrontation near ${this.location(clash.point)} has ended. Emergency services are attending casualties.`);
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
      if(a.zone!=='town'||distance(a,enemy)>(a.inventory.pistol>0&&a.inventory.ammo>0?8:2)){this.hooks.goal(a,'town',enemy,'Pursuing rival during gang clash');continue;}
      if(!lineOfSight('town',a,enemy))continue;
      clash.status='fighting';if(!clash.startNotified){clash.startNotified=true;clash.point={x:(a.x+enemy.x)/2,y:(a.y+enemy.y)/2};this.announce('Nighttime gang clash starts',`Rivals have met near ${this.location(clash.point)}.`);}this.hooks.stop(a.id);a.activity=a.inventory.pistol>0&&a.inventory.ammo>0?'Gang fight - firing at rivals':'Gang fight - fists';
      a.facing=Math.abs(enemy.x-a.x)>Math.abs(enemy.y-a.y)?enemy.x>a.x?'right':'left':enemy.y>a.y?'down':'up';
    }
    if(clash.status!=='fighting'||at-clash.lastStrikeAt<4)return;
    clash.lastStrikeAt=at;
    for(const a of crew.filter(member=>member.zone==='town'&&member.activity.startsWith('Gang fight'))){
      // Earlier shots in this volley may already have incapacitated a shooter.
      if(!living(a,at))continue;
      const target=[...crew.filter(other=>this.faction(other)!==this.faction(a)),...Object.values(this.state.players).filter(p=>p.online&&p.gangMission?.clashId===clash.id&&this.faction(p)!==this.faction(a)),
        ...Object.values(this.state.npcs).filter(n=>n.job==='Police officer')].find(other=>other.zone==='town'&&living(other,at)&&distance(a,other)<=(a.inventory.pistol>0&&a.inventory.ammo>0?8:2)&&lineOfSight('town',a,other));
      if(!target)continue;
      const armed=a.inventory.pistol>0&&a.inventory.ammo>0;if(armed){a.inventory.ammo--;clash.lastGunfireAt=at;if(!clash.gunfireNotified){clash.gunfireNotified=true;this.announce('Gang clash gunfire',`Shots fired near ${this.location(clash.point)}.`);}}this.recordHit(a,target,5);this.hooks.injure(target,5,armed?'gang gunfire':'gang fight');this.hooks.crime(a,armed?'gang gun assault':'gang assault',target.id);this.heat(this.faction(a)!,2);
      const bystanders=Object.values(this.state.npcs).filter(n=>!n.gangResident&&n.job!=='Police officer'&&n.zone==='town'&&distance(n,target)<4&&living(n,at));
      for(const bystander of bystanders){if(!armed)continue;bystander.gangFleeUntil=at+30;this.hooks.injure(bystander,2,'stray gunfire during gang violence');this.flee(bystander);}
    }
  }
}
