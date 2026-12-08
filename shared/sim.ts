import {weatherForDay,townEventForDay,createAnimals,tickAnimals,townNews} from './town-life';
import {createCommunityAid,paySalaryThroughAid,payUnemployedSupport,reviewCommunityAid} from './community-aid';
import type { Actor, AIProposal, Appointment, Command, CrimeMemory, Gender, Incident, Message, Notice, Point, Prop, Relationship, Role, Vehicle, WorldState } from './types';
import { building, CAREERS, createState, ensureUnderworldFixtures, freshNeeds, FURNITURE_PRICES, migrateLayouts, migrateResidents, SHOP_ITEMS, STREET_PROPS, TOWN } from './world';
import { closestOnRoad, findPath, isOpen, isRoadPoint, lineOfSight, standAt } from './pathfinding';
import { ensureCommuterVehicles, isMealJourney } from './transport';
import { assignedCompanyVehicle, ensureCompanyVehicle, beginDeliveryTrip, deliveryVehicleProblem, journeyVehicle, requiresDeliveryVehicle, recordDeliveryDrive, purchaseVehicle, purchaseRestaurant, vehicleEconomyTick } from './vehicle-economy';
import { assignedBed, bedFoot, canUseBed } from './beds';
import { npcRestWindow } from './sleep-schedule';
import { movementSpeed, vehicleSpeed, impairmentFactor, impairedDirection } from './movement';
import { chooseParkingSpot, parkingConnector, type ParkingSpot } from './parking';
import { onShift, propDistance, shiftAt, nextShift } from './work';
import { isWorkstation, workplaceStatus } from './workplace';
import { employmentDailyPay, employmentResumed, employmentTaskCompleted, employmentTaskFailed, employmentTick, hireEmployment, PLAYER_WEEKLY_RENT, replyWorkEmail, remoteWorkEmail } from './employment';
import { dineInOrderLines, FOOD_MENU, RestaurantService, SHOP_LOCATIONS } from './restaurant';
import { onboardWorkplaceMessages, workplaceMessagesTick, workplaceMessageContext } from './workplace-messages';
import { ensureRentals, rentalTick, settleRent, endRental } from './housing';
import { CONTACT_CONVERSATIONS, CONTACT_TRUST, CONVERSATION_INTERVAL, contactReadiness, conversationCount, isNumberRequest } from './social';
import { isNight, UnderworldService } from './underworld';
import { PolicePatrols } from './police';
import { npcNeedKind, npcNeedsRecovery, npcNeedSatisfied } from './npc-needs';
import { buyClothing, ownedOutfits, syncWorkOutfit, wearClothing } from './clothing';
import { payExistingDebt, payPlayerBill, recordPlayerBill, restoreWorkplaceFineHistory, type BillPaymentSource } from './bills';
import { beginRemoteWorkDay, isRemoteWorkDay, remoteWorkStatus, verifyRemoteWorkDay } from './remote-work';
import { ensureGangWorld, GANGS } from './gang-world';
import { GangService } from './gangs';
import { GangCombat } from './gang-combat';
import { applyNpcRosters } from './rosters';
import { NightlifeService, alcoholLevel, nightlifeVenue, riskyNightlifeDriver } from './nightlife';
import { TaxiService, taxiOnDuty } from './taxis';

type RichActor = Actor & { workDay?: number; workCount?: number; debtDay?: number; paidWork?: number; taskUntil?: number; workStarted?: number; lastCrime?: number; lastMeal?: number; lastSocial?: number; delivery?: string; inspection?: number; engagedUntil?: number; followUntil?: number; emoteUntil?: number; gangTaskDay?: number; contract?: { at: number; target: string; reward: number } };
type Goal = { zone: string; point: Point; activity: string; path: Point[]; key: string; priority?: 'need'; commute?: { vehicleId: string; stage: 'collect' | 'merge' | 'drive' | 'park'; parking: ParkingSpot } };
type WorldEvent = { kind: 'fire' | 'injury' | 'gathering' | 'gang'; targetId?: string; buildingId?: string; summary?: string };
const clamp=(v:number,min=0,max=100)=>Math.max(min,Math.min(max,v));
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const BURGLARY_NOTICE_RADIUS=8;
const mod=(v:number,n:number)=>((v%n)+n)%n;
let seq=0;
const uid=(prefix:string)=>`${prefix}-${Date.now().toString(36)}-${(++seq).toString(36)}`;
const foodKeys=FOOD_MENU.map(item=>item.id) as string[];
const isEmergency=(a:Actor)=>['Police officer','Paramedic','Firefighter','Doctor','Nurse'].includes(a.job);

