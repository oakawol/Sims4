import type { Actor, Point, WorldState } from './types';
import { GANGS, type GangId } from './gang-world';
import type { GangClash, GangMission } from './gang-types';
import { ensureGangState, gangNight, gangNightId } from './gangs';
import { building, TOWN } from './world';
import { residentAssigned } from './resident-life';
import { isOpen, lineOfSight } from './pathfinding';
import { npcNeedsRecovery } from './npc-needs';
import { onShift } from './work';
import { pruneGunfire, recordBurst } from './gunfire';
import { dispatchPolice, releasePoliceDispatch, backfillPoliceWeapons } from './police-dispatch';

export const GANG_PATROL_HEAT=30;
export const GANG_RAID_HEAT=60;
const sites:Point[]=[{x:170,y:76},{x:119,y:74},{x:180,y:102}];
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
  fatalBlow?(attacker:Actor,target:Actor):boolean;
  say?(id:string,text:string):void;
}

/** Saved clashes and physical police activity share the ordinary town clock. */
export class GangCombat {
  private fatalRolled=new Set<string>();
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
    return this.assigned(actor)||this.inBaseDefense(actor);
  }
  /** Officers inside a gang room while that gang's crew is also inside.
   *  This is the screenshot case: a lone officer standing in the Malwa lab
   *  at 06:49 (daytime, low heat, no raid mobilised) while the whole crew
   *  carried on with bathroom queues. Entry itself is the trigger - no
   *  night/heat/discovered/raid precondition - because the crew defends
   *  its home the moment police cross the hatch. */
  private baseDefenders(id:GangId):{officers:Actor[];members:Actor[]}|undefined{
    const gang=GANGS[id],at=this.state.minutes;
    const officers=Object.values(this.state.npcs).filter(a=>a.job==='Police officer'&&a.zone===gang.roomId&&!a.vehicle&&living(a,at));
    if(!officers.length)return undefined;
    const members=Object.values(this.state.npcs).filter(a=>this.faction(a)===id&&a.zone===gang.roomId&&living(a,at));
    return members.length?{officers,members}:undefined;
  }
  /** True while a base gunfight owns this zone (handcuffs stay off). */
  baseDefenseAt(zone:string):boolean{
    const id=(Object.keys(GANGS) as GangId[]).find(key=>GANGS[key].roomId===zone);
    return !!id&&!!this.baseDefenders(id);
  }
  inBaseDefense(actor:Actor):boolean{
    if(actor.zone!=='gang_malwa'&&actor.zone!=='gang_sarafa')return false;
    const id=actor.zone==='gang_malwa'?'malwa':'sarafa';
    if(actor.job!=='Police officer'&&this.faction(actor)!==id)return false;
    return !!this.baseDefenders(id);
  }
  private face(a:Actor,b:Point){a.facing=Math.abs(b.x-a.x)>Math.abs(b.y-a.y)?b.x>a.x?'right':'left':b.y>a.y?'down':'up';}
  /** Indoor gunfire line: only walls block a bullet. Counters, tables and
   *  bunks are shot over - using full collision LOS left most of the crew
   *  unable to fire at an officer standing in their own lab. */
  private wallLos(zone:string,a:Point,b:Point):boolean{
    const walls=this.props(zone).filter(prop=>prop.kind==='wall');
    const steps=Math.max(1,Math.ceil(distance(a,b)*3));
    for(let i=1;i<steps;i++){
      const t=i/steps,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;
      if(walls.some(w=>x>=w.x-.1&&x<w.x+(w.w||1)+.1&&y>=w.y-.1&&y<w.y+(w.h||1)+.1))return false;
    }
    return true;
  }
  /** Nearest open ring point around the target with a clear shot, spread
   *  away from positions already claimed this tick so the crew does not
   *  stack on one tile. */
  private firingPosition(zone:string,actor:Actor,target:Actor,index:number,claimed:Point[]):Point{
    let best:Point|undefined,bestScore=Infinity;
    for(const radius of [4.5,5.5,3.5,6.5,7.5]){
      for(let k=0;k<16;k++){
        const angle=index*Math.PI/4+k*Math.PI/8;
        const point={x:Math.max(2,Math.min(30,target.x+Math.cos(angle)*radius)),y:Math.max(2,Math.min(22,target.y+Math.sin(angle)*radius))};
        if(!isOpen(zone,point.x,point.y,this.props(zone))||!this.wallLos(zone,point,target))continue;
        const crowd=claimed.some(other=>distance(other,point)<1.4)?8:0;
        const score=distance(actor,point)+crowd;
        if(score<bestScore){bestScore=score;best=point;}
      }
      if(best)break;
    }
    return best||{x:target.x,y:target.y};
  }
  private assigned(actor:Actor,ownPatrol?:GangId):boolean{
    return !!this.data.clashes?.some(clash=>clash.status!=='resolved'&&(clash.actorIds.includes(actor.id)||clash.policeResponderIds?.includes(actor.id)))
      ||Object.entries(this.data.factions).some(([id,faction])=>id!==ownPatrol&&faction.patrolOfficerId===actor.id&&(faction.patrolUntil??0)>this.state.minutes)
      ||Object.values(this.data.factions).some(faction=>faction.raid&&faction.raid.status!=='resolved'&&faction.raid.officerIds.includes(actor.id));
  }
  private officerAvailable(a:Actor,ownPatrol?:GangId){
    return a.job==='Police officer'&&!a.activity.includes('Constable duty')&&!a.activity.includes('Station duty')&&living(a,this.state.minutes)&&!a.vehicle&&!npcNeedsRecovery(a)&&!residentAssigned(this.state,a.id)&&!this.assigned(a,ownPatrol)
      &&onShift(a,this.state.minutes,Object.keys(this.state.npcs).indexOf(a.id))
      &&!this.state.incidents.some(incident=>incident.responderId===a.id&&!['resolved','treated','extinguished'].includes(incident.status));
  }
  private location(point:Point):string {
    const nearest=TOWN.buildings.slice().sort((a,b)=>distance(a.door,point)-distance(b.door,point))[0];
    return `${nearest?.name||'town streets'} (${Math.round(point.x)}, ${Math.round(point.y)})`;
  }
  private announce(title:string,body:string){this.hooks.news(title,body);this.hooks.notify?.(`${title}: ${body}`);}
  private availableEnforcer(a:Actor):boolean {
    return !!a.gangResident&&a.gangResident.duty!=='leader'&&onShift(a,this.state.minutes)&&living(a,this.state.minutes)
      &&!a.wanted&&!a.gangMission&&!npcNeedsRecovery(a)&&!residentAssigned(this.state,a.id)&&!this.busy(a)
      &&(this.state.clashCooldowns?.[a.id]||0)<=this.state.minutes;
  }
  private pairKey(a:string,b:string){return [a,b].sort().join(':');}
  private pairAvailable(a:Actor,b:Actor){return (this.state.clashCooldowns?.[this.pairKey(a.id,b.id)]||0)<=this.state.minutes;}
  startClash(actor?:Actor,encounter?:{actorIds:string[];point?:Point;immediate?:boolean},explicit=false):{id:string;targetId:string;point:Point}|undefined {
    const at=this.state.minutes;
    // eventsEnabled gates autonomous clashes; an explicitly proposed
    // event (proposeEvent) or a player contract still goes ahead.
    if(!gangNight(at)||!actor&&!explicit&&!this.state.eventsEnabled)return;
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
    for(const a of members){a.inventory.pistol=Math.max(1,a.inventory.pistol||0);a.inventory.ammo=Math.max(30,a.inventory.ammo||0);const offset=this.faction(a)==='malwa'?-1:1;this.hooks.goal(a,'town',{x:point.x+offset,y:point.y},encounter?.immediate?'Gang fight · approaching rival':'Travelling to rival gang confrontation');}
    const enemy=members.find(other=>!actor||this.faction(other)!==this.faction(actor))!;
    return{id:clash.id,targetId:enemy.id,point:clash.point};
  }
  recordHit(actor:Actor,target:Actor,damage:number){
    const clash=this.data.clashes?.find(item=>item.status!=='resolved'&&item.actorIds.includes(target.id));
    if(!clash||!Number.isFinite(damage)||damage<=0||!living(actor,this.state.minutes)||!living(target,this.state.minutes)
      ||actor.gangMission?.clashId!==clash.id||this.faction(actor)===this.faction(target)||actor.zone!=='town'||target.zone!=='town'||distance(actor,clash.point)>12)return;
    const progress=clash.participants[actor.id]||={damage:0,minutes:0};progress.damage+=Math.min(damage,target.needs.health);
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
    pruneGunfire(this.state);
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
      // Cooling once the gang has been quiet for 30+ minutes, so heat
      // from a crime night fades over the following day instead of
      // accumulating forever; fresh heat is never decayed instantly.
      if(faction.heat>0&&at-faction.lastActivityAt>30)this.heat(id,-minutes*.06);
      this.discover(id);
      this.defendBase(id);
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
    if(this.state.eventsEnabled&&gangNight(at)&&at>=(this.data.nextClashAt??(Math.floor(at/1440)*1440+1230))){this.data.nextClashAt=at+180;this.startClash();}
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
    // Officers need to see an actual crew member using the hatch, or follow a
    // wanted gang suspect underground. Heat alone never reveals a secret room.
    let wantedMemberInside=false,officerInside=false;
    for(const a of Object.values(this.state.npcs)){
      if(a.zone!==gang.roomId)continue;
      if(a.job==='Police officer'&&living(a,this.state.minutes))officerInside=true;
      if(this.faction(a)===id&&a.online!==false&&a.wanted>0)wantedMemberInside=true;
    }
    if(!wantedMemberInside)for(const a of Object.values(this.state.players))
      if(a.zone===gang.roomId&&this.faction(a)===id&&a.online!==false&&a.wanted>0)wantedMemberInside=true;
    if(wantedMemberInside&&officerInside){
      faction.discovered=true;this.hooks.news('Police discover a concealed gang entrance',`Officers followed an identified suspect into the ${gang.name} hideout.`);
    }
  }
  private pressure(id:GangId){
    const faction=this.data.factions[id],gang=GANGS[id],at=this.state.minutes;
    if(faction.raid&&faction.raid.status!=='resolved'){this.raid(id);return;}
    if(!gangNight(at))return;
    // Raid heat (60) is unreachable on a fresh town's first night from
    // routine crime alone after the heat tuning; base gunfights are
    // handled separately by defendBase.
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
  /** Whole-crew base defence: every living member in the base arms up and
   *  fires on the intruding officers together; officers return fire
   *  directly. Volleys every 2 game-minutes like a street clash, tracers
   *  and thud-thud audio recorded per shooter for the client. Members
   *  behind walls (bathroom, bunks) rush to a firing position first. */
  private defendBase(id:GangId){
    const faction=this.data.factions[id],gang=GANGS[id],at=this.state.minutes;
    const clash=this.baseDefenders(id);
    if(!clash){delete faction.baseDefense;return;}
    const {officers,members}=clash;
    faction.discovered=true;
    if(!faction.baseDefense){
      faction.baseDefense={startedAt:at,officerIds:officers.map(o=>o.id)};
      if(faction.lastBaseDefenseHeatNight!==gangNightId(at)){faction.lastBaseDefenseHeatNight=gangNightId(at);this.heat(id,10);}
      this.announce('Police inside '+gang.name+' base',officers.length+' officer(s) entered the '+gang.name+' hideout - the whole crew opened fire and police are shooting back.');
      for(const officer of officers){officer.speech={text:'Police! Hathiyaar phenko!',until:at+3};this.hooks.say?.(officer.id,'Police! Hathiyaar phenko!');}
    }
    const defense=faction.baseDefense;
    for(const officer of officers)if(!defense.officerIds.includes(officer.id))defense.officerIds.push(officer.id);
    const canShoot=(a:Actor,b:Actor)=>distance(a,b)<=11&&this.wallLos(gang.roomId,a,b);
    const nearest=(a:Actor,list:Actor[])=>list.filter(b=>living(b,at)).sort((x,y)=>distance(a,x)-distance(a,y))[0];
    const claimed:Point[]=[];
    members.forEach((member,index)=>{
      member.inventory.pistol=Math.max(1,member.inventory.pistol||0);
      member.inventory.ammo=Math.max(30,member.inventory.ammo||0);
      delete member.urgentNeed;delete member.handcuffProgress;
      const target=nearest(member,officers);if(!target)return;
      this.face(member,target);
      if(canShoot(member,target)){this.hooks.stop(member.id);member.activity='Gang fight - defending base, firing at police';claimed.push({x:member.x,y:member.y});}
      else{
        const point=this.firingPosition(gang.roomId,member,target,index,claimed);
        claimed.push(point);
        this.hooks.goal(member,gang.roomId,point,'Gang fight - rushing to defend base');
      }
    });
    officers.forEach((officer,index)=>{
      officer.inventory.pistol=Math.max(1,officer.inventory.pistol||0);
      officer.inventory.ammo=Math.max(12,officer.inventory.ammo||0);
      delete officer.urgentNeed;
      const target=nearest(officer,members);if(!target)return;
      this.face(officer,target);
      if(canShoot(officer,target)){this.hooks.stop(officer.id);officer.activity='Police - firing back inside gang base';}
      else{
        const point=this.firingPosition(gang.roomId,officer,target,index+2,claimed);
        claimed.push(point);
        this.hooks.goal(officer,gang.roomId,point,'Police - advancing under fire in gang base');
      }
    });
    if(at-(defense.lastVolleyAt??-99)<2)return;
    defense.lastVolleyAt=at;
    const firstVolley=!defense.crimeRecorded;defense.crimeRecorded=true;
    for(const member of members){
      if(!living(member,at))continue;
      const target=nearest(member,officers);
      if(!target||!canShoot(member,target))continue;
      const shots=Math.min(3,member.inventory.ammo);member.inventory.ammo-=shots;
      recordBurst(this.state,member,target,{shots,hits:1,damagePerHit:2,side:'gang',zone:gang.roomId});
      this.hooks.injure(target,2,'gang gunfire defending base');
      if(firstVolley)this.hooks.crime(member,'gang gun assault',target.id);
    }
    for(const officer of officers){
      if(!living(officer,at))continue;
      const target=nearest(officer,members);
      if(!target||!canShoot(officer,target))continue;
      officer.inventory.ammo-=3;
      recordBurst(this.state,officer,target,{shots:3,hits:2,damagePerHit:3,side:'police',zone:gang.roomId,delayBaseMs:420});
      this.hooks.injure(target,6,'police return fire inside gang base');
    }
  }
  private raid(id:GangId){
    const faction=this.data.factions[id],raid=faction.raid!,gang=GANGS[id],at=this.state.minutes;
    // Crew home + officers inside = base gunfight (defendBase). The raid
    // search/arrest path below only runs against an empty base or a lone
    // suspect; nobody is politely handcuffed through incoming fire.
    if(this.baseDefenders(id)){raid.status='searching';raid.enteredAt=at;return;}
    const officers=raid.officerIds.map(officerId=>this.state.npcs[officerId]).filter(a=>a&&living(a,at)&&!npcNeedsRecovery(a));
    if(!officers.length||at-raid.startedAt>100){this.endRaid(id);return;}
    const room=building(gang.roomId)!;
    for(const officer of officers){
      if(officer.zone!==gang.roomId){this.hooks.goal(officer,gang.roomId,room.interior.spawn,'Entering discovered gang hideout for raid');continue;}
      raid.status='searching';raid.enteredAt??=at;
      const suspects=this.actors().filter(a=>a.id!==officer.id&&a.zone===gang.roomId&&a.online!==false&&living(a,at));
      const suspect=suspects.filter(a=>((a.inventory.gang_drugs||0)>0||a.gangMission?.kind==='lab'&&a.gangMission.progress>0||a.wanted>0)
        &&this.hooks.visible(officer,a)).sort((a,b)=>distance(officer,a)-distance(officer,b))[0];
      if(suspect&&suspect.inventory.pistol>0&&suspect.inventory.ammo>0&&distance(officer,suspect)>=2&&at-(raid.lastShotAt??-99)>=4){
        // Armed gang member opens fire inside the base; police shoot back
        // instead of politely handcuffing through gunfire.
        raid.lastShotAt=at;
        const shots=Math.min(3,suspect.inventory.ammo);suspect.inventory.ammo-=shots;
        suspect.activity='Gang fight - firing at police';suspect.facing=Math.abs(officer.x-suspect.x)>Math.abs(officer.y-suspect.y)?officer.x>suspect.x?'right':'left':officer.y>suspect.y?'down':'up';
        recordBurst(this.state,suspect,officer,{shots,hits:1,damagePerHit:4,side:'gang',zone:gang.roomId});
        this.hooks.injure(officer,4,'gang gunfire during police raid');
        this.hooks.crime(suspect,'gang gun assault',officer.id);
        officer.speech={text:'Police! Hathiyaar phenko!',until:at+3};this.hooks.say?.(officer.id,'Police! Hathiyaar phenko!');
        officer.activity='Police - firing back from cover';this.hooks.stop(officer.id);
        officer.inventory.pistol=Math.max(1,officer.inventory.pistol||0);officer.inventory.ammo=Math.max(9,officer.inventory.ammo||0)-3;
        recordBurst(this.state,officer,suspect,{shots:3,hits:2,damagePerHit:3,side:'police',zone:gang.roomId,delayBaseMs:420});
        this.hooks.injure(suspect,6,'police return fire');
        continue;
      }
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
      if(distance(officer,{x:23,y:11})<3&&!raid.stockSeized){
        // Seize half the stash, once per raid. Zeroing the whole stock
        // every raid night (heat stays high once a base is discovered)
        // permanently killed the outsider export and bankrupted both
        // gangs; a raid must hurt, not end the economy.
        raid.stockSeized=true;
        faction.stock=Math.floor(faction.stock/2);
        const stock=this.state.stock[gang.roomId];if(stock){stock.ingredients=Math.floor((stock.ingredients||0)/2);stock.gang_drugs=Math.floor((stock.gang_drugs||0)/2);}
      }
    }
    if(raid.enteredAt!==undefined&&at-raid.enteredAt>=20){this.heat(id,-25);this.endRaid(id);}
  }
  private endRaid(id:GangId){
    const raid=this.data.factions[id].raid!;raid.status='resolved';
    for(const officerId of raid.officerIds){const officer=this.state.npcs[officerId];if(officer&&living(officer,this.state.minutes))this.hooks.goal(officer,'police',building('police')!.interior.spawn,'Returning from gang raid');}
  }

  /** Police dispatched the moment a clash turns to gunfire: nearest officers
   *  race in with sirens while the fight is still on. */
  private dispatchPoliceToClash(clash:GangClash){
    const at=this.state.minutes;
    clash.policeResponderIds=(clash.policeResponderIds||[]).filter(id=>{const o=this.state.npcs[id];return o&&living(o,at);});
    if(clash.policeResponderIds.length<4){
      const picked=dispatchPolice(this.state,{incidentId:clash.id,point:clash.point,severity:'severe',
        onDuty:o=>living(o,at)&&onShift(o,at,Object.keys(this.state.npcs).indexOf(o.id)),
        available:o=>!npcNeedsRecovery(o)&&!this.state.incidents.some(i=>i.responderId===o.id&&!['resolved','treated','extinguished'].includes(i.status)),
        already:clash.policeResponderIds});
      for(const officer of picked)clash.policeResponderIds.push(officer.id);
      if(clash.policeResponderIds.length&&!clash.policeDispatchedAt){
        clash.policeDispatchedAt=at;
        this.announce('Police rushing to gang clash',clash.policeResponderIds.length+' officers dispatched with sirens to '+this.location(clash.point)+'.');
      }
    }
    clash.policeResponderIds.forEach((id,index)=>{
      const officer=this.state.npcs[id];if(!officer||!living(officer,at))return;
      if(officer.vehicle){const v=this.state.vehicles.find(v=>v.id===officer.vehicle);if(v)v.pursuit=true;}
      if(officer.zone==='town'&&distance(officer,clash.point)<=10)return;
      const angle=index*Math.PI/2+0.6;
      this.hooks.goal(officer,'town',{x:clash.point.x+Math.cos(angle)*6,y:clash.point.y+Math.sin(angle)*6},'Police responding to gang clash - sirens on');
    });
  }
  /** Police visibly answer gang gunfire: warning shout, cover, then a
   *  3-round burst with tracers/audio recorded for the client. */
  private policeReturnFire(clash:GangClash,crew:Actor[]){
    const at=this.state.minutes;
    const shooters=crew.filter(a=>a.zone==='town'&&living(a,at)&&a.inventory.pistol>0&&a.activity.includes('firing'));
    if(!shooters.length)return;
    const officers=Object.values(this.state.npcs).filter(o=>o.job==='Police officer'&&o.zone==='town'&&living(o,at)&&!o.vehicle&&distance(o,clash.point)<=12)
      .sort((a,b)=>distance(a,clash.point)-distance(b,clash.point)).slice(0,3);
    for(const officer of officers){
      const target=shooters.filter(a=>distance(officer,a)<=9&&lineOfSight('town',officer,a)).sort((a,b)=>distance(officer,a)-distance(officer,b))[0];
      if(!target)continue;
      officer.facing=Math.abs(target.x-officer.x)>Math.abs(target.y-officer.y)?target.x>officer.x?'right':'left':target.y>officer.y?'down':'up';
      if(distance(officer,target)<4){
        const away={x:officer.x+(officer.x-target.x)*1.6,y:officer.y+(officer.y-target.y)*1.6};
        this.hooks.goal(officer,'town',away,'Police - taking cover from gang gunfire');
        continue;
      }
      this.hooks.stop(officer.id);
      if(!clash.policeWarnedAt){
        clash.policeWarnedAt=at;
        officer.speech={text:'Police! Hathiyaar phenko!',until:at+3};
        this.hooks.say?.(officer.id,'Police! Hathiyaar phenko!');
      }
      officer.activity='Police - firing back from cover';
      officer.inventory.pistol=Math.max(1,officer.inventory.pistol||0);
      officer.inventory.ammo=Math.max(9,officer.inventory.ammo||0)-3;
      const hits=distance(officer,target)<=6?2:1;
      recordBurst(this.state,officer,target,{shots:3,hits,damagePerHit:3,side:'police',delayBaseMs:420});
      clash.policeShots=(clash.policeShots||0)+3;
      clash.lastGunfireAt=at;
      this.hooks.injure(target,hits*3,'police return fire');
    }
  }
  private fight(clash:GangClash,minutes:number){
    // A resident's urgent need owns its complete recovery route. Do not send
    // thirsty or exhausted crew back into combat after the ordinary AI helps them.
    const at=this.state.minutes,crew=clash.actorIds.map(id=>this.actor(id)).filter((a):a is Actor=>!!a&&living(a,at)&&(!a.gangResident||onShift(a,at)&&!npcNeedsRecovery(a)));
    for(const id of clash.actorIds){const actor=this.actor(id);if(actor&&actor.needs.health<=25&&actor.zone==='town'){actor.activity='Surrendered - awaiting ambulance to hospital';this.hooks.stop(id);}if(actor?.gangResident&&!onShift(actor,at)){this.hooks.stop(id);actor.activity='Leaving the gang confrontation';}}
    if(at>=clash.expiresAt||!gangNight(at)||!crew.some(a=>this.faction(a)==='malwa')||!crew.some(a=>this.faction(a)==='sarafa')){
      clash.status='resolved';releasePoliceDispatch(this.state,clash.id);const cooldowns=this.state.clashCooldowns||={};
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
      a.inventory.pistol=Math.max(1,a.inventory.pistol||0);a.inventory.ammo=Math.max(12,a.inventory.ammo||0);
      if(a.zone!=='town'||distance(a,enemy)>10){this.hooks.goal(a,'town',enemy,'Pursuing rival during gang clash');continue;}
      if(!lineOfSight('town',a,enemy))continue;
      clash.status='fighting';clash.expiresAt=Math.max(clash.expiresAt,at+25);if(!clash.startNotified){clash.startNotified=true;clash.point={x:(a.x+enemy.x)/2,y:(a.y+enemy.y)/2};this.announce('Nighttime gang clash starts',`Rivals have met near ${this.location(clash.point)}.`);}a.inventory.pistol=Math.max(1,a.inventory.pistol||0);a.inventory.ammo=Math.max(12,a.inventory.ammo||0);
      clash.coverPoints||={};const slot=clash.actorIds.indexOf(a.id);const side=this.faction(a)==='malwa'?-1:1;
      const cover=clash.coverPoints[a.id]||={x:clash.point.x+side*3.5,y:clash.point.y+(slot%2?2.2:-2.2)};
      if(distance(a,cover)>1.4&&distance(a,enemy)>3.5)this.hooks.goal(a,'town',cover,'Gang fight - taking cover');
      else{this.hooks.stop(a.id);a.activity='Gang fight - firing at rivals from cover';}
      a.facing=Math.abs(enemy.x-a.x)>Math.abs(enemy.y-a.y)?enemy.x>a.x?'right':'left':enemy.y>a.y?'down':'up';
    }
    if(clash.status==='fighting'&&!clash.heatCounted){clash.heatCounted=true;this.heat('malwa',4);this.heat('sarafa',4);}
    if(clash.status==='fighting')this.dispatchPoliceToClash(clash);
    if(clash.status!=='fighting'||at-clash.lastStrikeAt<2)return;
    clash.lastStrikeAt=at;
    for(const a of crew.filter(member=>this.state.npcs[member.id]&&member.zone==='town'&&member.activity.includes('Gang fight'))){
      // Earlier shots in this volley may already have incapacitated a shooter.
      if(!living(a,at))continue;
      const inRange=(other:Actor)=>other.zone==='town'&&living(other,at)&&distance(a,other)<=10&&lineOfSight('town',a,other);
      const target=crew.filter(other=>this.faction(other)!==this.faction(a)&&inRange(other)).sort((x,y)=>distance(a,x)-distance(a,y))[0]
        ||Object.values(this.state.players).filter(p=>p.online&&p.gangMission?.clashId===clash.id&&this.faction(p)!==this.faction(a)&&inRange(p))[0]
        ||Object.values(this.state.npcs).filter(n=>n.job==='Police officer'&&inRange(n)).sort((x,y)=>distance(a,x)-distance(a,y))[0];
      if(!target)continue;
      const armed=a.inventory.pistol>0&&a.inventory.ammo>0;
      if(armed){
        const shots=Math.min(3,a.inventory.ammo);a.inventory.ammo-=shots;clash.lastGunfireAt=at;
        recordBurst(this.state,a,target,{shots,hits:shots>=2?2:1,damagePerHit:2.5,side:'gang'});
        if(!clash.gunfireNotified){clash.gunfireNotified=true;this.announce('Gang clash gunfire',`Shots fired near ${this.location(clash.point)}.`);}
      }
      this.recordHit(a,target,5);this.hooks.injure(target,5,armed?'gang gunfire':'gang fight');this.hooks.crime(a,armed?'gang gun assault':'gang assault',target.id);if(target.needs.health<=25&&this.state.npcs[target.id]&&!this.fatalRolled.has(clash.id+':'+target.id)){this.fatalRolled.add(clash.id+':'+target.id);this.hooks.fatalBlow?.(a,target);}
      const bystanders=Object.values(this.state.npcs).filter(n=>!n.gangResident&&n.job!=='Police officer'&&n.zone==='town'&&distance(n,target)<4&&living(n,at));
      for(const bystander of bystanders){if(!armed)continue;bystander.gangFleeUntil=at+30;this.hooks.injure(bystander,2,'stray gunfire during gang violence');this.flee(bystander);}
    }
    this.policeReturnFire(clash,crew);
  }
}