export class Simulation {
  state: WorldState;
  notices: Notice[]=[];
  private goals=new Map<string,Goal>();
  private inputs=new Map<string,{dx:number;dy:number;ttl:number;run:boolean}>();
  private restaurant: RestaurantService;
  private underworld: UnderworldService;
  private policePatrols: PolicePatrols;
  private gangs: GangService;
  private gangCombat: GangCombat;
  private nightlife: NightlifeService;
  private taxis: TaxiService;
  private vehiclePositions=new Map<string,Point>();
  private collisionCooldowns=new Map<string,number>();
  private brainTime=0;
  private economyTime=0;
  private pendingAffection=new Map<string,{from:string;to:string;action:string;until:number}>();
  private failedRoutes=new Map<string,{key:string;until:number}>();
  private conversationHolds=new Map<string,Map<symbol,{playerId:string;until:number;activity:string}>>();
  private busyConversations=new Map<string,{replies:number;lastTurnAt:number;cooldownUntil:number;panelCooldownUntil?:number}>();
  private conversationPanels=new Map<string,{npcId:string;key:symbol;activity:string}>();
  private tickActors?:RichActor[];
  private tickNpcIndexes?:Map<string,number>;
  private tickSortedNpcIndexes?:Map<string,number>;
  constructor(state?:WorldState){
    this.state=state||createState();
    migrateResidents(this.state);
    this.state.players ||= {}; this.state.furniture ||= Object.fromEntries(TOWN.buildings.map(b=>[b.id,structuredClone(b.interior.props)]));
    ensureCommuterVehicles(this.state);
    if(migrateLayouts(this.state)){
      const relocate=(zone:string,point:Point)=>{
        const props=this.props(zone);if(isOpen(zone,point.x,point.y,props))return;
        if(zone!=='town'){Object.assign(point,standAt(zone,point,props));return;}
        // A moved plot can cover an old saved street position. Find the nearest
        // open street position once during migration, preserving the resident.
        for(let radius=1;radius<=32;radius++)for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
          if(Math.abs(dx)!==radius&&Math.abs(dy)!==radius)continue;
          const x=Math.round(point.x)+dx,y=Math.round(point.y)+dy;
          if(isOpen(zone,x,y)){Object.assign(point,{x,y});return;}
        }
      };
      for(const actor of this.actors())relocate(actor.zone,actor);
      for(const vehicle of this.state.vehicles)relocate('town',vehicle);
      for(const animal of this.state.animals)relocate(animal.zone,animal);
    }
    ensureUnderworldFixtures(this.state);
    ensureGangWorld(this.state);
    for(const a of this.actors()){a.relationships||={};a.contacts||=[];a.inventory||={};a.needs||=freshNeeds();a.needs.water=Number.isFinite(a.needs.water)?clamp(a.needs.water):85;a.wanted||=0;a.debt||=0;a.crimeMemory||=[];const spouse=Object.entries(a.relationships).find(([,r])=>r.status==='married');if(spouse)a.marriedTo=spouse[0];if(this.state.players[a.id]&&a.online===false&&a.suspendedAt===undefined)a.suspendedAt=this.state.minutes;if(a.zone!=='tailor')delete a.underworldAccess;}
    for(const player of Object.values(this.state.players))restoreWorkplaceFineHistory(this.state,player);
    // Earlier nightlife saves charged medical treatment before the ambulance
    // arrived. Preserve that payment when resuming an outstanding medical call.
    for(const incident of this.state.incidents)if(incident.kind==='injury'&&!['treated','resolved'].includes(incident.status)&&this.state.ledger.some(entry=>entry.actor===incident.actorId&&entry.at>=incident.at&&entry.reason==='Alcohol blackout medical treatment'))incident.treatmentPrepaid=true;
    applyNpcRosters(this.state);
    ensureRentals(this.state);rentalTick(this.state);
    this.restaurant=new RestaurantService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop:id=>{if(!this.state.npcs[id]?.urgentNeed)this.goals.delete(id);},activeShift:a=>this.activeShift(a),transaction:(a,amount,reason)=>this.transaction(a,amount,reason),eat:(a,item)=>this.eat(a,item),say:(id,text)=>this.say(id,text),props:zone=>this.props(zone)});
    this.underworld=new UnderworldService(this.state,{transaction:(a,amount,reason)=>this.transaction(a,amount,reason),alert:(a,bid)=>{this.recordCrime(a,'burglary at '+(building(bid)?.name||bid));},say:(id,text)=>{this.say(id,text);},stop:id=>{this.goals.delete(id);this.inputs.delete(id);}});
    this.policePatrols=new PolicePatrols(this.state,{onDuty:a=>this.activeShift(a),goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop:id=>{this.goals.delete(id);delete this.state.npcs[id]?.target;delete this.state.npcs[id]?.targetZone;}});
    const stop=(id:string)=>{this.goals.delete(id);this.inputs.delete(id);const actor=this.actor(id);if(actor){delete actor.target;delete actor.targetZone;}};
    this.taxis=new TaxiService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop,transaction:(a,amount,reason)=>this.transaction(a,amount,reason),say:(id,text)=>this.say(id,text),props:z=>this.props(z)});
    this.nightlife=new NightlifeService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop,transaction:(a,amount,reason)=>this.transaction(a,amount,reason),say:(id,text)=>this.say(id,text),props:z=>this.props(z),activeShift:(a,at,lead)=>this.activeShift(a,at,lead),restWindow:(a,at=this.state.minutes)=>npcRestWindow(a,at,this.npcIndex(a.id)),requestRide:(a,destination)=>{this.taxis.command(a,{type:'bookTaxi',destinationId:destination});return !!a.taxiRideId;},blackout:a=>{
      this.injure(a,Math.max(0,a.needs.health-20),'alcohol blackout');
      const call=this.state.incidents.find(i=>i.kind==='injury'&&i.actorId===a.id&&!['treated','resolved'].includes(i.status));
      if(call&&!call.treatmentPrepaid){const paid=Math.min(250,Math.max(0,a.cash));if(paid)this.transaction(a,-paid,'Alcohol blackout medical treatment');a.debt=(a.debt||0)+250-paid;call.treatmentPrepaid=true;}
    }});
    this.gangCombat=new GangCombat(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop,injure:(a,d,reason)=>this.injure(a,d,reason),crime:(a,k,target)=>this.recordCrime(a,k,target),arrest:a=>this.arrest(a),visible:(a,b)=>this.visible(a,b),news:(title,body)=>this.news(title,body)});
    this.gangs=new GangService(this.state,{goal:(a,z,p,activity)=>this.setGoal(a,z,p,activity),stop,transaction:(a,amount,reason)=>this.transaction(a,amount,reason),say:(id,text)=>this.say(id,text),crime:(a,k,target)=>this.recordCrime(a,k,target),heat:(id,amount)=>this.gangCombat.heat(id,amount),startClash:a=>this.gangCombat.startClash(a),clashComplete:(a,mission)=>this.gangCombat.clashComplete(a,mission),gateUsed:(a,id)=>this.gangCombat.observeGate(a,id)});
  }
  private actors():RichActor[]{return this.tickActors||[...Object.values(this.state.players),...Object.values(this.state.npcs)] as RichActor[];}
  private npcIndex(id:string,sorted=false):number{return (sorted?this.tickSortedNpcIndexes:this.tickNpcIndexes)?.get(id)??(sorted?Object.keys(this.state.npcs).sort():Object.keys(this.state.npcs)).indexOf(id);}
  private actor(id:string):RichActor|undefined{return (this.state.players[id]||this.state.npcs[id]) as RichActor|undefined;}
  private props(zone:string){return zone==='town'?STREET_PROPS:this.state.furniture[zone]||building(zone)?.interior.props||[];}
  private bankNearby(actor:Actor):boolean{
    if(actor.zone==='bank')return true;
    if(actor.zone!=='town')return false;
    const bankDoor=building('bank')!.door,atm=STREET_PROPS.find(prop=>prop.kind==='atm');
    return distance(actor,bankDoor)<=4||!!atm&&propDistance(actor,atm)<=4;
  }
  private say(id:string,text:string){this.notices.push({playerId:id,text});if(this.notices.length>120)this.notices.shift();return text;}
  private employmentHooks(){return {transaction:(a:Actor,amount:number,reason:string)=>this.transaction(a,amount,reason),say:(id:string,text:string)=>this.say(id,text)};}
  private remember(a:Actor,other:string,text:string){const r=this.relation(a,other);r.memories.push(text.slice(0,280));r.memories=r.memories.slice(-32);}
  private relation(a:Actor,id:string):Relationship{const r=a.relationships[id]||=( {trust:35,affection:5,attraction:0,status:'acquaintance',memories:[],conversations:0} );if(r.status==='acquaintance')r.conversations??=0;return r;}
  private conversationAvailable(p:Actor,n:Actor){
    return p.online!==false&&p.zone===n.zone&&distance(p,n)<=5&&!p.vehicle&&!n.vehicle&&p.needs.health>=15&&n.needs.health>=15&&!p.jailUntil&&!p.hospitalUntil&&!n.jailUntil&&!n.hospitalUntil&&!this.state.incidents.some(i=>!['resolved','treated','extinguished'].includes(i.status)&&(i.responderId===n.id||i.actorId===n.id||i.suspectId===n.id||i.kind==='fire'&&i.zone===n.zone));
  }
  conversationAvailability(playerId:string,npcId:string):{available:boolean;busy:boolean;briefReply:boolean;activity:string;remainingReplies:number;reason:string}{
    const p=this.state.players[playerId],n=this.state.npcs[npcId];
    if(!p||!n)return {available:false,busy:false,briefReply:false,activity:'unavailable',remainingReplies:0,reason:'This resident is unavailable.'};
    const heldActivity=this.conversationHolds.get(n.id)?.values().next().value?.activity;
    const activity=this.goals.get(n.id)?.activity||heldActivity||n.activity;
    const busy=this.activeShift(n as RichActor)||this.restaurant.manages(n.id)||/cooking|buying|eating|sleeping|showering|delivering|delivery|collecting|carrying|sorting|repairing|sewing|cleaning|treating|consulting|checking|preparing|serving|coding|reviewing|patrolling|meeting (?!neighbours)/i.test(activity);
    let budget=this.busyConversations.get(n.id);
    const held=[...(this.conversationHolds.get(n.id)?.values()||[])].some(hold=>hold.until>Date.now());
    if(budget&&!held&&Date.now()>=Math.max(budget.cooldownUntil,budget.lastTurnAt+30000)){budget.replies=0;budget.cooldownUntil=0;if(Date.now()>=(budget.panelCooldownUntil||0)){this.busyConversations.delete(n.id);budget=undefined;}}
    const remainingReplies=busy?Math.max(0,2-(budget?.replies||0)):Number.MAX_SAFE_INTEGER;
    let reason='';
    if(!this.conversationAvailable(p,n))reason=n.vehicle?'Let me park first. We can talk when I’m on foot.':n.jailUntil||n.hospitalUntil||n.needs.health<15?'I can’t talk right now. Please come back later.':'I can’t stop right now. Catch me nearby when I’m free.';
    else if(busy&&budget&&(budget.cooldownUntil>Date.now()||budget.replies>=2))reason=`I need to get back to ${activity.toLowerCase()}. Let’s catch up later.`;
    return {available:!reason,busy,briefReply:busy,activity,remainingReplies,reason};
  }
  private endConversationPanel(playerId:string){
    const panel=this.conversationPanels.get(playerId);if(!panel)return;
    this.conversationPanels.delete(playerId);this.conversationHolds.get(panel.npcId)?.delete(panel.key);
    const n=this.state.npcs[panel.npcId];if(n&&!this.conversationHeld(n)&&n.activity.startsWith('Talking with '))n.activity=panel.activity;
  }
  private openConversationPanel(playerId:string,npcId:string):string|undefined{
    const previous=this.conversationPanels.get(playerId);
    if(previous?.npcId===npcId&&(this.conversationHolds.get(npcId)?.get(previous.key)?.until||0)>Date.now())return;
    this.endConversationPanel(playerId);
    const p=this.state.players[playerId],n=this.state.npcs[npcId],availability=this.conversationAvailability(playerId,npcId);
    if(!p||!n||!availability.available)return availability.reason;
    if(availability.busy){const budget=this.busyConversations.get(n.id)||{replies:0,lastTurnAt:Date.now(),cooldownUntil:0,panelCooldownUntil:0};if((budget.panelCooldownUntil||0)>Date.now())return 'I need to keep moving. We can have a quick word, but I can’t stop again yet.';budget.panelCooldownUntil=Date.now()+50000;this.busyConversations.set(n.id,budget);}
    let holds=this.conversationHolds.get(n.id);if(!holds){holds=new Map();this.conversationHolds.set(n.id,holds);}
    const key=Symbol();holds.set(key,{playerId,until:Date.now()+(availability.busy?20000:60000),activity:availability.activity});
    this.conversationPanels.set(playerId,{npcId,key,activity:availability.activity});n.activity='Talking with '+p.name;
  }
  /** Keep an available nearby resident present while their network reply is pending. */
  beginConversation(playerId:string,npcId:string):()=>void{
    const p=this.state.players[playerId],n=this.state.npcs[npcId];
    if(!p||!n)return ()=>{};
    const availability=this.conversationAvailability(playerId,npcId);if(!availability.available)return ()=>{};
    if(availability.busy){const budget=this.busyConversations.get(n.id)||{replies:0,lastTurnAt:Date.now(),cooldownUntil:0};budget.replies++;budget.lastTurnAt=Date.now();this.busyConversations.set(n.id,budget);}
    let holds=this.conversationHolds.get(n.id);if(!holds){holds=new Map();this.conversationHolds.set(n.id,holds);}
    const key=Symbol(),hold={playerId,until:Date.now()+75000,activity:availability.activity};holds.set(key,hold);n.activity='Talking with '+p.name;
    let released=false;
    return ()=>{if(!released){released=true;const budget=this.busyConversations.get(n.id),finished=availability.busy&&budget&&budget.replies>=2;if(finished){budget.cooldownUntil=Date.now()+30000;for(const panelPlayerId of [...this.conversationPanels.keys()])if(this.conversationPanels.get(panelPlayerId)?.npcId===n.id)this.endConversationPanel(panelPlayerId);}hold.until=Math.min(hold.until,Date.now()+(finished?0:availability.busy?3000:8000));if(finished){n.activity=availability.activity;this.conversationHeld(n);}}};
  }
  private conversationHeld(n:Actor):boolean{
    const holds=this.conversationHolds.get(n.id);if(!holds)return false;
    let held=false,resumeActivity='';
    for(const [key,hold]of holds){const p=this.state.players[hold.playerId];if(hold.until<=Date.now()||!p||!this.conversationAvailable(p,n)){holds.delete(key);resumeActivity=hold.activity;}else{held=true;n.activity='Talking with '+p.name;}}
    if(!holds.size){this.conversationHolds.delete(n.id);if(n.activity.startsWith('Talking with ')&&resumeActivity)n.activity=resumeActivity;}
    return held;
  }
  private conversationProgress(p:Actor,n:Actor,text:string,trustDelta:number,affectionDelta=0):boolean{
    const r=this.relation(n,p.id),own=this.relation(p,n.id),trust=clamp(Number.isFinite(trustDelta)?trustDelta:0,-10,4),affection=clamp(Number.isFinite(affectionDelta)?affectionDelta:0,-8,4);
    // Disrespect has consequences immediately. Positive progress is paced per pair,
    // across greetings and generated dialogue, and survives saving/reconnecting.
    if(trust<0)r.trust=clamp(r.trust+trust);
    if(affection<0)r.affection=clamp(r.affection+affection);
    const normalized=text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,'').replace(/\s+/g,' ').slice(0,700);
    if(trust<0||text.trim()&&!normalized||isNumberRequest(text)||r.lastConversationAt!==undefined&&this.state.minutes-r.lastConversationAt<CONVERSATION_INTERVAL||normalized&&r.lastConversationText===normalized)return false;
    r.firstConversationAt??=this.state.minutes;r.lastConversationAt=this.state.minutes;r.lastConversationText=normalized;
    r.conversations=conversationCount(r)+1;r.trust=clamp(r.trust+Math.max(0,trust));r.affection=clamp(r.affection+Math.max(0,affection));
    own.firstConversationAt??=this.state.minutes;own.lastConversationAt=this.state.minutes;own.lastConversationText=normalized;own.conversations=conversationCount(own)+1;own.trust=clamp(own.trust+Math.max(0,trust));
    return true;
  }
  private transaction(a:Actor,amount:number,reason:string){if(this.state.npcs[a.id]&&amount>0&&/wages|delivery completed|Customer sale/i.test(reason))a.earnedIncome=(a.earnedIncome||0)+amount;a.cash=Math.round((a.cash+amount)*100)/100;this.state.ledger.push({at:this.state.minutes,actor:a.id,amount,reason});this.state.ledger=this.state.ledger.slice(-500);}
  private news(title:string,body:string,suspect?:string){this.state.news.unshift({id:uid('news'),title,body,at:this.state.minutes,suspect});this.state.news=this.state.news.slice(0,80);}
  private broadcast(text:string){for(const p of Object.values(this.state.players))if(p.online)this.say(p.id,text);}
  addPlayer(id:string,name:string,gender:Gender,color=0xe6b75f){
    if(this.state.players[id]){this.setOnline(id,true);return this.state.players[id];}
    if(Object.keys(this.state.players).length>=4)throw new Error('This private town already has four residents.');
    const i=Object.keys(this.state.players).length;
    const p:Actor={id,name:name.trim().slice(0,24)||'New resident',gender:gender==='female'?'female':'male',zone:'playerhome',home:'playerhome',workplace:'',job:'Unemployed',x:10+i,y:15,color,skin:0xc9946e,hair:0x272329,facing:'down',activity:'Arriving in Indore',cash:2500,bank:1500,needs:freshNeeds(),inventory:{groceries:2,poha:1},relationships:{},contacts:[],wanted:0,jailUntil:0,hospitalUntil:0,online:true,debt:0,rentDue:this.state.minutes+7*1440,taskProgress:0};
    this.state.players[id]=p;p.sleepBedId=assignedBed(p,this.props(p.home),this.actors())?.id;ensureRentals(this.state);rentalTick(this.state);if(!this.state.hostId)this.state.hostId=id;this.say(id,'Welcome home! E opens doors and interacts. Your phone has jobs, contacts and the map.');return p;
  }
  setOnline(id:string,online:boolean){
    const p=this.state.players[id];if(!p)return;p.online=online;
    if(online){if(p.suspendedAt!==undefined){const elapsed=this.state.minutes-p.suspendedAt;if(p.rentDue)p.rentDue+=elapsed;if(p.jailUntil>p.suspendedAt)p.jailUntil+=elapsed;if(p.hospitalUntil>p.suspendedAt)p.hospitalUntil+=elapsed;if(p.taskUntil)p.taskUntil+=elapsed;if(p.workStarted)p.workStarted+=elapsed;employmentResumed(this.state,p,this.employmentHooks());delete p.suspendedAt;}syncWorkOutfit(p,this.state.minutes);p.activity=p.jailUntil>this.state.minutes?'In police custody':p.hospitalUntil>this.state.minutes?'Hospital recovery':'Back in the mohalla';}
    else {if(p.taxiRideId&&!p.ridingVehicleId)this.taxis.command(p,{type:'taxiCancel'});p.suspendedAt??=this.state.minutes;this.inputs.delete(id);this.goals.delete(id);this.underworld.cancelAttempt(id);this.endConversationPanel(id);}
  }
  tick(realSeconds:number){
    if(!Number.isFinite(realSeconds)||realSeconds<=0||!Object.values(this.state.players).some(p=>p.online))return;
    const speed=this.state.speed;
    let remain=Math.min(realSeconds,60)*speed;
    if(speed<=0)return;
    // Commands cannot add or replace actors during this synchronous tick.
    // Reuse the roster while simulating, then discard it before the next command.
    this.tickActors=this.actors();
    const ids=Object.keys(this.state.npcs);
    this.tickNpcIndexes=new Map(ids.map((id,index)=>[id,index]));
    this.tickSortedNpcIndexes=new Map([...ids].sort().map((id,index)=>[id,index]));
    // Advance the whole simulation in small game-time steps at every speed.
    // Larger real-time steps at 20× skipped decisions, parking and handoffs.
    try{while(remain>1e-9){const gameStep=Math.min(remain,.25);this.step(gameStep/speed);remain-=gameStep;}}
    finally{this.tickActors=undefined;this.tickNpcIndexes=undefined;this.tickSortedNpcIndexes=undefined;}
    this.state.revision++;
  }
  private step(dt:number){
    const speed=this.state.speed;if(speed<=0)return;const gm=dt*speed;this.state.minutes+=gm;
    this.vehiclePositions=new Map(this.state.vehicles.filter(v=>v.driver).map(v=>[v.id,{x:v.x,y:v.y}]));
    this.nightlife.tick(gm);
    for(const a of this.actors()){
      if(this.state.players[a.id]&&!a.online)continue;
      this.needs(a,gm);
      if(a.emoteUntil&&this.state.minutes>=a.emoteUntil){delete a.emoteUntil;if(a.activity.startsWith('emote:'))a.activity='Standing';}
      if(a.hospitalUntil>0&&this.state.minutes>=a.hospitalUntil){a.hospitalUntil=0;a.needs.health=Math.max(a.needs.health,75);a.activity='Discharged from hospital';this.goals.delete(a.id);}
      if(a.jailUntil>0&&this.state.minutes>=a.jailUntil){a.jailUntil=0;a.wanted=0;a.zone='town';Object.assign(a,building('police')!.door);a.activity='Released from custody';this.goals.delete(a.id);}
      const input=this.inputs.get(a.id);
      if(input){input.ttl-=dt;if(input.ttl<=0)this.inputs.delete(a.id);else if(!a.jailUntil&&!a.hospitalUntil&&a.needs.health>5&&(a.intoxication?.blackoutUntil||0)<=this.state.minutes)this.move(a,input.dx,input.dy,dt*speed,input.run);}
      if(a.taskUntil){const station=this.props(a.zone).find(prop=>prop.id===a.taskStationId),target=a.taskTargetId?(a.role==='paramedic'?this.actor(a.taskTargetId):this.state.incidents.find(i=>i.id===a.taskTargetId)):undefined;
        if(a.taskZone&&a.zone!==a.taskZone||a.taskStationId&&(!station||propDistance(a,station)>3)||a.taskTargetId&&(!target||target.zone!==a.zone||distance(a,target)>(a.role==='paramedic'?4:5))){employmentTaskFailed(this.state,a);delete a.taskUntil;delete a.workStarted;delete a.taskZone;delete a.taskStationId;delete a.taskTargetId;a.taskProgress=0;a.activity='Work task cancelled';this.say(a.id,'Task cancelled: stay beside your workstation or field target until it is complete.');}}
      if(a.taskUntil){a.taskProgress=clamp((1-(a.taskUntil-this.state.minutes)/12)*100);if(this.state.minutes>=a.taskUntil)this.finishWork(a);}
      const goal=this.goals.get(a.id);if(goal&&(a.urgentNeed||!this.conversationHeld(a)))this.followGoal(a,goal,gm);
      if(this.state.npcs[a.id])this.npcIncome(a,gm);
    }
    this.brainTime+=gm;if(this.brainTime>=2){this.brainTime=0;for(const n of Object.values(this.state.npcs))this.think(n as RichActor);this.appointments();}
    this.economyTime+=gm;if(this.economyTime>=15){this.economyTime=0;this.economy();}
    this.restaurant.tick(gm);
    this.taxis.tick(gm); if(!this.state.townLife)this.state.townLife={animals:createAnimals()}; const _d=Math.floor(this.state.minutes/1440); this.state.townLife.weather=weatherForDay(_d); this.state.townLife.event=townEventForDay(_d); tickAnimals(this.state.townLife.animals,1); this.state.townLife.news=townNews(_d,[]);
    this.drivingConsequences();
    this.underworld.tick(gm);
    this.gangs.tick(gm);this.gangCombat.tick(gm);
    employmentTick(this.state,gm,this.employmentHooks());
    rentalTick(this.state);workplaceMessagesTick(this.state);
    this.incidents(gm);this.animals(gm);this.traffic(gm);
    for(const[id,r]of this.pendingAffection)if(r.until<this.state.minutes)this.pendingAffection.delete(id);
  }
  private needs(a:RichActor,gm:number){
    if(a.jailUntil||a.hospitalUntil){a.needs.hunger=clamp(a.needs.hunger+gm*.3);a.needs.water=clamp(a.needs.water+gm*.4);a.needs.energy=clamp(a.needs.energy+gm*.5);if(a.hospitalUntil)a.needs.health=clamp(a.needs.health+gm*.5);return;}
    const sleeping=a.activity==='Sleeping';
    a.needs.hunger=clamp(a.needs.hunger-gm*.075);a.needs.water=clamp((a.needs.water??85)-gm*(sleeping?.035:.10));a.needs.energy=clamp(a.needs.energy+gm*(sleeping?.22:-.048));a.needs.hygiene=clamp(a.needs.hygiene-gm*.037);a.needs.social=clamp(a.needs.social-gm*.021);
    if(a.activity==='Showering')a.needs.hygiene=clamp(a.needs.hygiene+gm*3);
    if(a.needs.hunger<8||a.needs.energy<3){a.needs.health=clamp(a.needs.health-gm*.18);if(a.needs.health<6)this.injure(a,5,'exhaustion');}
    else if(a.needs.hunger>55&&a.needs.energy>45&&a.needs.water>40)a.needs.health=clamp(a.needs.health+gm*.025);
    if(a.needs.water<8){a.needs.health=clamp(a.needs.health-gm*.10);if(a.needs.health<6)this.injure(a,5,'dehydration');}
    if(a.needs.hygiene<8){a.needs.health=clamp(a.needs.health-gm*.04);if(a.needs.health<6)this.injure(a,5,'illness');}
    if(a.following&&!a.deliveryReturn&&!npcNeedsRecovery(a)){const target=this.actor(a.following);if(target&&target.online!==false&&(!a.followUntil||a.followUntil>this.state.minutes)&&!this.activeShift(a)){this.setGoal(a,target.zone,target,'Following '+target.name);}else{delete a.following;delete a.followUntil;this.goals.delete(a.id);}}
  }
  private move(a:Actor,dx:number,dy:number,gm:number,run=false){
    if(a.ridingVehicleId||(a.intoxication?.blackoutUntil||0)>this.state.minutes)return;
    const len=Math.hypot(dx,dy);if(!len)return;dx/=Math.max(1,len);dy/=Math.max(1,len);const vehicle=this.state.vehicles.find(v=>v.id===a.vehicle);const speed=movementSpeed(a,vehicle,run);
    ({dx,dy}=impairedDirection(a,dx,dy,this.state.minutes));
    if(vehicle&&(vehicle.fuel<=0||vehicle.health<5)){this.say(a.id,'Vehicle needs fuel or repairs.');return;}
    const origin={x:a.x,y:a.y};
    const mx=dx*speed*gm,my=dy*speed*gm;
    const steps=Math.max(1,Math.ceil(Math.hypot(mx,my)/.3));
    for(let i=0;i<steps;i++){
      if(isOpen(a.zone,a.x+mx/steps,a.y,this.props(a.zone)))a.x+=mx/steps;
      if(isOpen(a.zone,a.x,a.y+my/steps,this.props(a.zone)))a.y+=my/steps;
    }
    a.facing=Math.abs(dx)>Math.abs(dy)?dx>0?'right':'left':dy>0?'down':'up';a.activity=vehicle?'Driving '+vehicle.name:run&&a.needs.energy>=12?'Running':'Walking';
    if(vehicle){recordDeliveryDrive(a,vehicle,distance(origin,a));vehicle.x=a.x;vehicle.y=a.y;vehicle.facing=a.facing;vehicle.fuel=clamp(vehicle.fuel-gm*.025);if(alcoholLevel(a)>=45&&distance(origin,a)<.01)this.vehicleImpact(a,vehicle,'obstacle',undefined);}
  }
  private vehicleImpact(driver:Actor,vehicle:Vehicle,key:string,victim?:Actor){
    const cooldown=`${vehicle.id}:${key}`;
    if((this.collisionCooldowns.get(cooldown)||0)>this.state.minutes)return false;
    this.collisionCooldowns.set(cooldown,this.state.minutes+10);
    vehicle.health=clamp(vehicle.health-(victim?12:18));
    if(victim)this.injure(victim,45,'road collision');
    if(alcoholLevel(driver)>=45)this.injure(driver,18,'impaired driving collision');
    if(victim)this.recordCrime(driver,'dangerous driving',victim.id);
    if(this.state.players[driver.id])this.say(driver.id,'Collision: vehicle damaged. Visit Patel Motors for repairs.');
    return true;
  }
  private drivingConsequences(){
    for(const actor of this.actors())if(alcoholLevel(actor)<1&&actor.dui){delete actor.dui.episode;delete actor.dui.chargedEpisode;}
    for(const vehicle of this.state.vehicles){
      const driver=this.actor(vehicle.driver||''),origin=this.vehiclePositions.get(vehicle.id);
      if(!driver||!origin||driver.zone!=='town'||driver.online===false||distance(origin,vehicle)<.01)continue;
      const drunk=alcoholLevel(driver)>=45;
      if(drunk){
        const dui=driver.dui||={offences:0};dui.episode??=this.state.minutes;dui.lastMovedAt=this.state.minutes;
        const existing=this.state.incidents.some(i=>i.suspectId===driver.id&&i.crimeKind==='drink-driving'&&!['resolved','treated','extinguished'].includes(i.status));
        if(dui.chargedEpisode!==dui.episode&&!existing&&Object.values(this.state.npcs).some(officer=>officer.job==='Police officer'&&this.activeShift(officer)&&officer.needs.health>30&&!officer.jailUntil&&!officer.hospitalUntil&&this.visible(officer,driver)))this.recordCrime(driver,'drink-driving');
      }
      // Existing pedestrian collisions now share a cooldown with NPC incidents.
      if(this.state.players[driver.id]||drunk){
        for(const victim of this.actors())if(victim.id!==driver.id&&victim.zone==='town'&&!victim.vehicle&&!victim.ridingVehicleId&&victim.needs.health>10&&(!this.state.players[victim.id]||this.state.pvp)&&distance(victim,vehicle)<.7)this.vehicleImpact(driver,vehicle,victim.id,victim);
        for(const other of this.state.vehicles)if(other.id!==vehicle.id&&other.zone==='town'&&distance(other,vehicle)<.9&&this.vehicleImpact(driver,vehicle,other.id))other.health=clamp(other.health-5);
      }
    }
    for(const [key,until]of this.collisionCooldowns)if(until<this.state.minutes-60)this.collisionCooldowns.delete(key);
  }
  private localGoalPoint(a:Actor,g:Goal):Point {
    return a.zone===g.zone?standAt(a.zone,g.point,this.props(a.zone)):a.zone!=='town'?building(a.zone)!.interior.spawn:building(g.zone)?.door||g.point;
  }
  /** Stop an old commute before an immediate need action replaces its activity. */
  private interruptGoal(a:Actor,keepVehicle=false){
    const goal=this.goals.get(a.id);
    if(goal?.commute){
      const vehicle=this.state.vehicles.find(v=>v.id===goal.commute!.vehicleId);
      if(vehicle?.driver===a.id){if(keepVehicle)delete vehicle.parkingTarget;else this.leaveCommuterCar(a);}
      else if(vehicle&&!vehicle.driver)delete vehicle.parkingTarget;
    }
    this.goals.delete(a.id);this.failedRoutes.delete(a.id);delete a.target;delete a.targetZone;
  }
  private leaveCommuterCar(a:Actor){
    if(!a.vehicle)return;
    const vehicle=this.state.vehicles.find(v=>v.id===a.vehicle);
    if(vehicle?.driver===a.id){delete vehicle.driver;delete vehicle.parkingTarget;}
    delete a.vehicle;
  }
  private commuterDriveLeg(vehicle:Vehicle,parking:ParkingSpot):{stage:'merge'|'drive'|'park';path:Point[]}|undefined {
    if(!isRoadPoint(vehicle)){
      // A saved manoeuvre close to its reserved bay can finish parking directly.
      if(vehicle.driver&&vehicle.parkingTarget&&distance(vehicle,parking)<3){
        const path=parkingConnector(vehicle,parking);if(path.length)return{stage:'park',path};
      }
      const road=vehicle.parking&&distance(vehicle,vehicle.parking)<2?vehicle.parking.road:closestOnRoad(vehicle);
      const path=parkingConnector(vehicle,road);
      if(path.length&&findPath('town',road,parking.road,undefined,true).length)return{stage:'merge',path};
      return;
    }
    const path=findPath('town',vehicle,parking.road,undefined,true);
    return path.length?{stage:'drive',path}:undefined;
  }
  private goalPath(a:Actor,g:Goal):Point[] {
    const local=this.localGoalPoint(a,g);
    delete g.commute;
    if(a.vehicle&&(a.zone!=='town'||!this.state.vehicles.some(v=>v.id===a.vehicle&&v.driver===a.id)))this.leaveCommuterCar(a);
    if(a.zone==='town'&&this.state.npcs[a.id]){
      if(alcoholLevel(a)>=20&&!riskyNightlifeDriver(a)){
        if(a.vehicle)this.leaveCommuterCar(a);
        return findPath(a.zone,a,local,this.props(a.zone));
      }
      const vehicle=journeyVehicle(this.state,a,g.activity);
      const required=g.priority!=='need'&&requiresDeliveryVehicle(a,g.activity);
      if(required&&a.vehicle&&a.vehicle!==vehicle?.id)this.leaveCommuterCar(a);
      const driving=vehicle&&a.vehicle===vehicle.id&&vehicle.driver===a.id;
      const available=vehicle&&!a.vehicle&&!vehicle.driver&&vehicle.zone==='town'&&vehicle.fuel>0&&vehicle.health>=5;
      if(vehicle&&(driving||available&&(required||distance(a,local)>20&&distance(a,vehicle)<distance(a,local)*.7))){
        const parking=chooseParkingSpot(this.state,g.zone==='town'?g.point:g.zone,vehicle.id);
        const leg=parking&&vehicle.fuel>0&&vehicle.health>=5?this.commuterDriveLeg(vehicle,parking):undefined;
        const path=driving?leg?.path:leg?findPath('town',a,vehicle):undefined;
        if(parking&&leg&&path?.length){vehicle.parkingTarget=parking;g.commute={vehicleId:vehicle.id,stage:driving?leg.stage:'collect',parking};return path;}
        if(driving)this.leaveCommuterCar(a);
      }
      if(vehicle&&!vehicle.driver)delete vehicle.parkingTarget;
      if(required&&a.zone!==g.zone)return [];
    }
    return findPath(a.zone,a,local,this.props(a.zone));
  }
  private journeyActivity(a:Actor,g:Goal){
    a.activity=(a.vehicle?g.commute?.stage==='park'?'Parking':g.commute?.stage==='merge'?'Pulling out':'Driving':this.state.npcs[a.id]&&isMealJourney(g.activity)?'Running':'Walking')+' · '+g.activity;
  }
  private setGoal(a:Actor,zone:string,point:Point,activity:string,priority?:'need'){
    if(a.urgentNeed&&priority!=='need')return;
    if(activity==='Sleeping'&&!assignedBed(a,this.props(zone),this.actors())){this.goals.delete(a.id);delete a.target;delete a.targetZone;a.activity='Needs another bed at home';return;}
    if(a.zone===zone&&a.activity===activity){
      const at=standAt(zone,point,this.props(zone));
      if(distance(a,at)<.8&&lineOfSight(zone,a,at,this.props(zone)))return;
    }
    const key=`${priority||'routine'}:${zone}:${Math.round(point.x)}:${Math.round(point.y)}:${activity}`;
    const old=this.goals.get(a.id);if(old?.key===key)return;
    const failed=this.failedRoutes.get(a.id);if(failed?.key===`${a.zone}>${key}`&&failed.until>this.state.minutes)return;
    const goal:Goal={zone,point:{...point},activity,path:[],key,priority};
    goal.path=this.goalPath(a,goal);
    a.target={...point};a.targetZone=zone;
    if(!goal.path.length){this.failRoute(a,goal);return;}
    this.failedRoutes.delete(a.id);this.goals.set(a.id,goal);this.journeyActivity(a,goal);
  }
  private failRoute(a:Actor,g:Goal){
    if(g.commute){const v=this.state.vehicles.find(v=>v.id===g.commute!.vehicleId);if(v&&!v.driver)delete v.parkingTarget;if(g.commute.stage!=='collect')this.leaveCommuterCar(a);}
    this.goals.delete(a.id);this.failedRoutes.set(a.id,{key:`${a.zone}>${g.key}`,until:this.state.minutes+10});a.activity='Waiting for a clear route';
  }
  private followGoal(a:Actor,g:Goal,gm:number){
    if(a.needs.health<6&&!a.hospitalUntil)return;
    if(g.commute){
      const v=this.state.vehicles.find(v=>v.id===g.commute!.vehicleId);
      const available=v&&v.zone==='town'&&v.fuel>0&&v.health>=5&&(g.commute.stage==='collect'?!v.driver:v.driver===a.id&&a.vehicle===v.id);
      if(!available){this.leaveCommuterCar(a);if(g.priority!=='need'&&requiresDeliveryVehicle(a,g.activity)){this.failRoute(a,g);return;}delete g.commute;g.path=findPath(a.zone,a,this.localGoalPoint(a,g),this.props(a.zone));if(!g.path.length){this.failRoute(a,g);return;}}
    }
    this.journeyActivity(a,g);
    const vehicle=this.state.vehicles.find(v=>v.id===a.vehicle);
    let move=gm*(vehicle?g.commute&&['merge','park'].includes(g.commute.stage)?2.2:vehicleSpeed(vehicle.kind):this.state.npcs[a.id]&&isMealJourney(g.activity)?5.2:2.65)*impairmentFactor(a,!!vehicle);let guard=0;
    const origin={x:a.x,y:a.y};
    while(g.path.length&&move>0&&guard++<120){const next=g.path[0],d=distance(a,next);if(d<.05){g.path.shift();continue;}const step=Math.min(d,move),dx=(next.x-a.x)/d,dy=(next.y-a.y)/d;a.x+=dx*step;a.y+=dy*step;a.facing=Math.abs(dx)>Math.abs(dy)?dx>0?'right':'left':dy>0?'down':'up';move-=step;if(step>=d-.001)g.path.shift();}
    if(vehicle){recordDeliveryDrive(a,vehicle,distance(origin,a));vehicle.x=a.x;vehicle.y=a.y;vehicle.zone=a.zone;vehicle.facing=a.facing;if(distance(origin,a)>.001)vehicle.fuel=clamp(vehicle.fuel-gm*.025);}
    if(g.path.length)return;
    if(g.commute){
      const trip=g.commute,v=this.state.vehicles.find(v=>v.id===trip.vehicleId);
      if(trip.stage==='collect'&&v&&!v.driver&&v.fuel>0&&v.health>=5&&distance(a,v)<.8){
        const leg=this.commuterDriveLeg(v,trip.parking);
        if(leg){a.vehicle=v.id;v.driver=a.id;a.x=v.x;a.y=v.y;delete v.parking;trip.stage=leg.stage;g.path=leg.path;this.journeyActivity(a,g);return;}
      }
      if(trip.stage==='merge'&&v){
        const path=findPath('town',a,trip.parking.road,undefined,true);
        if(path.length){trip.stage='drive';g.path=path;this.journeyActivity(a,g);return;}
      }
      if(trip.stage==='drive'&&v){
        if(this.state.vehicles.some(other=>other.id!==v.id&&other.zone==='town'&&!other.driver&&distance(other,trip.parking)<2.8)){
          const alternate=chooseParkingSpot(this.state,g.zone==='town'?g.point:g.zone,v.id);
          const path=alternate&&findPath('town',a,alternate.road,undefined,true);
          if(alternate&&path?.length){trip.parking=alternate;v.parkingTarget=alternate;g.path=path;return;}
          this.failRoute(a,g);return;
        }
        const path=parkingConnector(a,trip.parking);
        if(path.length){trip.stage='park';g.path=path;this.journeyActivity(a,g);return;}
      }
      if(trip.stage==='park'&&v){v.parking={...trip.parking};v.facing=trip.parking.facing;}
      if(trip.stage!=='collect')this.leaveCommuterCar(a);
      else {if(v&&!v.driver)delete v.parkingTarget;if(g.priority!=='need'&&requiresDeliveryVehicle(a,g.activity)){this.failRoute(a,g);return;}}
      delete g.commute;
      g.path=findPath(a.zone,a,this.localGoalPoint(a,g),this.props(a.zone));
      this.journeyActivity(a,g);if(!g.path.length)this.failRoute(a,g);return;
    }
    if(a.zone!==g.zone){
      const portal=a.zone==='town'?building(g.zone)?.door:building(a.zone)?.interior.spawn;
      if(!portal||distance(a,portal)>.8||!lineOfSight(a.zone,a,portal,this.props(a.zone))){this.failRoute(a,g);return;}
      const gangGate=Object.values(GANGS).find(gang=>gang.roomId===(a.zone==='town'?g.zone:a.zone));
      if(gangGate&&this.gangCombat)this.gangCombat.observeGate(a,gangGate.id);
      if(a.zone!=='town'){const old=building(a.zone)!;a.zone='town';a.x=old.door.x;a.y=old.door.y;}
      else {const dest=building(g.zone);if(!dest){this.goals.delete(a.id);return;}if(a.vehicle){const vehicle=this.state.vehicles.find(v=>v.id===a.vehicle);if(vehicle){vehicle.x=dest.door.x;vehicle.y=dest.door.y;vehicle.zone='town';delete vehicle.driver;}delete a.vehicle;}a.zone=dest.id;a.x=dest.interior.spawn.x;a.y=dest.interior.spawn.y;}
      g.path=this.goalPath(a,g);this.journeyActivity(a,g);if(!g.path.length)this.failRoute(a,g);return;
    }
    const finalPoint=standAt(a.zone,g.point,this.props(a.zone));if(distance(a,finalPoint)>.8||distance(finalPoint,g.point)>4){this.failRoute(a,g);return;}
    a.activity=g.activity;
    if(/Coding at (?:home )?laptop|Reviewing project tasks/.test(g.activity))a.facing='up';
    delete a.target;delete a.targetZone;this.goals.delete(a.id);
    if(g.activity.includes('Buying food'))this.npcMeal(a);
    if(g.activity.includes('Buying groceries'))this.npcGroceries(a);
    if(g.activity==='Cooking a meal')this.eat(a,'groceries');
    if(g.activity.includes('Shower'))a.needs.hygiene=100;
    if(g.activity==='Drinking water')a.needs.water=100;
  }
  private activeShift(a:Actor,at=this.state.minutes,lead=0):boolean{
    return onShift(a,at,this.npcIndex(a.id),lead);
  }
  /** Shared households stagger home days so one laptop has one worker per day. */
  private npcHomeWorkDay(a:Actor):boolean{
    if(a.job!=='Software developer'||!this.props(a.home).some(prop=>prop.kind==='desk'))return false;
    const status=remoteWorkStatus(a,this.state.minutes);
    if(!status.today&&status.remaining<=0)return false;
    if(status.today)return true;
    // Cap remote attendance at two developers and one per household laptop.
    const weekday=mod(Math.floor(this.state.minutes/1440),7);
    if(weekday>=5)return false;
    const garden=['tanya','aditi','yash'];
    const gardenIndex=garden.indexOf(a.id);
    // Three developers share one laptop; rotate who uses a single home day.
    const days=gardenIndex>=0?[[0,2],[1,3],[4]][mod(gardenIndex-status.week,3)]:a.id==='rahul'?[0,3]:a.id==='ananya'?[1,4]:[];
    return days.includes(weekday);
  }
  private npcAtHomeLaptop(a:Actor):boolean{
    return a.job==='Software developer'&&a.zone===a.home&&!a.vehicle&&a.activity==='Coding at home laptop'
      &&!this.goals.has(a.id)&&this.props(a.home).some(prop=>prop.kind==='desk'&&propDistance(a,prop)<=2.5);
  }
  private npcOnDuty(a:Actor):boolean{
    if(a.urgentNeed||!this.activeShift(a)||a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes||a.needs.health<15||alcoholLevel(a)>=45)return false;
    const activity=this.goals.get(a.id)?.activity||a.activity;
    if(taxiOnDuty(this.state,a))return true;
    if(this.state.incidents.some(incident=>incident.responderId===a.id&&!['resolved','treated','extinguished'].includes(incident.status)))return true;
    if(a.job==='Food delivery rider'&&(a.deliveryReturn||this.state.foodOrders?.some(order=>order.courierId===a.id&&['queued','preparing','delivering'].includes(order.status))))return true;
    if(a.job==='Police officer'&&/Patrolling|Pursuing|Investigating|Collecting patrol car|Returning to duty/i.test(activity))return true;
    if(a.job==='Courier'&&/Delivering fresh shop supplies|Sorting delivery parcels/i.test(activity))return true;
    if(this.npcAtHomeLaptop(a)&&isRemoteWorkDay(a,this.state.minutes)&&this.npcHomeWorkDay(a))return true;
    return a.zone===a.workplace&&!/Sleeping|Eating|Cooking a meal|Going to a table|Sitting at table|Waiting.*meal delivery|Buying food|Buying groceries|Drinking|Showering|Relaxing|Meeting|Talking with/i.test(activity);
  }
  private npcIncome(a:Actor,minutes:number){
    if(a.gangResident)return;
    const day=Math.floor(this.state.minutes/1440);
    if(a.job==='Unemployed'){
      if((a.lastSupportDay??-1)<day){(()=>{const aid=this.state.communityAid??(this.state.communityAid=createCommunityAid());payUnemployedSupport(aid,day,a);a.cash-=400;this.transaction(a,400,'Daily unemployment support')})();a.lastSupportDay=day;}
      return;
    }
    // Home days are recorded only after arriving at a real laptop on duty.
    // The morning route, meals and urgent needs never reserve or earn a day.
    if(!a.urgentNeed&&a.needs.health>=15&&!(a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes)
      &&this.npcAtHomeLaptop(a)&&this.activeShift(a)&&this.npcHomeWorkDay(a)){
      beginRemoteWorkDay(a,this.state.minutes);verifyRemoteWorkDay(a,this.state.minutes);
    }
    if(!this.npcOnDuty(a))return;
    const shift=shiftAt(a,this.state.minutes);if(!shift)return;
    // An overnight shift belongs to the day it began, including after reload.
    const shiftDay=shift.day;
    if((a.lastPaidDay??-1)>=shiftDay)return;
    if(!a.npcWork||a.npcWork.day!==shiftDay)a.npcWork={day:shiftDay,minutes:0};
    // Two actual hours (one quarter of shorter shifts) qualifies for daily pay.
    // Breaks and commutes used to prevent many residents reaching four hours;
    // delivery routes and emergency response are paid work too.
    const required=Math.min(120,Math.max(15,(shift.end-shift.start)/4));
    a.npcWork.minutes=Math.min(required,Math.max(0,Number.isFinite(a.npcWork.minutes)?a.npcWork.minutes:0)+minutes);
    if(a.npcWork.minutes<required)return;
    const salary=a.salary??430;
    if(!Number.isFinite(salary)||salary<=0)return;
    (()=>{const aid=this.state.communityAid??(this.state.communityAid=createCommunityAid());const gross=Math.round(salary*1.5);const net=paySalaryThroughAid(aid,day,a,gross);a.cash-=net;this.transaction(a,net,'Daily wages');reviewCommunityAid(aid,day,20000)})();a.lastPaidDay=shiftDay;
  }
  private anchor(a:Actor,kind:string,zone=a.zone):Point{
    if(kind==='bed'){
      const bed=assignedBed(a,this.props(zone),this.actors());
      if(bed){a.sleepBedId=bed.id;return bedFoot(bed);}
    }
    const roomProps=this.props(zone), props=roomProps.filter(p=>p.kind===kind);
    const peers=kind==='bed'?this.actors().filter(n=>n.home===zone):Object.values(this.state.npcs).filter(n=>n.workplace===zone&&(kind!=='stove'||n.job==='Restaurant chef'));
    const i=Math.max(0,peers.findIndex(n=>n.id===a.id));
    // Assign each Narmada Tech worker a dedicated chair facing their laptop.
    // The previous room had five desks for six office employees.
    if(zone==='office'&&kind==='desk'&&props.length){
      const desk=props.slice().sort((left,right)=>left.id.localeCompare(right.id,undefined,{numeric:true}))[i%props.length];
      const number=/desk(\d+)$/.exec(desk.id)?.[1];
      const chair=number===undefined?undefined:roomProps.find(prop=>prop.id===`office:chair${number}`);
      if(chair)return{x:chair.x+(chair.w||1)/2,y:chair.y+(chair.h||1)/2};
    }
    const p=props[i%Math.max(1,props.length)];
    if(p&&kind==='counter'){
      const behind={x:p.x+Math.min((p.w||1)-.5,.7+Math.floor(i/Math.max(1,props.length))*1.7),y:p.y-.8};
      if(isOpen(zone,behind.x,behind.y,this.props(zone)))return behind;
    }
    return p?{x:p.x,y:p.y+(p.h||1)+.7}:building(zone)?.interior.spawn||{x:12,y:14};
  }
  private recoverNpcNeed(a:Actor):boolean {
    if(a.urgentNeed&&npcNeedSatisfied(a)){
      if(this.goals.get(a.id)?.priority==='need')this.interruptGoal(a,true);
      delete a.urgentNeed;
    }
    const kind=npcNeedKind(a);
    if(!kind)return false;
    // An existing meal delivery or table order already owns the food action.
    // Keep that real portion, seat and payment rather than starting another meal.
    if(kind==='food'&&(this.restaurant.hasPending(a.id)||this.state.dineInOrders?.some(order=>order.customerId===a.id&&!['completed','rejected','cancelled','leaving'].includes(order.status)))){
      delete a.urgentNeed;return false;
    }
    if(a.urgentNeed?.kind!==kind){
      this.interruptGoal(a,true);
      a.urgentNeed={kind,startedAt:this.state.minutes};
    }
    if(kind==='water'){
      const drink=foodKeys.find(key=>(SHOP_ITEMS[key]?.water||0)>0&&a.inventory[key]>0);
      if(drink){this.interruptGoal(a,true);this.eat(a,drink);return true;}
      const zone=this.props(a.zone).some(prop=>prop.kind==='sink')?a.zone:a.home;
      this.setGoal(a,zone,standAt(zone,this.anchor(a,'sink',zone),this.props(zone)),'Drinking water','need');
    }else if(kind==='food'){
      const snack=foodKeys.find(key=>(SHOP_ITEMS[key]?.hunger||0)>0&&a.inventory[key]>0);
      if(snack){this.interruptGoal(a,true);this.eat(a,snack);return true;}
      if(!a.inventory.groceries){a.inventory.groceries=1;a.debt=(a.debt||0)+25;this.remember(a,'community','Received an emergency meal on credit before returning to daily duties.');}
      this.setGoal(a,a.home,this.anchor(a,'stove',a.home),'Cooking a meal','need');
    }else if(kind==='rest'){
      this.setGoal(a,a.home,this.anchor(a,'bed',a.home),'Sleeping','need');
    }else this.setGoal(a,a.home,this.anchor(a,'shower',a.home),'Showering','need');
    return true;
  }
  private think(a:RichActor){
    if(this.taxis.think(a))return;
    if((a.intoxication?.blackoutUntil||0)>this.state.minutes)return;
    if(!npcNeedsRecovery(a)&&this.conversationHeld(a))return;
    if(a.jailUntil>this.state.minutes||a.hospitalUntil>this.state.minutes||a.needs.health<6)return;
    if(this.state.incidents.some(i=>i.responderId===a.id&&!['resolved','treated','extinguished'].includes(i.status)))return;
    if(this.state.incidents.some(i=>i.status==='gang'&&(i.actorId===a.id||i.suspectId===a.id)))return;
    if(a.deliveryReturn&&a.needs.health<20){this.injure(a,0,'unfit to continue riding');return;}
    if(this.recoverNpcNeed(a))return;
    if(this.gangCombat.busy(a)||this.gangCombat.flee(a))return;
    if((a.engagedUntil||0)>this.state.minutes)return;
    if(this.restaurant.manages(a.id))return;
    const meeting=this.state.appointments.find(v=>v.npcId===a.id&&['scheduled','arrived'].includes(v.status)&&this.state.minutes>=v.at-60&&this.state.minutes<=v.at+90);
    if(meeting&&!this.activeShift(a)){const b=building(meeting.buildingId);if(b)this.setGoal(a,b.id,{x:12,y:13},`Meeting ${this.actor(meeting.playerId)?.name||'a friend'}`);return;}
    if(a.following)return;
    if(a.leisure&&this.nightlife.think(a))return;
    if(a.leisureReturnUntil&&a.leisureReturnUntil>this.state.minutes&&!this.activeShift(a,this.state.minutes,40)){
      if(a.zone!==a.home){this.setGoal(a,a.home,building(a.home)!.interior.spawn,'Walking home after drinks');return;}
      delete a.leisureReturnUntil;
    }
    const m=mod(this.state.minutes,1440);
    const restWindow=npcRestWindow(a,this.state.minutes,this.npcIndex(a.id));
    if(!a.leisureReturnUntil&&this.nightlife.think(a))return;
    const officeDuty=a.workplace==='office'&&this.activeShift(a);
    if(officeDuty){
      const colleagues=Object.values(this.state.npcs).filter(n=>n.workplace==='office').sort((left,right)=>left.id.localeCompare(right.id));
      const lunchStart=Math.floor(this.state.minutes/1440)*1440+720+Math.max(0,colleagues.indexOf(a))*15;
      const slot=Math.floor(this.state.minutes/1440)*3+1;
      if(a.mealSlot!==slot&&this.state.minutes>=lunchStart&&this.state.minutes<lunchStart+15){
        this.interruptGoal(a);const snack=foodKeys.find(k=>(SHOP_ITEMS[k]?.hunger||0)>20&&a.inventory[k]>0);
        if(snack||a.inventory.groceries>0)this.eat(a,snack||'groceries');
        else if(a.cash>=25){this.transaction(a,-25,'Packed workplace lunch');a.needs.hunger=clamp(a.needs.hunger+45);}
        a.mealSlot=slot;a.diningUntil=lunchStart+15;
      }
      if(a.mealSlot===slot&&(a.diningUntil||0)>this.state.minutes){a.activity='Eating a packed lunch';return;}
    }
    if(!officeDuty&&this.restaurant.schedule(a,restWindow))return;
    if(a.needs.hunger<35){
      const snack=foodKeys.find(k=>a.inventory[k]>0);if(snack){this.interruptGoal(a);this.eat(a,snack);return;}
      if(this.activeShift(a)&&a.inventory.groceries>0){this.interruptGoal(a);this.eat(a,'groceries');return;}
      if(a.inventory.groceries>0){this.setGoal(a,a.home,this.anchor(a,'stove',a.home),'Cooking a meal');return;}
      const grocer=this.state.npcs.amit;if(grocer?.zone==='grocer'&&this.activeShift(grocer)&&this.state.stock.grocer.groceries>0){this.setGoal(a,'grocer',{x:7,y:12},'Buying groceries');return;}
      const destination=Object.values(this.state.npcs).some(n=>n.workplace==='cafe'&&n.zone==='cafe'&&this.activeShift(n))&&this.state.stock.cafe.thali>0?'cafe':undefined;
      if(destination&&this.restaurant.canAffordMeal(a)){this.setGoal(a,destination,{x:10,y:9},'Buying food and eating');return;}
      a.inventory.groceries=(a.inventory.groceries||0)+1;a.debt=(a.debt||0)+25;this.remember(a,'community','Received a basic shelf-stable meal from the community pantry on credit.');this.setGoal(a,a.home,this.anchor(a,'stove',a.home),'Cooking a meal');return;
    }
    if(a.needs.energy<15||a.activity.toLowerCase().includes('sleep')&&a.needs.energy<85&&!this.activeShift(a,this.state.minutes,40)||restWindow&&!this.activeShift(a,this.state.minutes,40)){this.setGoal(a,a.home,this.anchor(a,'bed',a.home),'Sleeping');return;}
    if(a.needs.hygiene<20){this.setGoal(a,a.home,this.anchor(a,'shower',a.home),'Showering');return;}
    if(this.gangs.think(a))return;
    if((a.inventory.groceries||0)<2&&a.zone==='grocer'&&this.activeShift(this.state.npcs.amit)){this.npcGroceries(a);return;}
    if(this.activeShift(a,this.state.minutes,40)){
      if(this.policePatrols.patrol(a))return;
      if(this.npcHomeWorkDay(a)){
        this.setGoal(a,a.home,this.anchor(a,'desk',a.home),'Coding at home laptop');return;
      }
      const coversDj=a.id==='club_server'&&!Object.values(this.state.npcs).some(n=>n.workplace==='nightclub'&&n.job==='DJ'&&this.activeShift(n)&&!npcNeedsRecovery(n)&&n.needs.health>=30&&alcoholLevel(n)<20);
      if(a.job==='DJ'||coversDj){this.setGoal(a,a.workplace,this.anchor(a,'dj',a.workplace),coversDj?'Covering the nightclub DJ booth':'Mixing music at the nightclub DJ booth');return;}
      const kind=a.job==='Restaurant chef'?'stove':['Software developer','Office manager','Banker','Doctor','Police officer'].includes(a.job)?'desk':a.job==='Nurse'||a.job==='Paramedic'?'medical':['Firefighter','Mechanic','Electrician','Cleaner','Courier'].includes(a.job)?'workbench':'counter';
      const activity=a.job==='Restaurant chef'?'Cooking restaurant meals':a.job==='Restaurant server'?'Serving restaurant meals':a.job==='Software developer'?'Coding at laptop':a.job==='Office manager'?'Reviewing project tasks':a.job==='Barista'?'Preparing coffee orders':a.job.includes('vendor')?'Preparing and serving food':a.job==='Doctor'?'Consulting patients':a.job==='Nurse'?'Checking treatment beds':a.job==='Paramedic'?'Inspecting ambulance equipment':a.job==='Firefighter'?'Checking fire equipment':a.job==='Mechanic'?'Repairing a vehicle':a.job==='Tailor'?'Sewing customer orders':a.job==='Cleaner'?'Cleaning and sorting waste':a.job==='Courier'?'Sorting delivery parcels':a.job==='Electrician'?'Repairing electrical equipment':'Serving customers';
      this.setGoal(a,a.workplace,this.anchor(a,kind,a.workplace),activity);return;
    }
    if(this.nightlife.think(a))return;
    const residentIndex=this.npcIndex(a.id,true),phase=mod(this.state.minutes+residentIndex*23,180);
    if(m>=420&&m<1260&&phase<110){
      const stops=[{x:58+residentIndex%3,y:23.7,activity:'Resting in the Rajwada gardens'},{x:68+residentIndex%3,y:54.4,activity:'Meeting neighbours at the market'},{x:47+residentIndex%3,y:95.4,activity:'Reading the community notice board'}];
      const stop=stops[mod(residentIndex+Math.floor((this.state.minutes+residentIndex*23)/180),stops.length)];this.setGoal(a,'town',stop,stop.activity);return;
    }
    this.setGoal(a,a.home,this.anchor(a,restWindow?'bed':'sofa',a.home),restWindow?'Sleeping':'Relaxing at home');
  }
  private npcMeal(a:Actor){this.restaurant.serve(a);}
  private npcGroceries(a:Actor){
    const stock=this.state.stock.grocer;if(a.zone!=='grocer'||stock.groceries<=0)return;const count=Math.min(1,stock.groceries,Math.floor(a.cash/110));if(count<1){a.inventory.groceries=(a.inventory.groceries||0)+4;a.debt=(a.debt||0)+110;}else{stock.groceries-=count;this.transaction(a,-count*110,'Household grocery shopping');a.inventory.groceries=(a.inventory.groceries||0)+count*4;}a.activity='Bought groceries for home';
  }
  private eat(a:Actor,item?:string):string{
    const key=item||foodKeys.find(k=>a.inventory[k]>0)||(a.inventory.groceries>0?'groceries':'');
    if(!key||!Number.isFinite(a.inventory[key])||a.inventory[key]<1)return 'No food in your inventory. Visit a food shop, or use community aid.';
    if(key!=='groceries'&&!foodKeys.includes(key))return 'That item is not food. Choose a meal from Inventory.';
    const product=SHOP_ITEMS[key],water=product?.water||0;
    a.inventory[key]--;a.needs.hunger=clamp(a.needs.hunger+(key==='groceries'?60:product?.hunger??25));a.needs.water=clamp((a.needs.water??85)+water);a.needs.energy=clamp(a.needs.energy+(key==='coffee'||key==='chai'?10:water&&product?.hunger===0?0:3));a.activity=key==='groceries'?'Eating a home-cooked meal':(water?'Drinking ':'Eating ')+(product?.name||key);return water?'Drink finished. Water restored.':'Meal eaten. Hunger restored.';
  }
  private economy(){
    const day=Math.floor(this.state.minutes/1440);
    for(const a of this.actors()){
      if(this.state.players[a.id]&&!a.online)continue;
      if(this.state.npcs[a.id]&&!a.gangResident&&this.npcOnDuty(a)){
        a.taskProgress=(a.taskProgress||0)+15;if(a.taskProgress>=60){a.inventory.completedOrders=(a.inventory.completedOrders||0)+1;a.taskProgress=0;const stock=this.state.stock[a.workplace];if(stock&&['Barista','Night food vendor','Poha vendor'].includes(a.job)&&stock.ingredients>0){stock.ingredients--;stock[a.job==='Barista'?'coffee':a.job==='Poha vendor'?'poha':'thali']++;}}
      }
      settleRent(this.state,a,this.employmentHooks());
      if(a.debtDay!==day){a.debtDay=day;if((a.debt||0)>0)a.debt=Math.round(a.debt!*1.012);}

      if(this.state.npcs[a.id])for(const other of Object.values(this.state.npcs)){if(other.id<=a.id||other.zone!==a.zone||distance(a,other)>4)continue;const r=this.relation(a,other.id),s=this.relation(other,a.id);r.trust=clamp(r.trust+.3);s.trust=clamp(s.trust+.3);a.needs.social=clamp(a.needs.social+2);other.needs.social=clamp(other.needs.social+2);if(['married','dating','family','siblings'].includes(r.status)){r.affection=clamp(r.affection+.15);s.affection=clamp(s.affection+.15);}}
    }
    if(this.state.lastEventDay<day){
      this.state.lastEventDay=day;for(const [id,stock]of Object.entries(this.state.stock)){for(const key of Object.keys(stock)){if(key==='cash')stock[key]=Math.min(stock[key]+(id==='bank'?1000:80),id==='bank'?5000:800);else stock[key]=Math.min(stock[key]+(key==='pistol'?1:20),key==='pistol'?4:id==='cafe'&&key==='water'?Math.max(120,Object.keys(this.state.npcs).length*6):120);}}
      this.news('Morning supply deliveries arrive','Food, medicine and shop supplies have been replenished through the town delivery network.');
      const courier=this.state.npcs.deepak;if(courier&&courier.needs.health>20)this.setGoal(courier,'grocer',{x:16,y:11},'Delivering fresh shop supplies');
      if(this.state.eventsEnabled&&day%3===0)this.proposeEvent({kind:day%2?'fire':'injury',buildingId:day%2?'utility':'garage',targetId:'rohan'});
    }
    vehicleEconomyTick(this.state);
    this.state.messages=this.state.messages.slice(-600);
  }
  private appointments(){
    for(const m of this.state.appointments){
      if(!['scheduled','arrived'].includes(m.status))continue;const npc=this.state.npcs[m.npcId],player=this.state.players[m.playerId];
      if(player&&!player.online&&this.state.minutes>=m.at-60){m.status='cancelled';m.reason='Player unavailable; please reschedule.';this.state.messages.push({id:uid('msg'),from:m.npcId,to:player.id,text:'You seem unavailable. Let’s reschedule our meeting.',at:this.state.minutes,channel:'phone'});continue;}
      if(!npc||!player||npc.hospitalUntil||npc.jailUntil){m.status='cancelled';m.reason='A genuine emergency prevented attendance.';if(player)this.say(player.id,'Your meeting was cancelled due to an emergency.');continue;}
      if(npc.zone===m.buildingId&&this.state.minutes>=m.at-10){if(m.status!=='arrived'){m.status='arrived';this.say(player.id,`${npc.name} has arrived at ${building(m.buildingId)?.name}.`);}if(player.zone===m.buildingId&&distance(player,npc)<5&&this.state.minutes>=m.at){m.status='completed';const r=this.relation(npc,player.id);r.trust=clamp(r.trust+5);r.affection=clamp(r.affection+5);this.remember(npc,player.id,`We met at ${building(m.buildingId)?.name} as promised.`);npc.needs.social=clamp(npc.needs.social+25);player.needs.social=clamp(player.needs.social+25);this.say(player.id,'Meeting kept! Talk, order food or spend time together.');}}
      if(this.state.minutes>m.at+90){m.status='cancelled';m.reason='Meeting window expired.';this.relation(npc,player.id).trust=clamp(this.relation(npc,player.id).trust-5);this.remember(npc,player.id,'They missed our arranged meeting.');this.say(player.id,`${npc.name} left after waiting for your meeting.`);}
    }
  }
  private schedule(p:Actor,npc:Actor,bid:string,at:number):string{
    const b=building(bid);if(!b)return 'Choose a real meeting place from the map.';
    if(!p.contacts.includes(npc.id)&&(p.zone!==npc.zone||distance(p,npc)>5))return 'Meet them in person or exchange phone numbers before arranging a meeting.';
    if(!Number.isFinite(at)||at<this.state.minutes+10||at>this.state.minutes+7*1440)return 'Choose a time at least 10 game minutes ahead, within the coming week.';
    if(npc.hospitalUntil||npc.jailUntil)return `${npc.name} cannot meet while receiving treatment or in custody.`;
    if(this.relation(npc,p.id).trust<25)return `${npc.name} does not trust you enough to agree to a meeting.`;
    if(this.activeShift(npc,at))return `${npc.name} is working then. Choose a time outside their shift.`;
    if(this.state.appointments.some(m=>m.npcId===npc.id&&['scheduled','arrived'].includes(m.status)&&Math.abs(m.at-at)<120))return `${npc.name} already has a commitment around that time.`;
    const leavingWork=this.activeShift(npc,at-1),origin=leavingWork?building(npc.workplace)?.door:npc.zone==='town'?npc:building(npc.zone)?.door;
    const travel=leavingWork&&npc.workplace===bid?0:distance(origin||b.door,b.door)/2.65+8;
    if(at-this.state.minutes<travel)return `${npc.name} needs more travel time. Choose a later meeting.`;
    if(travel>0&&this.activeShift(npc,at-travel))return `${npc.name} cannot leave work early enough to reach that meeting. Choose a later time.`;
    this.state.appointments.push({id:uid('meet'),npcId:npc.id,playerId:p.id,buildingId:bid,at,status:'scheduled'});this.remember(npc,p.id,`Agreed to meet at ${b.name}, game minute ${Math.round(at)}.`);return `Yes, let's meet at ${b.name} at ${String(Math.floor(mod(at,1440)/60)).padStart(2,'0')}:${String(Math.floor(mod(at,60))).padStart(2,'0')}. I've saved it.`;
  }
  command(playerId:string,c:Command):string|undefined{
    const p=this.state.players[playerId] as RichActor;if(!p||!p.online)return 'Join the town first.';
    const str=(key:string)=>typeof c[key]==='string'?String(c[key]).slice(0,500):'';
    const num=(key:string,fallback=0)=>typeof c[key]==='number'&&Number.isFinite(c[key])?Number(c[key]):fallback;
    const npcId=str('npcId')||str('targetId'),target=this.actor(npcId);
    if((p.intoxication?.blackoutUntil||0)>this.state.minutes&&!['time','playerMessage','contact'].includes(c.type))return 'You are recovering from an alcohol blackout. Medical help is on its way.';
    if(c.type==='move'){if(p.ridingVehicleId)return 'You are a passenger. Request a safe stop in Travel.';this.inputs.set(p.id,{dx:clamp(num('dx'),-1,1),dy:clamp(num('dy'),-1,1),ttl:.3,run:c.run===true});if(num('dx')||num('dy')){this.underworld.cancelAttempt(p.id);this.restaurant.leaveTable(p);this.goals.delete(p.id);if(p.activity.startsWith('emote:')){delete p.emoteUntil;p.activity='Standing';}if(p.activity==='Sleeping')p.activity='Awake';}return;}
    if(c.type==='time'){
      if(this.state.hostId!==p.id)return 'Only the host can change the shared clock.';const speed=num('speed',1);if(![0,.1,.2,.25,.5,1,2,5,10,20].includes(speed))return 'Unsupported clock speed.';this.state.speed=speed;this.broadcast(speed===0?'Host paused the shared world. Conversations are still available.':`Shared clock set to ×${speed}.`);return;
    }
    if(c.type==='conversation'){if(c.active===false){this.endConversationPanel(p.id);return;}return this.openConversationPanel(p.id,npcId);}
    if(!this.state.speed&&!['contact','relationship','appointment','playerMessage','acceptAffection','workEmailReply'].includes(c.type))return 'The shared town is paused. Ask the host to resume.';
    if((p.jailUntil>this.state.minutes||p.hospitalUntil>this.state.minutes||p.needs.health<6)&&!['contact','relationship','appointment','playerMessage','aid','workEmailReply','payBill'].includes(c.type))return p.jailUntil?'You are serving your sentence at the police station.': 'You are receiving emergency medical care.';
    const gangCleanup=c.type==='gangLeave'||c.type==='gangJob'&&c.action==='cancel';
    if(p.ridingVehicleId&&!gangCleanup&&!['taxiStop','taxiCancel','contact','playerMessage','workEmailReply','payBill'].includes(c.type))return 'You are a passenger. Request a safe stop in Travel.';
    const taxiResult=this.taxis.command(p,c);if(taxiResult!==undefined)return taxiResult;
    const nightlifeResult=this.nightlife.command(p,c);if(nightlifeResult!==undefined)return nightlifeResult;
    const underworldResult=this.underworld.command(p,c);if(underworldResult!==undefined)return underworldResult;
    const gangResult=this.gangs.command(p,c);if(gangResult!==undefined)return gangResult;
    switch(c.type){
      case 'foodOrder':return this.restaurant.order(p,c.items === undefined ? str('item') : c.items as any,num('quantity',1));
      case 'restaurantSeat':{this.inputs.delete(p.id);return this.restaurant.seatPlayer(p,str('seatId')||undefined);}
      case 'restaurantOrder':return this.restaurant.orderAtTable(p,c.items === undefined ? str('item') : c.items);
      case 'restaurantLeave':return this.restaurant.leaveTable(p);
      case 'restaurantEat':return this.restaurant.eatAtTable(p);
      case 'clothingBuy':return buyClothing(this.state,p,str('outfitId'),this.employmentHooks());
      case 'clothingWear':return wearClothing(p,str('outfitId'),this.state.minutes);
      case 'appearance':{
        if(typeof c.color!=='number'||!Number.isInteger(c.color)||c.color<0||c.color>0xffffff)return 'Choose a valid outfit colour.';
        const owned=ownedOutfits(p).find(outfit=>!outfit.role&&outfit.color===c.color);
        if(owned)return wearClothing(p,owned.id,this.state.minutes);
        if(c.color===(p.baseOutfitColor??p.color))return wearClothing(p,'',this.state.minutes);
        return 'Buy an outfit at Rang Tailors before wearing its colour.';
      }
      case 'emote':{
        const emote=str('emote');if(!['wave','dance','cheer','sit'].includes(emote))return 'Choose a listed emote.';
        if(p.vehicle||p.taskUntil)return 'Finish your task or leave the vehicle first.';
        this.inputs.delete(p.id);this.goals.delete(p.id);p.activity=`emote:${emote}`;p.emoteUntil=this.state.minutes+12;return;
      }
      case 'enter':{
        if(String(c.buildingId).startsWith('gang_'))return 'Use your discovered gang hatch to enter the underground base.';
        const b=building(str('buildingId'));if(!b)return 'Unknown building.';if(p.zone!=='town')return 'Exit your current building first.';if(distance(p,b.door)>3.5)return 'Walk to the building entrance first.';if(p.vehicle)return 'Park and leave your vehicle first.';const locked=this.underworld.entryDenied(p,b.id);if(locked)return locked;this.underworld.cancelAttempt(p.id);delete p.underworldAccess;p.zone=b.id;Object.assign(p,b.interior.spawn);p.activity='Visiting '+b.name;return `Entered ${b.name}.`;
      }
      case 'exit':{
        if(p.zone.startsWith('gang_'))return this.gangs.command(p,{type:'gangGate',action:'leave'});
        if(p.zone==='tailor'&&p.underworldAccess)return this.underworld.command(p,{type:'underworldGate',action:'leave'});
        const b=building(p.zone);if(!b)return; if(distance(p,b.interior.spawn)>4)return 'Walk to the south exit first.';delete p.underworldAccess;p.zone='town';Object.assign(p,b.door);p.activity='Walking';this.goals.delete(p.id);return `Outside ${b.name}.`;
      }
      case 'interact':{
        const prop=this.props(p.zone).find(v=>v.id===str('propId'));if(!prop)return 'Select a nearby prop.';if(propDistance(p,prop)>2.5)return 'Move closer to the prop.';
        if(prop.kind==='loot')return this.underworld.command(p,{type:'searchLoot',propId:prop.id});
        if(prop.kind==='gangStairs')return this.gangs.command(p,{type:'gangGate',action:'leave'});
        if(p.zone.startsWith('gang_')&&prop.id.endsWith(':lab'))return this.gangs.command(p,{type:'gangJob',action:'accept',kind:'lab'});
        if(p.zone.startsWith('gang_')&&prop.id.endsWith(':stash'))return 'Open Underworld for your gang’s jobs and supplies.';
        if(prop.kind==='secretGate')return this.underworld.command(p,{type:'underworldGate',action:'leave'});
        if(prop.kind==='fence')return 'Open the skull Underworld app here to sell your carried loot.';
        if(prop.kind==='door')return prop.id.endsWith(':exit')?this.command(p.id,{type:'exit'}):'Walk through the open doorway.';
        if(p.zone==='cafe'&&prop.kind==='chair'){this.inputs.delete(p.id);return this.restaurant.seatPlayer(p,prop.id);}
        if(prop.kind==='atm')return 'Street ATM: use Banking to deposit or withdraw cash.';
        if(prop.kind==='bed'){
          if(!canUseBed(p,prop))return 'This bed is reserved for another resident. Choose your own bed.';
          if(this.actors().some(a=>a.id!==p.id&&a.zone===p.zone&&a.activity==='Sleeping'&&assignedBed(a,this.props(p.zone),this.actors())?.id===prop.id))return 'Someone is already sleeping in that bed.';
          const reserved=this.actors().find(a=>a.id!==p.id&&a.sleepBedId===prop.id);
          if(reserved)return `That bed is assigned to ${reserved.name}. Choose another household bed.`;
          p.sleepBedId=prop.id;this.inputs.delete(p.id);this.setGoal(p,p.zone,bedFoot(prop),'Sleeping');return 'Getting into bed. Move when you want to wake up.';
        }
        if(prop.kind==='shower'||prop.kind==='sink'){p.needs.hygiene=clamp(p.needs.hygiene+(prop.kind==='shower'?65:15));p.activity='Showering';return 'Feeling clean again.';}
        if(prop.kind==='toilet'){p.needs.hygiene=clamp(p.needs.hygiene+10);p.activity='Using the bathroom';return 'Bathroom break complete.';}
        if(isWorkstation(p,prop))return this.startWork(p,prop);
        if(prop.kind==='stove'||prop.kind==='fridge')return this.eat(p,p.inventory.groceries?'groceries':undefined);
        if(prop.kind==='sofa'){p.needs.energy=clamp(p.needs.energy+8);p.needs.social=clamp(p.needs.social+5);p.activity='Relaxing on the sofa';return 'Taking a short break.';}
        if(prop.kind==='medical'||p.zone==='hospital'&&prop.kind==='counter')return this.treatment(p);
        if(['counter','shelf'].includes(prop.kind))return p.zone==='bank'?'Use Banking to deposit or withdraw cash.':'Open Shops in your phone to buy from this counter. Staff, opening hours and stock apply.';
        return `${prop.name}.${prop.kind==='desk'?(p.role?' Your job tasks are available at your assigned workstation in WorkPlace.':' Apply for a job through WorkPlace.'):''}`;
      }
      case 'eat':{
        const item=str('item')||undefined;
        const served=this.state.dineInOrders?.find(order=>order.customerId===p.id&&order.status==='served'&&(!item||dineInOrderLines(order).some(line=>line.item===item&&line.quantity>(order.eatenItems?.find(eaten=>eaten.item===item)?.quantity||0))));
        return served?this.restaurant.eatAtTable(p,item):this.eat(p,item);
      }
      case 'useItem':{
        if(str('item')!=='medicine')return 'Choose food, medicine or pet food from Inventory (I).';
        if(!Number.isFinite(p.inventory.medicine)||p.inventory.medicine<1)return 'No medicine in your inventory. Buy some at Sehat Pharmacy.';
        if(p.needs.health>=100)return 'Your health is already full. Keep the medicine for later.';
        p.inventory.medicine--;p.needs.health=clamp(p.needs.health+25);p.activity='Using medicine';return 'Used one medicine. Health restored by up to 25.';
      }
      case 'buy':return this.buy(p,str('item'),num('quantity',1));
      case 'job':{
        if(p.gangCareer)return 'Leave your gang career in Underworld before applying for legal work.';
        const role=str('role') as Role,job=CAREERS[role];if(!job)return 'Choose a listed WorkPlace career.';
        if(p.wanted)return 'Resolve your wanted status before applying for a job.';if(p.needs.health<30)return 'Recover your health before starting a job.';
        if(p.role===role)return 'You already have this job. Your current task and progress are saved.';
        delete p.delivery;delete p.deliveryTrip;delete p.deliveryVehicleId;delete p.taskUntil;delete p.workStarted;delete p.taskZone;delete p.taskStationId;delete p.taskTargetId;
        if(!p.employment&&p.previousEmployment){p.employment=p.previousEmployment;p.employment.lastReviewDay=p.employment.day;delete p.previousEmployment;}
        p.role=role;p.job=job.name;p.workplace=job.buildingId;p.shift=[...job.shift];p.workdays=job.workdays;p.salary=job.salary;p.taskProgress=0;delete p.taskUntil;hireEmployment(this.state,p,this.employmentHooks());ensureCompanyVehicle(this.state,p);onboardWorkplaceMessages(this.state,p);
        return `Hired as ${job.name}. ${job.task}. Your shift is ${Math.floor(p.shift![0]/60)}:00–${Math.floor(p.shift![1]/60)}:00 for ₹${p.salary}/day. Read your manager’s email in WorkPlace.`;
      }
      case 'workEmailReply':return replyWorkEmail(this.state,p,str('emailId'),typeof c.text==='string'?c.text:'');
      case 'work':return this.startWork(p);
      case 'bank':{
        if(!this.bankNearby(p))return 'Visit Nagar Bank or its street ATM.';
        const requested=num('amount');if(!Number.isSafeInteger(requested)||requested<1)return 'Enter a whole amount greater than zero.';const amount=Math.min(requested,100000);if(str('action')==='deposit'){if(p.cash<amount)return 'Not enough cash.';this.transaction(p,-amount,'Bank deposit');p.bank+=amount;return `Deposited ₹${amount}.`;}
        if(str('action')==='withdraw'){if(p.bank<amount)return 'Not enough money in your bank account.';p.bank-=amount;this.transaction(p,amount,'ATM withdrawal');return `Withdrew ₹${amount}.`;}return 'Choose deposit or withdraw.';
      }
      case 'payDebt':return payExistingDebt(p,num('amount',p.debt||0),this.state.minutes,(actor,amount,reason)=>this.transaction(actor,amount,reason));
      case 'payBill':return payPlayerBill(this.state,p,str('billId'),str('source') as BillPaymentSource,(actor,amount,reason)=>this.transaction(actor,amount,reason));
      case 'aid':{
        if(p.cash+p.bank>300&&p.needs.health>30)return 'Community aid prioritises residents with low funds or medical emergencies.';
        if(p.zone!=='playerhome'&&p.zone!=='hospital')return 'Visit Aangan shelter or the hospital for community assistance.';
        p.needs.hunger=Math.max(60,p.needs.hunger);p.needs.water=Math.max(60,p.needs.water);p.needs.health=Math.max(35,p.needs.health);p.inventory.groceries=Math.max(1,p.inventory.groceries||0);return 'Community support provided a basic meal, drinking water and essential care. Emergency jobs remain available.';
      }
      case 'contact':{
        if(!target||target.id===p.id)return 'Choose a resident.';if(target.zone!==p.zone||distance(p,target)>4)return 'Meet them in person to exchange numbers.';
        if(p.contacts.includes(target.id))return `You already have ${target.name} in Contacts.`;
        if(this.state.npcs[target.id]){const readiness=contactReadiness(this.relation(target,p.id));if(!readiness.ready)return `${target.name}: ${readiness.reason}`;}
        if(!p.contacts.includes(target.id))p.contacts.push(target.id);if(!target.contacts.includes(p.id))target.contacts.push(p.id);this.remember(target,p.id,'We exchanged phone numbers.');return `${target.name} added to Contacts. You can now message them.`;
      }
      case 'relationship':return target?this.social(p,target,str('action')):'Choose a nearby person.';
      case 'appointment':return target&&this.state.npcs[target.id]?this.schedule(p,target,str('buildingId'),num('at')):'Choose an NPC contact.';
      case 'playerMessage':{
        const to=this.state.players[str('targetId')],text=str('text').trim();if(!to||!text)return 'Choose a player and enter a message.';if(!p.contacts.includes(to.id))return 'Exchange contact numbers first.';
        this.state.messages.push({id:uid('msg'),from:p.id,to:to.id,text:text.slice(0,1000),at:this.state.minutes,channel:'phone'});this.say(to.id,`${p.name}: ${text}`);return 'Message delivered.';
      }
      case 'acceptAffection':{
        const r=this.pendingAffection.get(str('requestId'));if(!r||r.to!==p.id)return 'That invitation has expired.';this.pendingAffection.delete(str('requestId'));if(c.accept===false)return 'Invitation declined.';const other=this.actor(r.from);return other?this.performAffection(other,p,r.action):'Resident unavailable.';
      }
      case 'vehiclePurchase':return purchaseVehicle(this.state,p,str('modelId'));
      case 'businessPurchase':return purchaseRestaurant(this.state,p);
      case 'vehicle':return this.vehicle(p,str('vehicleId'));
      case 'crime':return this.crime(p,str('kind'),str('targetId'));
      case 'surrender':{if(!p.wanted)return 'You are not wanted.';if(p.zone!=='police')return 'Visit the police station to surrender.';this.arrest(p);return 'You surrendered and your case has been processed.';}
      case 'furniture':return this.furniture(p,c);
      case 'pet':{
        const pet=this.state.animals.find(v=>v.id===str('animalId'));if(!pet)return 'Choose a pet.';if(p.zone!==pet.zone||distance(p,pet)>3)return 'Move closer to the animal.';
        if(pet.owner&&pet.owner!==p.id)return `${pet.name} already has a home.`;if(!pet.owner){pet.owner=p.id;pet.home={...building(p.home)!.door};pet.activity='Following '+p.name;return `${pet.name} is now your companion. Keep pet food in your inventory.`;}
        if(p.inventory.petfood>0){p.inventory.petfood--;pet.hunger=100;p.needs.social=clamp(p.needs.social+15);pet.activity='Eating';return `${pet.name} enjoyed the food.`;}pet.activity='Playing';p.needs.social=clamp(p.needs.social+6);return `You spend some time with ${pet.name}. Buy pet food at Gupta Kirana.`;
      }
      case 'gang':{
        return c.action==='leave'?this.gangs.command(p,{type:'gangLeave'}):'Meet a recruiter through Underworld, finish an introduction, and explicitly accept the gang career. Legacy robbery contracts are closed.';
      }
      case 'property':{
        const bid=str('buildingId'),b=building(bid);if(!b||!['home','playerhome'].includes(b.kind))return 'Choose a residential home.';if(bid!=='playerhome'&&this.actors().some(a=>a.home===bid&&a.id!==p.id))return 'That home is occupied. Tulsi Courtyard Home is listed for sale.';if(p.cash+p.bank<25000)return 'A furnished home costs ₹25,000. Save through work or use your bank balance.';const bank=Math.min(p.bank,25000);p.bank-=bank;this.transaction(p,-(25000-bank),'Home purchase: '+b.name);p.home=bid;endRental(this.state,p);return `You now own ${bid==='playerhome'?'your Aangan apartment':b.name}.`;
      }
      default:return 'Unknown action.';
    }
  }
  private buy(p:Actor,item:string,quantity:number){
    const product=SHOP_ITEMS[item as keyof typeof SHOP_ITEMS];if(!product)return 'That item is not sold here.';quantity=Math.floor(clamp(quantity,1,20));
    const places=SHOP_LOCATIONS;
    if(!places[item]?.includes(p.zone))return `Buy ${product.name} at ${places[item]?.map(id=>building(id)?.name).join(' or ')}.`;
    const counter=this.props(p.zone).find(v=>v.kind==='counter');if(counter&&distance(p,standAt(p.zone,{x:counter.x+2,y:counter.y+1},this.props(p.zone)))>8)return 'Walk closer to the service counter.';
    const staff=Object.values(this.state.npcs).find(n=>n.zone===p.zone&&n.workplace===p.zone&&this.activeShift(n));
    const playerStaff=Object.values(this.state.players).find(n=>n.online&&n.workplace===p.zone&&n.zone===p.zone&&this.activeShift(n));
    if(!staff&&!playerStaff&&p.zone!=='hospital')return 'The shop is currently closed or staff are still arriving. Check their working hours.';
    const stock=this.state.stock[p.zone];if(!stock||stock[item]<quantity)return 'Not enough stock. Fresh deliveries arrive each morning.';
    const price=product.price*quantity;if(p.cash<price)return 'Not enough cash. Withdraw money at the bank or complete a work task.';
    stock[item]-=quantity;this.transaction(p,-price,`Purchased ${quantity} ${product.name}`);p.inventory[item]=(p.inventory[item]||0)+quantity*(item==='groceries'?4:1);
    if(staff){this.transaction(staff,price*.1,'Customer sale');staff.activity='Serving '+p.name;this.remember(staff,p.id,`Served them ${product.name}.`);}
    return `Bought ${quantity} ${product.name} for ₹${price}. ${product.hunger?'Use Eat to enjoy it.':''}`;
  }
  private startWork(p:RichActor,selectedStation?:Prop){
    const status=workplaceStatus(p,this.state);if(!status.ready)return status.reason;
    const job=CAREERS[p.role!],day=Math.floor(this.state.minutes/1440);
    if(p.role==='coder'&&p.zone===p.home&&beginRemoteWorkDay(p,this.state.minutes))remoteWorkEmail(this.state,p,'approved');
    if(p.workDay!==day){p.workDay=day;p.workCount=0;}
    if(status.action==='collect'){
      const error=beginDeliveryTrip(this.state,p);if(error)return error;
      p.delivery=['grocer','cafe','pharmacy'][(day+(p.workCount||0))%3];
      return `Parcel collected. Deliver it inside ${building(p.delivery)?.name}, then hand it over at the counter.`;
    }
    const station=selectedStation&&isWorkstation(p,selectedStation)?selectedStation:status.station;
    p.taskZone=p.zone;p.taskStationId=status.action==='field'?undefined:station?.id;p.taskTargetId=status.targetId;
    p.taskUntil=this.state.minutes+12;p.workStarted=this.state.minutes;p.taskProgress=0;
    p.activity=p.role==='coder'&&p.zone===p.home?'Coding at home laptop':status.action==='handoff'?'Handing over a delivery parcel':job.task;
    return `Task started: ${status.action==='handoff'?'Hand over the delivery parcel':job.task}. Stay beside your workstation or field target until the task is complete.`;
  }
  private finishWork(p:RichActor){
    const targetId=p.taskTargetId;
    const homeTask=p.role==='coder'&&p.taskZone===p.home;
    delete p.taskUntil;delete p.workStarted;delete p.taskZone;delete p.taskStationId;delete p.taskTargetId;p.taskProgress=0;
    if(!p.role)return;const job=CAREERS[p.role];
    if(homeTask&&(!isRemoteWorkDay(p,this.state.minutes)||!onShift(p,this.state.minutes)||p.workDay!==Math.floor(this.state.minutes/1440))){employmentTaskFailed(this.state,p);p.activity='Work task cancelled';this.say(p.id,'Home task cancelled: work from your approved home laptop during your scheduled shift.');return;}
    if(p.zone!==job.buildingId&&!(homeTask&&p.zone===p.home)&&!['courier','police','paramedic','firefighter'].includes(p.role)){employmentTaskFailed(this.state,p);this.say(p.id,'Task cancelled because you left the workplace.');return;}
    if(p.role==='courier'){
      const vehicleProblem=deliveryVehicleProblem(this.state,p);if(vehicleProblem){employmentTaskFailed(this.state,p);this.say(p.id,'Task cancelled: '+vehicleProblem);return;}
      if(!p.delivery||p.zone!==p.delivery){employmentTaskFailed(this.state,p);this.say(p.id,'Task cancelled: bring your parcel to its destination counter.');return;}
      const stock=this.state.stock[p.delivery]||={};stock.ingredients=(stock.ingredients||0)+15;stock.groceries=(stock.groceries||0)+5;
      delete p.delivery;delete p.deliveryTrip;delete p.deliveryVehicleId;
    }
    if(p.role==='paramedic'&&targetId){const victim=this.actor(targetId);if(victim&&victim.needs.health<35){victim.needs.health=clamp(victim.needs.health+25);this.injure(victim,0,'assisted medical call');}}
    if(p.role==='firefighter'&&targetId){const fire=this.state.incidents.find(i=>i.id===targetId);if(fire&&fire.status!=='extinguished')fire.progress+=20;}
    p.workCount=(p.workCount||0)+1;const contracted=p.salary??employmentDailyPay(p.role),wage=Math.floor(p.workCount*contracted/6)-Math.floor((p.workCount-1)*contracted/6);this.transaction(p,wage,'Completed '+job.name+' task');const uniformBonus=employmentTaskCompleted(this.state,p,this.employmentHooks());p.needs.energy=clamp(p.needs.energy-5);p.needs.hunger=clamp(p.needs.hunger-3);p.inventory.completedOrders=(p.inventory.completedOrders||0)+1;p.activity='Task completed';
    if(p.role==='barista'){this.state.stock.cafe.ingredients=Math.max(0,this.state.stock.cafe.ingredients-1);this.state.stock.cafe.coffee++;}
    if(p.role==='mechanic'){for(const v of this.state.vehicles)if(distance(v,building('garage')!.door)<8){v.health=clamp(v.health+20);v.fuel=clamp(v.fuel+15);}}
    if(homeTask&&verifyRemoteWorkDay(p,this.state.minutes))remoteWorkEmail(this.state,p,'verified');
    this.say(p.id,`Task complete. Earned ₹${wage}${uniformBonus?` + ₹${uniformBonus} uniform bonus`:''}. (${p.workCount}/6 tasks today)`);
  }
  private social(p:Actor,target:Actor,action:string):string{
    const r=this.relation(target,p.id),own=this.relation(p,target.id);
    if(target.zone!==p.zone||distance(p,target)>4)return 'Meet in person for this interaction. Use phone chat for remote conversation.';
    if(target.jailUntil||target.hospitalUntil||target.needs.health<15)return `${target.name} is not available right now.`;
    if(['talk','greet'].includes(action)){if(!this.conversationProgress(p,target,'A friendly greeting',3))return 'Give the conversation a little time to develop. Talk about something new to get to know each other.';p.needs.social=clamp(p.needs.social+8);target.needs.social=clamp(target.needs.social+8);this.remember(target,p.id,'We stopped and had a friendly conversation.');return `You and ${target.name} share a friendly greeting.`;}
    if(p.gender===target.gender)return 'This person prefers an opposite-sex romantic partner. You can still build a friendship.';
    if(target.marriedTo&&target.marriedTo!==p.id)return `${target.name} is committed to their partner.`;
    if(this.state.players[target.id]){
      const previous=[...this.pendingAffection.entries()].find(([,v])=>v.from===target.id&&v.to===p.id&&v.action===action&&v.until>=this.state.minutes);
      if(previous){this.pendingAffection.delete(previous[0]);return this.performAffection(p,target,action);}
      const id=uid('consent');this.pendingAffection.set(id,{from:p.id,to:target.id,action,until:this.state.minutes+120});r.status=`invited:${action}`;this.say(target.id,`${p.name} invited you to ${action}. Choose the same action with them to accept, or ignore to decline.`);return `Invitation sent. ${target.name} must also choose ${action} to accept.`;
    }
    if(action==='flirt'){if(r.trust<35)return `${target.name} wants to know you better first.`;r.affection=clamp(r.affection+5);r.attraction=clamp(r.attraction+6);r.trust=clamp(r.trust+1);this.remember(target,p.id,'They flirted with me respectfully.');return `${target.name} smiles and flirts back. Keep building trust.`;}
    if(action==='breakup'){r.status=own.status='ex-partner';r.affection=clamp(r.affection-35);if(target.marriedTo===p.id)delete target.marriedTo;if(p.marriedTo===target.id)delete p.marriedTo;this.remember(target,p.id,'We ended our relationship.');return 'The relationship has ended.';}
    const thresholds:Record<string,[number,number]>={date:[50,25],kiss:[60,40],makeout:[75,60],marry:[90,85],cohabit:[80,65]};const need=thresholds[action];
    if(!need)return 'Choose a relationship action.';if(r.trust<need[0]||r.affection<need[1])return `${target.name} is not comfortable with ${action} yet. Build trust and affection first.`;
    return this.performAffection(p,target,action);
  }
  private performAffection(a:Actor,b:Actor,action:string){
    if(a.zone!==b.zone||distance(a,b)>4||a.gender===b.gender)return 'Both partners must be present and compatible.';
    let moving:Actor|undefined,home:string|undefined;
    if(action==='cohabit'||action==='marry'){
      moving=this.state.npcs[b.id]?b:this.state.npcs[a.id]?a:b;home=moving===b?a.home:b.home;
      if(moving.home!==home){
        const prospective=[...this.actors().filter(member=>member.id!==moving!.id),{...moving,home,sleepBedId:undefined}];
        if(prospective.filter(member=>member.home===home).some(member=>!assignedBed(member,this.props(home!),prospective)))return `Add another unreserved bed at ${building(home)?.name||home} before moving in. Each household member needs an eligible bed.`;
      }
    }
    const r=this.relation(a,b.id),s=this.relation(b,a.id);r.affection=clamp(r.affection+8);s.affection=clamp(s.affection+8);r.trust=clamp(r.trust+3);s.trust=clamp(s.trust+3);a.needs.social=clamp(a.needs.social+20);b.needs.social=clamp(b.needs.social+20);
    if(action==='date')r.status=s.status='dating';
    if(action==='marry'){a.marriedTo=b.id;b.marriedTo=a.id;r.status=s.status='married';}
    if(moving&&home&&moving.home!==home){moving.home=home;delete moving.sleepBedId;this.goals.delete(moving.id);delete moving.target;delete moving.targetZone;}
    a.activity=b.activity=action==='kiss'?'Sharing a kiss':action==='makeout'?'Sharing a close embrace':action==='date'?'Spending time together':action==='marry'?'Celebrating their wedding':'Making a home together';
    this.remember(b,a.id,`We chose to ${action} together.`);this.remember(a,b.id,`We chose to ${action} together.`);return `${a.name} and ${b.name}: ${a.activity}.`;
  }
  private treatment(p:Actor){
    if(p.zone!=='hospital')return 'Visit the hospital reception.';if(p.needs.health>=95)return 'You are healthy. No treatment is needed.';
    const fee=250;if(p.cash>=fee)this.transaction(p,-fee,'Hospital treatment');else p.debt=(p.debt||0)+fee;p.hospitalUntil=this.state.minutes+90;p.activity='Hospital recovery';Object.assign(p,standAt('hospital',{x:9,y:8},this.props('hospital')));return 'Treatment started. Hospital fee ₹250; unpaid care is added to debt.';
  }
  private vehicle(p:Actor,id:string){
    if(p.zone!=='town')return 'Vehicles can be used outdoors.';
    if(p.vehicle){const v=this.state.vehicles.find(v=>v.id===p.vehicle);if(v){delete v.driver;delete v.parkingTarget;}delete p.vehicle;let exit=standAt('town',{x:p.x+1.8,y:p.y});p.x=exit.x;p.y=exit.y;p.activity='Parked vehicle';return 'Vehicle parked.';}
    const v=this.state.vehicles.find(v=>v.id===id)||this.state.vehicles.filter(v=>!v.driver).sort((a,b)=>distance(a,p)-distance(b,p))[0];if(!v||distance(v,p)>3)return 'Move next to an unoccupied vehicle.';if(v.driver)return 'That vehicle is occupied.';
    if(v.companyId&&assignedCompanyVehicle(this.state,p)?.id!==v.id)return 'This workplace vehicle is assigned to another employee.';
    if(p.delivery&&v.id!==p.deliveryVehicleId)return 'Delivery jobs strictly require your assigned workplace vehicle.';
    if(['ambulance','fireengine','police'].includes(v.kind)&&!['police','paramedic','firefighter'].includes(p.role||''))return 'Emergency vehicles require the relevant service job.';
    delete v.parking;delete v.parkingTarget;v.driver=p.id;p.vehicle=v.id;p.x=v.x;p.y=v.y;p.activity='Driving '+v.name;return `Driving ${v.name}. Use movement controls; interact again to park.`;
  }
  private visible(observer:Actor,target:Actor){
    if(observer.zone!==target.zone||observer.needs.health<15||observer.hospitalUntil||observer.jailUntil)return false;
    const m=mod(this.state.minutes,1440),night=m<360||m>=1140,radius=observer.zone!=='town'?9:night?5:13;
    if(distance(observer,target)>radius)return false;
    if(distance(observer,target)>3){const f:Record<string,Point>={up:{x:0,y:-1},down:{x:0,y:1},left:{x:-1,y:0},right:{x:1,y:0}};const d=f[observer.facing]||f.down;if((target.x-observer.x)*d.x+(target.y-observer.y)*d.y<0)return false;}
    return lineOfSight(observer.zone,observer,target,this.props(observer.zone));
  }
  private canRespondToBurglary(observer:Actor){
    return observer.job==='Police officer'&&observer.zone==='town'&&observer.needs.health>30&&!observer.hospitalUntil&&!observer.jailUntil&&!npcNeedsRecovery(observer);
  }
  private recordCrime(p:Actor,kind:string,targetId?:string){
    // The police and civilian witness pool is the saved resident roster only;
    // connected players and temporary visitors cannot create a police report.
    const witnesses=Object.values(this.state.npcs).filter(n=>n.id!==p.id&&this.visible(n,p));
    const police=witnesses.filter(n=>n.job==='Police officer');const identified=police.length>0,localBurglary=kind.startsWith('burglary');
    for(const n of witnesses){this.remember(n,p.id,`I personally saw them commit ${kind}.`);this.relation(n,p.id).trust=clamp(this.relation(n,p.id).trust-25);}
    if(identified){p.wanted=clamp(p.wanted+(kind.includes('assault')||kind.includes('gun')?2:1),1,5);this.news(`${p.name} wanted after ${kind}`,`Police personally witnessed ${p.name} near ${p.zone==='town'?'the street':building(p.zone)?.name}. Patrols are pursuing the suspect.`,p.id);}
    else if(!localBurglary&&(witnesses.length||['atm robbery','arson'].includes(kind))){this.news('Police investigate a local incident',`${kind} was reported near ${p.zone==='town'?'a town street':building(p.zone)?.name}. The suspect has not been identified.`);}
    const availableOfficer=(n:Actor)=>n.needs.health>30&&!n.hospitalUntil&&!n.jailUntil&&!npcNeedsRecovery(n)&&!this.gangCombat.busy(n)&&!this.state.incidents.some(i=>i.responderId===n.id&&!['resolved','treated','extinguished'].includes(i.status));
    const nearbyPolice=localBurglary&&p.zone==='town'?Object.values(this.state.npcs).filter(n=>this.canRespondToBurglary(n)&&distance(n,p)<=BURGLARY_NOTICE_RADIUS):[];
    const localOfficers=nearbyPolice.filter(availableOfficer);
    const responder=(police.filter(availableOfficer).length?police.filter(availableOfficer):localBurglary?localOfficers:[]).sort((a,b)=>distance(a,p)-distance(b,p))[0];
    const memoryId=uid('case');
    const memory:CrimeMemory={id:memoryId,kind,at:this.state.minutes,identified,witnessIds:witnesses.map(n=>n.id)};
    p.crimeMemory=[...(p.crimeMemory||[]),memory].slice(-80);
    // A burglary is a personal record until a real officer sees it or is
    // close enough to investigate. Do not create a town-wide dispatch for an
    // attempt no officer has encountered.
    if(localBurglary&&!identified&&!nearbyPolice.length)return false;
    const old=this.state.incidents.find(i=>i.kind==='crime'&&i.suspectId===p.id&&i.status==='investigating'&&i.crimeKind===kind);
    if(!old)this.state.incidents.push({id:uid('crime'),kind:'crime',x:p.x,y:p.y,zone:p.zone,status:identified?'pursuit':'investigating',suspectId:p.id,actorId:targetId,identified,responderId:responder?.id,crimeKind:kind,crimeMemoryId:memoryId,progress:0,at:this.state.minutes});
    else {old.crimeMemoryId=memoryId;if(identified){old.identified=true;old.status='pursuit';if(responder)old.responderId=responder.id;}}
    return identified;
  }
  private reportObservedBurglaryAttempts(){
    for(const [suspectId,attempt] of Object.entries(this.state.underworld?.attempts||{})){
      const suspect=this.state.players[suspectId],memory=suspect?.crimeMemory?.find(row=>row.id===attempt.crimeMemoryId);
      if(!suspect||suspect.online===false||!memory||suspect.zone!=='town')continue;
      if(this.state.incidents.some(row=>row.kind==='crime'&&row.crimeMemoryId===memory.id&&!['resolved','treated','extinguished'].includes(row.status)))continue;
      const officers=Object.values(this.state.npcs).filter(actor=>this.canRespondToBurglary(actor)&&distance(actor,suspect)<=BURGLARY_NOTICE_RADIUS).sort((a,b)=>distance(a,suspect)-distance(b,suspect));
      if(!officers.length)continue;
      const available=officers.find(actor=>!this.gangCombat.busy(actor)&&!this.state.incidents.some(row=>row.responderId===actor.id&&!['resolved','treated','extinguished'].includes(row.status)));
      const incident:Incident={id:uid('crime'),kind:'crime',x:suspect.x,y:suspect.y,zone:suspect.zone,status:'investigating',suspectId:suspect.id,identified:false,responderId:available?.id,crimeKind:memory.kind,crimeMemoryId:memory.id,progress:0,at:this.state.minutes};
      this.state.incidents.push(incident);
      const witness=officers.find(actor=>this.visible(actor,suspect));
      if(witness){
        this.identifyCrime(incident,suspect,witness);
        // Keep an eligible nearby responder when possible. The witness may
        // already be handling another call; a confirmed identity can be
        // assigned to the next available officer on the following incident tick.
        if(available)incident.responderId=available.id;else delete incident.responderId;
      }
    }
  }
  private reacquireKnownWantedSuspects(availableOfficer:(actor:Actor)=>boolean){
    for(const suspect of Object.values(this.state.players)){
      if(suspect.online===false||suspect.wanted<1||this.state.incidents.some(row=>row.kind==='crime'&&row.suspectId===suspect.id&&row.identified&&!['resolved','treated','extinguished'].includes(row.status)))continue;
      const memory=[...(suspect.crimeMemory||[])].reverse().find(row=>row.identified&&row.witnessIds.length>0);
      if(!memory)continue;
      const officer=memory.witnessIds.map(id=>this.state.npcs[id]).find(actor=>actor?.job==='Police officer'&&availableOfficer(actor)&&this.visible(actor,suspect));
      if(!officer)continue;
      const existing=this.state.incidents.find(row=>row.kind==='crime'&&row.suspectId===suspect.id&&row.crimeMemoryId===memory.id);
      if(existing){existing.x=suspect.x;existing.y=suspect.y;existing.zone=suspect.zone;existing.status='pursuit';existing.identified=true;existing.responderId=officer.id;existing.progress=0;existing.at=this.state.minutes;}
      else this.state.incidents.push({id:uid('crime'),kind:'crime',x:suspect.x,y:suspect.y,zone:suspect.zone,status:'pursuit',suspectId:suspect.id,identified:true,responderId:officer.id,crimeKind:memory.kind,crimeMemoryId:memory.id,progress:0,at:this.state.minutes});
    }
  }
  private identifyCrime(incident:Incident,suspect:Actor,officer:Actor){
    if(incident.identified)return;
    incident.identified=true;incident.status='pursuit';incident.responderId=officer.id;
    suspect.wanted=clamp(suspect.wanted+1,1,5);
    const memory=suspect.crimeMemory?.find(record=>record.id===incident.crimeMemoryId);
    if(memory){memory.identified=true;memory.witnessIds=[...new Set([...memory.witnessIds,officer.id])];}
    this.remember(officer,suspect.id,`I identified them while checking ${incident.crimeKind||'a reported crime'}.`);
    this.relation(officer,suspect.id).trust=clamp(this.relation(officer,suspect.id).trust-25);
    this.news(`${suspect.name} identified during police investigation`,`A town officer saw ${suspect.name} near ${incident.zone==='town'?'the reported street':building(incident.zone)?.name||'the reported location'} and is pursuing them.`,suspect.id);
  }
  private crime(p:RichActor,kind:string,targetId:string){
    if(p.lastCrime!==undefined&&this.state.minutes-p.lastCrime<8)return 'Wait before attempting another crime.';
    let target=this.actor(targetId);const b=building(p.zone);
    if(kind==='assault'||kind==='shoot'){
      if(!target||target.id===p.id||target.zone!==p.zone)return 'Choose a nearby person.';
      if(this.state.players[target.id]&&!this.state.pvp)return 'Player-target damage is disabled in this private town.';
      const gun=kind==='shoot'||p.inventory.pistol>0;if(distance(p,target)>(gun?10:2.5)||!lineOfSight(p.zone,p,target,this.props(p.zone)))return 'The target is out of reach or behind an obstruction.';
      if(gun){if(!p.inventory.pistol||!p.inventory.ammo)return 'A pistol and ammunition are required.';p.inventory.ammo--;}
      p.lastCrime=this.state.minutes;this.gangCombat.recordHit(p,target,gun?65:30);this.injure(target,gun?65:30,'assault');p.activity=gun?'Firing a weapon':'Fighting';const seen=this.recordCrime(p,gun?'gun assault':'assault',target.id);return `${target.name} was injured. ${seen?'Police witnessed it and are pursuing you.':'Your identity is not known to police.'}`;
    }
    if(kind==='arson'){
      const location=b||TOWN.buildings.find(v=>distance(v.door,p)<4);if(!location)return 'Move inside a building or near its entrance before attempting arson.';
      if(location.id==='playerhome')return 'Fire safety prevents setting the community shelter on fire.';p.lastCrime=this.state.minutes;const result=this.proposeEvent({kind:'fire',buildingId:location.id});if(!result.includes('physical fire'))return result;this.recordCrime(p,'arson');return 'A fire has started. Firefighters will respond; residents are at risk.';
    }
    if(kind==='vehicle'){
      const v=this.state.vehicles.find(v=>v.id===targetId)||this.state.vehicles.find(v=>v.zone===p.zone&&distance(v,p)<3);if(!v||v.driver||p.zone!=='town'||distance(v,p)>3)return 'Move next to an unattended vehicle.';
      if(['ambulance','fireengine','police'].includes(v.kind))return 'Emergency service vehicles are secured.';p.lastCrime=this.state.minutes;v.driver=p.id;p.vehicle=v.id;p.x=v.x;p.y=v.y;this.recordCrime(p,'vehicle theft');return `Stole ${v.name}. Police identify you only if they saw the theft.`;
    }
    if(kind==='atm'){
      if(p.zone!=='bank'&&(p.zone!=='town'||Math.min(distance(p,building('bank')!.door),distance(p,STREET_PROPS[0]))>4))return 'Move to the bank ATM.';
      const stock=this.state.stock.bank,amount=Math.min(350,stock.cash??2500);if(amount<=0)return 'The ATM is empty. Wait for a cash delivery.';stock.cash=(stock.cash??2500)-amount;p.lastCrime=this.state.minutes;this.transaction(p,amount,'ATM robbery');this.recordCrime(p,'atm robbery');return `Took ₹${amount}. The ATM alarm triggered an investigation.`;
    }
    if(kind==='robbery'||kind==='home'||kind==='shop'){
      if(target){if(target.zone!==p.zone||distance(target,p)>2.8)return 'Move close to the person.';if(this.state.players[target.id]&&!this.state.pvp)return 'Player-target theft is disabled.';const amount=Math.min(target.cash,200);if(amount<=0)return 'They have no cash.';target.cash-=amount;this.transaction(p,amount,'Mugging');p.lastCrime=this.state.minutes;this.recordCrime(p,'robbery',target.id);this.remember(target,p.id,'They robbed me.');this.relation(target,p.id).trust=0;return `Stole ₹${Math.round(amount)} from ${target.name}.`;}
      if(!b||['landmark','playerhome'].includes(b.kind)||p.zone===p.home)return 'Enter another home or a shop to attempt a robbery.';
      if(isNight(this.state.minutes))return this.underworld.command(p,{type:'searchLoot'});
      const stash=this.state.stock[b.id];const amount=Math.min(500,stash?.cash??350);if(amount<=0)return 'There is no cash left here.';p.lastCrime=this.state.minutes;if(stash)stash.cash=(stash.cash??350)-amount;this.transaction(p,amount,'Robbery at '+b.name);this.recordCrime(p,'robbery');return `Stole ₹${amount} from ${b.name}. Nearby witnesses may distrust you; police need direct sight to identify you.`;
    }
    return 'Choose robbery, ATM robbery, assault, vehicle theft or arson.';
  }
  private injure(a:Actor,damage:number,reason:string){
    a.needs.health=clamp(a.needs.health-damage);if(a.needs.health>25)return;a.activity='Injured · awaiting ambulance';this.goals.delete(a.id);this.inputs.delete(a.id);
    if(this.state.incidents.some(i=>i.kind==='injury'&&i.actorId===a.id&&!['treated','resolved'].includes(i.status)))return;
    this.state.incidents.push({id:uid('medical'),kind:'injury',x:a.x,y:a.y,zone:a.zone,actorId:a.id,status:'reported',identified:false,progress:0,at:this.state.minutes});if(this.state.players[a.id])this.say(a.id,`Emergency medical call: ${reason}. Ambulance dispatched when available.`);
  }
  /** Handcuffing takes 5 game minutes of close contact; breaking away resets progress. */
  private tryHandcuff(officer: Actor, suspect: Actor, gm: number) {
    if (officer.zone !== suspect.zone || distance(officer, suspect) > 2.2) { suspect.handcuffProgress = 0; return; }
    suspect.handcuffProgress = (suspect.handcuffProgress || 0) + gm;
    officer.activity = 'Handcuffing…'; suspect.activity = 'Being handcuffed';
    if (suspect.handcuffProgress >= 5) { suspect.handcuffProgress = 0; this.arrest(suspect); }
  }
  private arrest(a:Actor){
    const duiCase=this.state.incidents.find(i=>i.suspectId===a.id&&i.crimeKind==='drink-driving'&&i.identified&&i.status==='pursuit'&&i.id!==a.dui?.chargedCaseId);
    let fine=200,sentence=90+a.wanted*40;
    if(duiCase){const record=a.dui||={offences:0};record.offences++;record.chargedCaseId=duiCase.id;record.chargedEpisode=record.episode;fine=Math.min(3000,record.offences*1000);sentence=record.offences===1?720:1440;}
    a.inventory.gang_drugs=0;if(a.gangMission)this.gangs.cancel(a,'Police confiscated your contraband and cancelled the unpaid gang job.');
    a.jailUntil=this.state.minutes+sentence;a.wanted=0;a.zone='police';a.x=19;a.y=9;a.activity='In police custody';this.goals.delete(a.id);this.inputs.delete(a.id);this.nightlife.cancel(a);
    const paid=Math.min(fine,Math.max(0,a.cash));if(paid)this.transaction(a,-paid,duiCase?'Drink-driving fine':'Court fine');a.debt=(a.debt||0)+fine-paid;
    if(duiCase)recordPlayerBill(a,{id:`traffic-${duiCase.id}`,category:'traffic_fine',title:'Drink-driving fine',amount:fine,paidAmount:paid,outstanding:fine-paid,createdAt:this.state.minutes,status:paid===fine?'paid':'unpaid',...(paid===fine?{paidAt:this.state.minutes}:{}),debtBacked:paid<fine});
    if(a.vehicle){const v=this.state.vehicles.find(v=>v.id===a.vehicle);if(v){delete v.driver;delete v.parkingTarget;}delete a.vehicle;}
    this.say(a.id,`Arrested. Fine ₹${fine}${duiCase?`; ${sentence/60} game hours in custody. Open Bills to view your traffic fine`:''}. Your sentence follows the shared clock.`);
    for(const i of this.state.incidents)if(i.suspectId===a.id&&i.status==='pursuit')i.status='resolved';
  }
  private incidents(gm:number){
    const assigned=(a:Actor)=>this.gangCombat.busy(a)||this.state.incidents.some(i=>i.responderId===a.id&&!['resolved','treated','extinguished'].includes(i.status));
    const availableOfficer=(a:Actor)=>a.job==='Police officer'&&!npcNeedsRecovery(a)&&a.needs.health>30&&!a.hospitalUntil&&!a.jailUntil&&!assigned(a);
    const available=(job:string)=>Object.values(this.state.npcs).filter(a=>a.job===job&&!npcNeedsRecovery(a)&&a.needs.health>30&&!a.hospitalUntil&&!a.jailUntil&&this.activeShift(a)&&alcoholLevel(a)<20&&!assigned(a));
    this.reportObservedBurglaryAttempts();
    this.reacquireKnownWantedSuspects(availableOfficer);
    for(const i of this.state.incidents){
      if(['resolved','treated','extinguished'].includes(i.status))continue;
      if(i.kind==='crime'){
        // Old saves can contain an officer assigned to both a raid and a case.
        // Keep the evidence, but let a free officer take the ordinary case.
        const assignedOfficer=this.state.npcs[i.responderId||''];
        if(assignedOfficer&&this.gangCombat.busy(assignedOfficer))delete i.responderId;
        if(i.status==='gang'){
          const a=this.actor(i.actorId||''),b=this.actor(i.suspectId||'');if(!a||!b){i.status='resolved';continue;}if(a.zone===b.zone&&distance(a,b)<3){a.activity=b.activity='Gang fight';this.injure(a,gm*1.8,'gang fight');this.injure(b,gm*1.8,'gang fight');i.progress+=gm;if(a.needs.health<25||b.needs.health<25||i.progress>45){i.status='resolved';this.news('Gang clash leaves residents injured','Emergency services responded after a confrontation near Sarafa. Police have not identified a suspect unless they directly witnessed the crime.');}else if(i.progress<gm*2)this.recordCrime(a,'gang assault',b.id);}continue;
        }
        const suspect=this.actor(i.suspectId||'');if(i.identified&&suspect&&suspect.wanted){
          let officer=this.state.npcs[i.responderId||''];if(!officer){
            // An identified suspect can be pursued by another duty officer
            // dispatched to the saved sighting. Anonymous burglary reports
            // remain local-only in the branch below.
            const candidates=available('Police officer');
            officer=candidates.sort((a,b)=>distance(a,i)-distance(b,i))[0];if(officer)i.responderId=officer.id;
          }
          if(officer){
            const seen=suspect.online!==false&&this.visible(officer,suspect);
            if(seen){
              // Only advance the pursuit marker while the officer has a
              // current sighting. Crossing a doorway or breaking line of
              // sight leaves the case at its last observed point.
              i.x=suspect.x;i.y=suspect.y;i.zone=suspect.zone;i.progress=0;
              const car=this.state.vehicles.find(v=>v.kind==='police'&&!v.driver);if(car&&officer.zone==='town'&&suspect.zone==='town'&&distance(officer,suspect)>10&&!officer.vehicle){if(distance(officer,car)<2){officer.vehicle=car.id;car.driver=officer.id;}else{this.setGoal(officer,'town',car,'Collecting patrol car');continue;}}
              this.setGoal(officer,suspect.zone,suspect,'Pursuing identified suspect');if(officer.zone===suspect.zone&&distance(officer,suspect)<1.4&&lineOfSight(officer.zone,officer,suspect,this.props(officer.zone)))this.tryHandcuff(officer,suspect,gm);
            }else{
              this.setGoal(officer,i.zone,i,'Investigating last known location');
              if(officer.zone===i.zone&&distance(officer,i)<3){i.progress+=gm;if(i.progress>20){i.status='resolved';this.releaseResponder(officer);}}
            }
          }
        }else{
          let officer=this.state.npcs[i.responderId||''];if(!officer){const localBurglary=i.crimeKind?.startsWith('burglary');const position=(a:Actor)=>a.zone==='town'?a:building(a.zone)?.door||a;
            const candidates=localBurglary?Object.values(this.state.npcs).filter(a=>a.job==='Police officer'&&a.zone==='town'&&availableOfficer(a)&&distance(a,i)<=BURGLARY_NOTICE_RADIUS):available('Police officer');
            officer=candidates.sort((a,b)=>(a.zone===i.zone?-1000:0)+distance(position(a),i)-((b.zone===i.zone?-1000:0)+distance(position(b),i)))[0];if(officer)i.responderId=officer.id;}
          if(officer){
            const gangEvidence=!/drug|gang contraband/.test(i.crimeKind||'')||(suspect?.inventory.gang_drugs||0)>0||suspect?.gangMission?.kind==='lab';
            if(suspect&&suspect.online!==false&&gangEvidence&&this.visible(officer,suspect)){i.x=suspect.x;i.y=suspect.y;i.zone=suspect.zone;i.progress=0;this.identifyCrime(i,suspect,officer);}
            if(i.identified&&suspect){this.setGoal(officer,suspect.zone,suspect,'Pursuing identified suspect');if(officer.zone===suspect.zone&&distance(officer,suspect)<1.4&&lineOfSight(officer.zone,officer,suspect,this.props(officer.zone)))this.tryHandcuff(officer,suspect,gm);}
            else{this.setGoal(officer,i.zone,i,'Investigating anonymous incident');if(officer.zone===i.zone&&distance(officer,i)<3)i.progress+=gm;}
          }
          if(i.progress>20||this.state.minutes-i.at>180)i.status='resolved';
        }continue;
      }
      if(i.kind==='fire'){
        for(const a of this.actors())if(a.zone===i.zone&&distance(a,i)<4&&!a.hospitalUntil)this.injure(a,gm*.35,'smoke and fire');
      }
      const victim=i.actorId?this.actor(i.actorId):undefined;
      if(i.kind==='injury'&&!victim){i.status='resolved';continue;}
      let responder=this.state.npcs[i.responderId||''];
      const vehicle=this.state.vehicles.find(v=>v.id===(i.vehicleId||(i.kind==='fire'?'fireengine':'ambulance')));
      if(!responder){responder=available(i.kind==='fire'?'Firefighter':'Paramedic')[0];if(!responder||!vehicle||vehicle.driver)continue;i.responderId=responder.id;i.vehicleId=vehicle.id;i.status='dispatching';this.setGoal(responder,'town',vehicle,'Collecting emergency vehicle');}
      if(!vehicle)continue;
      if(i.status==='dispatching'){
        if(!this.goals.has(responder.id))this.setGoal(responder,'town',vehicle,'Collecting emergency vehicle');
        if(responder.zone==='town'&&distance(responder,vehicle)<2){responder.vehicle=vehicle.id;vehicle.driver=responder.id;i.status='responding';this.setGoal(responder,i.zone,i,i.kind==='fire'?'Responding to fire':'Responding to medical call');}
      }else if(i.status==='responding'){
        if(!this.goals.has(responder.id))this.setGoal(responder,i.zone,i,i.kind==='fire'?'Responding to fire':'Responding to medical call');
        if(responder.zone===i.zone&&distance(responder,i)<2.5){i.status=i.kind==='fire'?'extinguishing':'loading';i.progress=0;responder.activity=i.kind==='fire'?'Fighting fire with hose':'Loading patient on stretcher';}
      }else if(i.status==='extinguishing'){
        i.progress+=gm;if(i.progress>35){i.status='extinguished';this.news('Firefighters extinguish local fire',`A fire at ${building(i.zone)?.name||'a town location'} was brought under control. Repairs and replacement supplies are needed.`);const stock=this.state.stock[i.zone];if(stock)stock.ingredients=Math.max(0,stock.ingredients-30);this.releaseResponder(responder);}
      }else if(i.status==='loading'){
        i.progress+=gm;if(i.progress>6&&victim){i.status='returning';this.setGoal(responder,'town',vehicle,'Carrying patient to ambulance');victim.activity='Being carried on a stretcher';}
      }else if(i.status==='returning'){
        if(!this.goals.has(responder.id))this.setGoal(responder,'town',vehicle,'Carrying patient to ambulance');
        if(victim){victim.zone=responder.zone;victim.x=responder.x+.5;victim.y=responder.y+.5;}
        if(responder.zone==='town'&&distance(responder,vehicle)<2){responder.vehicle=vehicle.id;vehicle.driver=responder.id;i.status='transporting';this.setGoal(responder,'hospital',{x:10,y:9},'Transporting patient to hospital');}
      }else if(i.status==='transporting'){
        if(!this.goals.has(responder.id))this.setGoal(responder,'hospital',{x:10,y:9},'Transporting patient to hospital');
        if(victim){victim.zone=responder.zone;victim.x=responder.x+.5;victim.y=responder.y+.5;victim.activity='Ambulance transport';}
        if(responder.zone==='hospital'&&distance(responder,{x:10,y:9})<2.5&&victim){i.status='treated';victim.hospitalUntil=this.state.minutes+180;victim.needs.health=Math.max(8,victim.needs.health);victim.activity='Hospital recovery';victim.x=10;victim.y=9;this.goals.delete(victim.id);if(!i.treatmentPrepaid){if(victim.cash>=250)this.transaction(victim,-250,'Emergency ambulance and treatment');else victim.debt=(victim.debt||0)+250;}this.releaseResponder(responder);this.setGoal(this.state.npcs.neha,'hospital',{x:9,y:9},'Treating emergency patient');this.say(victim.id,'You reached the hospital. Treatment is underway.');}
      }
    }
    if(this.state.incidents.length>100)this.state.incidents=this.state.incidents.filter(i=>!['resolved','treated','extinguished'].includes(i.status)).concat(this.state.incidents.filter(i=>['resolved','treated','extinguished'].includes(i.status)).slice(-30));
  }
  private releaseResponder(a:Actor){if(a.vehicle){const v=this.state.vehicles.find(v=>v.id===a.vehicle);if(v)delete v.driver;delete a.vehicle;}this.goals.delete(a.id);a.activity='Returning to duty';}
  proposeEvent(event:WorldEvent):string{
    const active=this.state.incidents.filter(i=>!['resolved','treated','extinguished'].includes(i.status));if(active.length>=4)return 'Town emergency capacity is occupied; event postponed.';
    const b=building(event.buildingId||'garage');if(!b)return 'No valid event location.';
    if(event.kind==='fire'){
      if(b.id==='playerhome'||active.some(i=>i.kind==='fire'&&i.zone===b.id))return 'Fire event not permitted at that location.';
      this.state.incidents.push({id:uid('fire'),kind:'fire',x:12,y:9,zone:b.id,status:'reported',identified:false,progress:0,at:this.state.minutes});this.broadcast(`Fire reported at ${b.name}. Emergency crews responding.`);return `A physical fire has started at ${b.name}.`;
    }
    if(event.kind==='injury'){
      const a=this.actor(event.targetId||'rohan');if(!a||a.hospitalUntil||a.needs.health<30)return 'No eligible injury subject.';this.injure(a,80,'workplace accident');this.broadcast(`An ambulance was requested for ${a.name}.`);return `${a.name} was injured; medical dispatch created.`;
    }
    if(event.kind==='gang'){
      const before=this.state.gangs?.clashes?.length||0;this.gangCombat.startClash();
      return (this.state.gangs?.clashes?.length||0)>before?'Dedicated rival gang crews are travelling to a nighttime confrontation.':'Gang confrontations require nighttime and available healthy rival crews.';
    }
    if(event.kind==='gathering'){
      for(const id of ['rahul','ananya','sunita']){const a=this.state.npcs[id] as RichActor;if(a&&!this.activeShift(a)&&!a.hospitalUntil){a.engagedUntil=this.state.minutes+90;this.setGoal(a,'rajwada',{x:9+id.length%5,y:12},'Community gathering');}}
      this.news('Neighbours arrange a Rajwada gathering','Off-duty residents are heading to the courtyard for a small community meet-up.');return 'Available residents invited to a physical courtyard gathering.';
    }
    return 'Unsupported world event.';
  }
  private animals(gm:number){
    for(const pet of this.state.animals){
      pet.hunger=clamp(pet.hunger-gm*.025);const owner=pet.owner?this.actor(pet.owner):undefined;
      let goal:Point=pet.home,zone='town';if(owner&&owner.online!==false){goal={x:owner.x-1.5,y:owner.y+.6};zone=owner.zone;pet.activity=pet.hunger<25?'Hungry · following':'Following '+owner.name;if(owner.zone!==pet.zone){if(owner.zone!=='town'){const d=building(owner.zone)!.door;if(pet.zone==='town'&&distance(pet,d)<4){pet.zone=owner.zone;pet.x=12;pet.y=15;}else goal=d;}else{const b=building(pet.zone);if(b){pet.zone='town';Object.assign(pet,b.door);}}}}
      else {const phase=Math.floor(this.state.minutes/50);goal={x:pet.home.x+Math.sin(phase+pet.id.length)*3,y:pet.home.y+Math.cos(phase*.7)*3};pet.activity=mod(this.state.minutes,1440)<360?'Sleeping':pet.hunger<25?'Looking for food':'Exploring';}
      if(pet.zone===zone&&pet.activity!=='Sleeping'&&distance(pet,goal)>1){const d=distance(pet,goal),step=Math.min(d,gm*1.8),nx=pet.x+(goal.x-pet.x)/d*step,ny=pet.y+(goal.y-pet.y)/d*step;if(isOpen(pet.zone,nx,ny,this.props(pet.zone))){pet.facing=Math.abs(goal.x-pet.x)>Math.abs(goal.y-pet.y)?goal.x>pet.x?'right':'left':goal.y>pet.y?'down':'up';pet.x=nx;pet.y=ny;}}
    }
  }
  private traffic(_gm:number){
    const car=this.state.vehicles.find(v=>v.id==='traffic1');if(!car||car.driver)return;const road=TOWN.roads[0].points,t=mod(this.state.minutes*.03,road.length-1),i=Math.floor(t),f=t-i,a=road[i],b=road[i+1];car.x=a.x+(b.x-a.x)*f;car.y=a.y+(b.y-a.y)*f;car.facing=b.x>a.x?'right':'left';
  }
  private furniture(p:Actor,c:Command){
    if(p.zone!==p.home)return 'You can arrange furniture only inside your own home.';const props=this.props(p.zone),action=String(c.action),id=String(c.propId||'');const old=props.find(v=>v.id===id);
    if(old&&old.kind==='door')return 'The exit cannot be moved or removed.';
    if(old&&['toilet','shower','stove','fridge'].includes(old.kind)&&action==='remove')return 'Essential sanitation and cooking facilities must remain available.';
    if(old?.kind==='bed'&&action==='remove'&&props.filter(v=>v.kind==='bed').length<=Math.max(1,this.actors().filter(a=>a.home===p.home).length))return 'Keep one bed for every household member, including residents who are offline.';
    if(old?.kind==='bed'&&action==='remove'){
      const household=this.actors().filter(a=>a.home===p.home),remaining=props.filter(v=>v.id!==id);
      if(household.some(a=>!assignedBed(a,remaining,household)))return 'Keep an available bed for every household member. Reserved roommate beds cannot be replaced by guest beds.';
    }
    if(action==='remove'){if(!old)return 'Select a furniture item.';this.state.furniture[p.zone]=props.filter(v=>v.id!==id);this.transaction(p,Math.round((FURNITURE_PRICES[old.kind]||0)*.4),'Sold used furniture');return 'Furniture sold.';}
    const kind=action==='move'?old?.kind:String(c.kind),price=FURNITURE_PRICES[kind||''];if(!kind||(!price&&action!=='move'))return 'Choose a listed furniture item.';
    if(action==='move'&&!old)return 'Select a furniture item.';if(action==='buy'&&p.cash<price)return 'Not enough cash for this furniture.';
    const room=building(p.zone)!.interior;
    const x=Number(c.x),y=Number(c.y);if(!Number.isFinite(x)||!Number.isFinite(y)||x<1||x>room.width-3||y<1||y>room.height-4)return 'Place furniture within the room, away from the exit.';
    const dims:Record<string,[number,number]>={bed:[2,3],desk:[2,1],sofa:[3,1],stove:[2,1],fridge:[1,2],table:[2,2],shower:[1,2]};let [w,h]=old?[old.w||1,old.h||1]:dims[kind]||[1,1];const rotation=mod(Math.round((Number(c.rotation)||0)/90)*90,360);if(mod(rotation-(old?.rotation||0),180)===90)[w,h]=[h,w];
    const candidate:Prop={id:old?.id||uid('furniture'),kind,name:kind.charAt(0).toUpperCase()+kind.slice(1),x:Math.floor(x),y:Math.floor(y),w,h,rotation,...(old?.bedReservedFor?{bedReservedFor:old.bedReservedFor}:{})};
    if(candidate.x+w>room.width-1||candidate.y+h>room.height-2)return 'Furniture extends beyond the room.';
    if(this.actors().some(a=>a.zone===p.zone&&a.x>=candidate.x-.3&&a.x<candidate.x+w&&a.y>=candidate.y-.3&&a.y<candidate.y+h))return 'That space is occupied by a person. Choose a clear area.';
    const rest=props.filter(v=>v.id!==old?.id);if(rest.some(v=>candidate.x<v.x+(v.w||1)&&candidate.x+w>v.x&&candidate.y<v.y+(v.h||1)&&candidate.y+h>v.y))return 'Furniture overlaps an existing object.';
    const updated=[...rest,candidate],spawn=building(p.zone)!.interior.spawn;
    for(const prop of updated.filter(v=>['bed','toilet','shower','stove','desk','door'].includes(v.kind))){const target=standAt(p.zone,{x:prop.x,y:prop.y+(prop.h||1)+.5},updated);if(!findPath(p.zone,spawn,target,updated).length&&distance(spawn,target)>1)return 'That would block access to a bed, workstation, bathroom or exit.';}
    this.state.furniture[p.zone]=updated;if(action==='buy')this.transaction(p,-price,'Furniture: '+kind);this.goals.clear();this.failedRoutes.clear();return `${kind} ${action==='move'?'moved':'purchased and placed'}.`;
  }
  getContext(playerId:string,npcId:string):object{
    const p=this.actor(playerId),n=this.state.npcs[npcId];if(!p||!n)return {error:'Unknown person'};
    const r=this.relation(n,p.id),day=Math.floor(this.state.minutes/1440),m=mod(this.state.minutes,1440);
    return {game:'Fictional adult Indore life simulation',clock:{absoluteMinutes:Math.floor(this.state.minutes),day:day+1,weekday:['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'][day%7],time:`${Math.floor(m/60)}:${String(Math.floor(m%60)).padStart(2,'0')}`},
      npc:{id:n.id,name:n.name,gender:n.gender,job:n.job,home:building(n.home)?.name,workplace:building(n.workplace)?.name,shift:n.shift,workdays:n.workdays,location:building(n.zone)?.name||'Town street',activity:n.activity,needs:n.needs,language:['Office manager','Banker','Software developer','Doctor'].includes(n.job)?'Mostly English, natural Hinglish when comfortable':'Natural Hinglish and English; individual personality, no stereotypes',knownRelationships:Object.entries(n.relationships).filter(([id])=>id!==p.id).slice(0,8).map(([id,r])=>({name:this.actor(id)?.name,status:r.status,trust:r.trust}))},
      player:{id:p.id,name:p.name,gender:p.gender,inPerson:p.zone===n.zone&&distance(p,n)<5,hasContact:n.contacts.includes(p.id)},relationship:r,
      contactSharing:{...contactReadiness(r,p.contacts.includes(n.id)),requiredTrust:CONTACT_TRUST,requiredConversations:CONTACT_CONVERSATIONS,completedConversations:conversationCount(r)},conversation:this.conversationAvailability(playerId,npcId),
      ...workplaceMessageContext(this.state,p,n),
      tenancy:p.rental?.landlordId===n.id?{relationship:'landlord and tenant',home:building(p.home)?.name,weeklyRent:PLAYER_WEEKLY_RENT,nextDue:p.rentDue,lastBill:p.rental.lastBill,automaticPayment:true,debt:p.debt}:undefined,
      gangConnection:n.gangResident||n.gang?{crew:n.gangResident?.gang||n.gang,playerCareer:p.gangCareer?.gang||null,
        nightOperations:'20:00–06:00',jobs:'Lab work ₹300 twice nightly, selling ₹450 twice nightly, assigned clash ₹600 once nightly; all require physical completion.',
        recruitment:p.gangRecruitment?.[n.gangResident?.gang||n.gang as 'malwa'|'sarafa']?.status||'no invitation',
        rules:'Gang membership replaces legal employment only after the player explicitly accepts an earned invitation in Underworld. Existing home, rent, debts and police record remain. Conversation cannot grant membership, stock, wages, immunity or mission completion. Discuss fictional game mechanics only; no real drug-production instructions.'}:undefined,
      knownMemories:r.memories,knownNews:this.state.news.filter(v=>!v.suspect||v.suspect===p.id&&r.memories.some(t=>t.includes('personally saw'))).slice(0,3),
      appointments:this.state.appointments.filter(v=>v.npcId===n.id&&['scheduled','arrived'].includes(v.status)),places:TOWN.buildings.map(v=>({id:v.id,name:v.name})),
      rules:'Only propose actions. The game validates them. Never claim a meeting, purchase, relationship or physical act has happened without validation. No hidden world knowledge. A phone message cannot physically kiss, eat or teleport. Opposite-sex adult romance only, consent required. Be a person with a schedule, not an assistant.'};
  }
  applyAI(playerId:string,npcId:string,proposal:AIProposal,channel:'nearby'|'phone'='nearby',text=''):string{
    const p=this.actor(playerId),n=this.state.npcs[npcId];if(!p||!n)return 'This resident is unavailable.';
    if(channel==='phone'&&!p.contacts.includes(n.id))return 'Exchange phone numbers in person before messaging this resident.';
    if(channel==='nearby'&&(n.zone!==p.zone||distance(n,p)>5))return `${n.name} is too far away. Walk closer or use your phone.`;
    const r=this.relation(n,p.id);
    if(proposal.action!=='contact')this.conversationProgress(p,n,text,Number(proposal.trustDelta)||0,Number(proposal.affectionDelta)||0);
    if(proposal.memory)this.remember(n,p.id,proposal.memory.slice(0,280));p.needs.social=clamp(p.needs.social+3);n.needs.social=clamp(n.needs.social+3);
    if(isNumberRequest(text)&&!p.contacts.includes(n.id)){const readiness=contactReadiness(r);if(!readiness.ready)return readiness.reason;}
    const action=proposal.action||'none';
    if(action==='appointment'||action==='meet'||action==='schedule')return this.schedule(p,n,proposal.buildingId||'cafe',Number(proposal.at));
    if(action==='contact'){const answer=this.command(p.id,{type:'contact',npcId:n.id});return answer||'We exchanged numbers.';}
    if(['kiss','makeout','flirt','date','marry','cohabit','breakup'].includes(action))return this.social(p,n,action);
    if(action==='follow'){if(n.zone!==p.zone||distance(n,p)>4)return 'Meet me in person first.';if(this.activeShift(n)||r.trust<55)return 'I cannot come along right now; I have work or need to know you better.';n.following=p.id;(n as RichActor).followUntil=this.state.minutes+120;return `I'll walk with you for a while, ${p.name}.`;}
    if(action==='eat'){if(n.zone!==p.zone)return 'Let’s meet somewhere before we eat together.';const result=this.eat(n);return result.startsWith('No food')?'Let’s order something from the counter first.':proposal.reply||'Let’s eat together.';}
    const conversation=this.conversationAvailability(playerId,npcId),reply=String(proposal.reply||'Haan, bolo.');
    if(channel==='nearby'&&conversation.busy){const brief=reply.slice(0,240);return conversation.remainingReplies===0?`${brief} I need to get back to ${conversation.activity.toLowerCase()}. Let’s catch up later.`:brief;}
    return reply.slice(0,1600);
  }
}
