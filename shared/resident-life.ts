import type { Actor, Point, Prop, Role, WorldState } from './types';
import { building, CAREERS, freshNeeds, TOWN } from './world';
import { clothingKey, syncWorkOutfit, uniformForRole } from './clothing';
import { careerDailyPay, careerTitle, PROMOTION_REQUIREMENTS, workPerformance, workUnitPay } from './work-rewards';
import { shiftAt } from './work';
import { findPath, isOpen, lineOfSight, standAt } from './pathfinding';
import { bedFoot } from './beds';
import { npcRestWindow } from './sleep-schedule';
import { npcNeedsRecovery } from './npc-needs';
import { ensureCompanyVehicle } from './vehicle-economy';
import { recordWorkplaceFine } from './bills';
type Pay=(actor:Actor,amount:number,reason:string,incomeKind?:'work'|'freelance')=>void;
const roleFor=(a:Actor):Role|undefined=>Object.entries(CAREERS).find(([,c])=>c.name===a.job)?.[0] as Role|undefined || (['Food delivery rider','Courier'].includes(a.job)?'courier':undefined);
const actors=(state:WorldState)=>[...Object.values(state.npcs),...Object.values(state.players)];
const overlap=(a:Prop,b:Prop)=>a.x<b.x+(b.w||1)&&a.x+(a.w||1)>b.x&&a.y<b.y+(b.h||1)&&a.y+(a.h||1)>b.y;
/** Add equipment only where its complete footprint and approaches remain usable. */
function placeEquipment(state:WorldState,zone:string,prop:Prop):Prop|undefined {
 const room=building(zone)!,props=state.furniture[zone],sofa=props.find(p=>p.kind==='sofa');
 const candidates:Point[]=[];
 for(let y=2;y<room.interior.height-3;y++)for(let x=2;x<room.interior.width-(prop.w||1)-1;x++)candidates.push({x,y});
 if(sofa&&prop.kind==='television')candidates.sort((a,b)=>Math.hypot(a.x-sofa.x,a.y-sofa.y)-Math.hypot(b.x-sofa.x,b.y-sofa.y));
 for(const point of candidates.slice(0,60)){
  const candidate={...prop,...point};
  if(props.some(p=>overlap(candidate,p)))continue;
  const updated=[...props,candidate],approach={x:point.x+.5,y:point.y+(prop.h||1)+.7};
  if(!isOpen(zone,approach.x,approach.y,updated)||!findPath(zone,room.interior.spawn,approach,updated).length)continue;
  
  if(prop.kind==='television'&&[-1,0,1].some(offset=>!isOpen(zone,point.x+.5+offset,point.y+2,updated)))continue;
  props.push(candidate);return candidate;
 }
 return undefined;
}
/** All home computer users share these reservations, including player remote tasks. */
export function homeDesk(state:WorldState,a:Actor,reserve=true,preferredId?:string):Prop|undefined {
  const props=state.furniture[a.home]||[],all=actors(state);
  const desks=props.filter(p=>p.kind==='desk');
  if(!desks.length)return undefined;
  const occupied=new Set<string>();
  for(const other of all){if(other.id===a.id||other.zone!==a.home)continue;const act=other.activity;const laptop=act.includes('laptop')||act.includes('Coding')||act.includes('Freelancing');if(other.homeDeskId&&laptop&&other.target)occupied.add(other.homeDeskId);if(other.taskStationId&&other.taskUntil)occupied.add(other.taskStationId);if(other.freelance?.deskId&&act==='Freelancing at home laptop')occupied.add(other.freelance.deskId);if(act.includes('laptop')||act.includes('Coding'))for(const desk of desks)if(Math.hypot(other.x-desk.x,other.y-desk.y)<2)occupied.add(desk.id);}
  const available=(desk:Prop)=>!occupied.has(desk.id);
  if(preferredId){const selected=desks.find(p=>p.id===preferredId&&available(p));if(selected&&reserve)a.homeDeskId=selected.id;return selected;}
  const own=desks.find(p=>p.id===(a.homeDeskId||a.freelance?.deskId)&&available(p));
  const freelanceId=a.home+':freelance-'+a.id;
  const desk=own||desks.find(p=>p.id===freelanceId&&available(p))||desks.find(p=>available(p));
  if(desk&&reserve)a.homeDeskId=desk.id;
  return desk;
}
/** A single assignment predicate shared by response, home and work systems. */
export function residentAssigned(state:WorldState,id:string):boolean {
 return !!(state.players[id]||state.npcs[id])?.medicalIncidentId||state.incidents.some(i=>!['resolved','treated','extinguished'].includes(i.status)&&(i.responderId===id||i.actorId===id&&i.kind==='injury'&&(state.npcs[id]?.needs.health??0)<=25))
 ||!!state.policeTeams?.some(t=>t.officerIds.includes(id))||!!state.gangs?.clashes?.some(c=>c.status!=='resolved'&&c.actorIds.includes(id));
}
export function ensureLifeExpansion(state:WorldState):void {for(const id of ['malwa_enforcer3','malwa_enforcer4','sarafa_enforcer3','sarafa_enforcer4'])delete state.npcs[id];for(const [id,workplace,start] of [['ajay','bar',960],['varun','nightclub',1200]] as const){const actor=state.npcs[id];if(actor&&actor.job==='Unemployed')Object.assign(actor,{job:'Bartender',workplace,shift:[start,start+480],workdays:5,salary:1550});}
 const first=(state.lifeExpansionVersion||0)<1;
 const wingBases:Record<string,number>={home_market:50,home_police:26,home_medical:26,home_craft:26,gang_malwa:26,gang_sarafa:26};


 const add=(id:string,job:string,home:string,index:number,gang?:'malwa'|'sarafa')=>{
  if(state.npcs[id])return;
  const room=building(home)!, props=state.furniture[home]||=[];
  const bed={id:`${home}:expansion-bed-${id}`,kind:'bed',name:`${id} reserved bed`,x:2+(index%6)*3,y:wingBases[home]+Math.floor(index/6)*5,w:2,h:3,bedReservedFor:id};
  props.push(bed);
  const actor:Actor={id,name:id.replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase()),gender:index%2?'female':'male',job,home,workplace:job==='Police officer'?'police':job==='Paramedic'?'hospital':job==='Food delivery rider'?'cafe':gang?home:'',zone:home,x:bed.x,y:bed.y+3.5,sleepBedId:bed.id,color:0x668da5,skin:0xcb946d,hair:0x252129,facing:'down',activity:'Getting ready at home',cash:1000,bank:3000,needs:freshNeeds(),inventory:{groceries:5},relationships:{},contacts:[],wanted:0,jailUntil:0,hospitalUntil:0,salary:1330,lastPaidDay:-1};
  if(gang){actor.gang=gang;actor.gangResident={gang,duty:'enforcer'};actor.workplace=home;}
  state.npcs[id]=actor;
 };
 for(let i=0;i<10;i++)add(`delivery_rider_${i+1}`,'Food delivery rider','home_market',i);
 let civicIdx=20;for(const [id,job,home,workplace,salary] of [['civic_mayor','Mayor','home_market','office',2200],['civic_safai_1','Safai Karmachari','home_market','cleaner',1000],['civic_safai_2','Safai Karmachari','home_craft','cleaner',1000],['civic_road_1','Road Repair Worker','home_craft','workshop',1050],['civic_road_2','Road Repair Worker','home_market','workshop',1050],['civic_bijli_1','Bijli Lineman','home_medical','utility',1150],['civic_clerk_1','Bill Clerk','home_market','office',1050]] as const){add(id,job,home,civicIdx++);const a=state.npcs[id];if(a){a.workplace=workplace;a.salary=salary;}}
  for(let i=0;i<11;i++)add(`police_officer_${i+1}`,'Police officer','home_police',i);
 for(let i=0;i<10;i++)add(`paramedic_${i+1}`,'Paramedic','home_medical',i);
 
 for(let i=0;i<2;i++)add(`freelancer_${i+1}`,'Unemployed','home_craft',i);
 for(const room of TOWN.buildings.filter(b=>b.kind==='home'||b.id==='playerhome')){
  const props=state.furniture[room.id]||=[];
  // Repair only generated equipment from the first migration; player decorations stay intact.
  if((state.lifeExpansionVersion||0)<2)for(const prop of [...props]){
   if(!(prop.id===`${room.id}:television`||prop.id.startsWith(`${room.id}:freelance-`))||!props.some(other=>other!==prop&&overlap(prop,other)))continue;
   const index=props.indexOf(prop);props.splice(index,1);
   if(!placeEquipment(state,room.id,prop))props.splice(index,0,prop);
  }
  const unemployed=Object.values(state.npcs).filter(a=>a.home===room.id&&a.job==='Unemployed');
  unemployed.forEach(a=>{const id=`${room.id}:freelance-${a.id}`;if(!props.some(p=>p.id===id))placeEquipment(state,room.id,{id,kind:'desk',name:'Freelance laptop',x:0,y:0,w:2,h:1});});
  if(!props.some(p=>p.kind==='television'))placeEquipment(state,room.id,{id:`${room.id}:television`,kind:'television',name:'Household television',x:0,y:0,w:1,h:1});
 }
 for(const actor of Object.values(state.npcs)){
  actor.role??=roleFor(actor);
  if(first){const uniform=uniformForRole(actor.role);if(uniform)actor.inventory[clothingKey(uniform.id)]=Math.max(1,actor.inventory[clothingKey(uniform.id)]||0);
   if(actor.gangResident){actor.inventory.pistol=1;actor.inventory.ammo=12;}}
  if(actor.job==='Food delivery rider')ensureCompanyVehicle(state,actor);
  syncWorkOutfit(actor,state.minutes);
 }
 for(const [kind,count,base] of [['police',6,'policecar'],['ambulance',3,'ambulance']] as const){
  for(let i=0;i<count;i++){const id=i?`${base}${i+1}`:base;if(!state.vehicles.some(v=>v.id===id)){const door=building(kind==='police'?'police':'hospital')!.door;state.vehicles.push({id,kind,name:kind==='police'?'Police response car':'Ambulance',x:door.x+i*2,y:door.y+2,zone:'town',color:0xe3e9ef,facing:'left',fuel:100,health:100});}}
 }
 state.lifeExpansionVersion=2;
}
export function npcCareerTick(state:WorldState,a:Actor,gm:number,productive:boolean,pay:Pay):void {
 if(a.gangResident||a.job==='Unemployed'||gm<=0)return;
 const now=state.minutes,shift=shiftAt(a,now-1e-7)||shiftAt(a,now),day=shift?.day??Math.floor(now/1440);
 const legacyPaid=(a.lastPaidDay??-1)>=day;
 const r=a.npcCareer||={level:0,points:0,qualifyingShifts:0,perfectShifts:0,title:a.job,dailyRate:a.gangResident?0:a.role?careerDailyPay(a.role):a.salary??1330,recentPay:0,day,tasks:legacyPaid?6:0,productiveMinutes:0,attendance:0,uniformMinutes:0,missingUniform:0,uniformFined:false,misses:0,perfectDays:[],baseRate:a.gangResident?0:a.salary??1330,scheduledMinutes:0,uniformTasks:0,reviewEligible:!!shift&&!legacyPaid&&now-gm<=shift.start+1e-6};
 const credit=(amount:number,reason:string)=>{if(amount<=0)return;const earned=a.earnedIncome||0;pay(a,amount,reason,'work');r.recentPay+=amount;const entry=state.ledger[state.ledger.length-1];if(entry?.actor===a.id&&entry.amount===amount)entry.incomeKind='work';if((a.earnedIncome||0)===earned)a.earnedIncome=earned+amount;};
 const fine=(amount:number,title:string)=>{const paid=Math.min(Math.max(0,a.cash),amount);if(paid)pay(a,-paid,title);a.debt=(a.debt||0)+amount-paid;recordWorkplaceFine(state,a,`npc-${r.day}-${title}`,title,amount,paid);};
 const review=()=>{
  const previous=a.npcRoster?.[((r.day%7)+7)%7];
  if(r.reviewed||!previous||now<r.day*1440+previous[1])return;
  r.reviewed=true;
  const length=previous[1]-previous[0],performance=workPerformance({length,scheduledMinutes:r.scheduledMinutes??length,attendanceMinutes:r.attendance,tasks:r.tasks,uniformMinutes:r.uniformMinutes,failedTasks:0,uniformFined:r.uniformFined,reviewEligible:r.reviewEligible??true,excusedMinutes:r.excusedMinutes});
  // Hospital time excuses only the unavailable part of a shift. Old saves with
  // an excused flag but no duration retain their full-shift exemption.
  const excused=r.excused&&r.excusedMinutes===undefined?length:Math.max(0,Math.min(length,r.excusedMinutes||0));
  const available=length-excused;
  const eligible=(r.reviewEligible??true)&&(r.scheduledMinutes??length)>=length*.95&&available>0;
  const adequate=r.attendance>=available*.5&&r.tasks>=Math.min(3,Math.floor(available/12));
  r.points=Math.max(0,Math.round((r.points+(performance.qualifies?performance.points:eligible&&!adequate?-3:0))*100)/100);
  if(performance.qualifies)r.qualifyingShifts++;
  if(performance.perfect){
   r.perfectShifts++;if(!r.perfectDays.includes(r.day))r.perfectDays.push(r.day);
   credit(Math.floor(r.dailyRate*.15),'NPC perfect workday bonus');
   const week=Math.floor(r.day/7),required=(a.npcRoster||[]).flatMap((s,i)=>s?[week*7+i]:[]);
   if(r.paidWeek!==week&&required.every(d=>r.perfectDays.includes(d))){r.paidWeek=week;credit(Math.floor(r.dailyRate*.5),'NPC perfect workweek bonus');}
  }
  if(eligible){if(adequate)r.misses=Math.max(0,r.misses-1);else{r.misses++;if(r.misses>1)fine(Math.min(240,(r.misses-1)*80),'NPC attendance fine');}}
  const gate=PROMOTION_REQUIREMENTS[r.level];
  if(gate&&r.points>=gate.points&&r.qualifyingShifts>=gate.shifts&&r.perfectShifts>=gate.perfect){r.level++;r.points=0;r.qualifyingShifts=0;r.perfectShifts=0;}
 };
 // Settle an earlier shift before resetting, including overnight/rest-day boundaries.
 if(r.day!==day)review();
 if(!shift){review();return;}
 if(r.day!==day)Object.assign(r,{day,tasks:legacyPaid?6:0,productiveMinutes:0,attendance:0,uniformMinutes:0,missingUniform:0,uniformFined:false,reviewed:false,excused:false,excusedMinutes:0,scheduledMinutes:0,uniformTasks:0,recentPay:0,reviewEligible:!legacyPaid&&now-gm<=shift.start+1e-6});
 if(!r.scheduledMinutes&&!legacyPaid&&now-gm<=shift.start+1e-6)r.reviewEligible=true;
 r.baseRate??=a.salary??1330;
 if(!r.scheduledMinutes)r.dailyRate=a.role?careerDailyPay(a.role,r.level):Math.floor(r.baseRate*(1+.12*r.level));
 r.title=a.role?careerTitle(a.role,r.level):`${r.level?['','Senior ','Lead ','Head '][r.level]:''}${a.job}`;
 const minutes=Math.max(0,Math.min(now,shift.end)-Math.max(now-gm,shift.start));
 r.scheduledMinutes=(r.scheduledMinutes||0)+minutes;a.npcWork={day,minutes:Math.round(r.attendance||0)};
 if(a.hospitalUntil>now){r.excused=true;r.excusedMinutes=(r.excusedMinutes||0)+minutes;review();return;}
 if(a.jailUntil>now||a.needs.health<15){review();return;}
 const attending=a.zone===a.workplace||productive;
 const uniform=uniformForRole(a.role),wearing=syncWorkOutfit(a,Math.min(now,shift.end-1e-7));
 if(attending){r.attendance+=minutes;if(wearing||!uniform)r.uniformMinutes+=minutes;else{r.missingUniform+=minutes;if(r.missingUniform>=15&&!r.uniformFined){r.uniformFined=true;fine(60,'NPC uniform fine');}}}
 if(productive&&r.tasks<6){r.productiveMinutes+=minutes;while(r.productiveMinutes>=12&&r.tasks<6){r.productiveMinutes-=12;r.tasks++;r.pendingPay=(r.pendingPay||0)+workUnitPay(r.dailyRate,r.tasks);}}
 a.npcWork={day,minutes:Math.round(r.attendance||0)};if(r.attendance>=120&&a.lastPaidDay!==day){a.lastPaidDay=day;credit(a.salary||r.dailyRate,'Daily wages');r.pendingPay=0;}
 review();
}
export function homeActivityThink(state:WorldState,a:Actor,goal:(a:Actor,z:string,p:Point,activity:string)=>void,duty:boolean):boolean {
 const now=state.minutes,day=Math.floor(now/1440),minute=now%1440;
 if(a.job==='Unemployed'&&a.freelance?.day!==day)a.freelance={day,tasks:0,progress:0};
 if(a.homeActivity?.day!==day)a.homeActivity={day,watched:0};
 if(duty||npcRestWindow(a,now)||npcNeedsRecovery(a)||residentAssigned(state,a.id)||a.needs.energy<30||a.needs.hunger<25||a.needs.water<25){delete a.homeActivity!.until;delete a.homeActivity!.seat;delete a.homeDeskId;return false;}
 const props=state.furniture[a.home]||[];
 if(a.job==='Unemployed'&&a.freelance!.tasks<4&&minute>=540&&minute<1260){
  const desk=homeDesk(state,a);
  if(!desk)return false;
  a.freelance!.deskId=desk.id;goal(a,a.home,standAt(a.home,{x:desk.x+.5,y:desk.y+1.5},props),'Freelancing at home laptop');return true;
 }
 const tv=props.find(p=>p.kind==='television');
 if(a.zone!==a.home||!tv||minute<1020||minute>1320||a.homeActivity!.watched>=90)return false;
 const viewers=Object.values(state.npcs).filter(n=>n.id!==a.id&&n.zone===a.home&&/Watching television/.test(n.activity)&&n.homeActivity?.seat);
 if(!a.homeActivity!.seat){
  if(viewers.length>=3)return false;
  const seat=[-1,0,1].map(offset=>({x:tv.x+.5+offset,y:tv.y+2})).find(p=>isOpen(a.home,p.x,p.y,props)&&!viewers.some(n=>Math.hypot(n.homeActivity!.seat!.x-p.x,n.homeActivity!.seat!.y-p.y)<.8));
  if(!seat)return false;
  a.homeActivity!.seat=seat;a.homeActivity!.sessionMinutes=0;a.homeActivity!.televisionId=tv.id;
 }
 if((a.homeActivity!.sessionMinutes||0)>=45){delete a.homeActivity!.seat;delete a.homeActivity!.until;return false;}
 goal(a,a.home,a.homeActivity!.seat,'Watching television');return true;
}
export function homeActivityTick(state:WorldState,a:Actor,gm:number,pay:Pay):void {
 const blocked=a.zone!==a.home||a.vehicle||npcNeedsRecovery(a)||residentAssigned(state,a.id)||!!shiftAt(a,state.minutes)||npcRestWindow(a,state.minutes);
 if(blocked){if(a.homeActivity){delete a.homeActivity.until;delete a.homeActivity.seat;}if(!(a.role==='coder'&&a.zone===a.home&&/laptop|Coding/.test(a.activity)))delete a.homeDeskId;return;}
 if(!/Watching television/.test(a.activity)&&a.homeActivity){delete a.homeActivity.until;delete a.homeActivity.seat;}
 if(a.target)return;
 const minute=((state.minutes%1440)+1440)%1440,props=state.furniture[a.home]||[];
 if(a.activity==='Freelancing at home laptop'&&a.freelance&&a.freelance.day===Math.floor(state.minutes/1440)&&a.freelance.tasks<4&&minute>=540&&minute<1260){
  const desk=homeDesk(state,a);if(!desk||desk.id!==a.freelance.deskId||Math.hypot(a.x-desk.x,a.y-desk.y)>3||!lineOfSight(a.home,a,{x:desk.x+.5,y:desk.y+1.5},props))return;
  a.facing='up';a.freelance.progress+=gm;
  while(a.freelance.progress>=30&&a.freelance.tasks<4){a.freelance.progress-=30;a.freelance.tasks++;const earned=a.earnedIncome||0;pay(a,50,'Completed home freelance task','freelance');const entry=state.ledger[state.ledger.length-1];if(entry?.actor===a.id&&entry.amount===50)entry.incomeKind='freelance';if((a.earnedIncome||0)===earned)a.earnedIncome=earned+50;}
 }
 if(a.activity==='Watching television'&&a.homeActivity&&minute>=1020&&minute<1320){
  const activity=a.homeActivity,tv=props.find(p=>p.id===activity.televisionId&&p.kind==='television');
  if(!tv||Math.hypot(a.x-tv.x,a.y-tv.y)>3||!lineOfSight(a.home,a,{x:tv.x+.5,y:tv.y+1.2},props))return;
  const minutes=Math.max(0,Math.min(gm,45-(activity.sessionMinutes||0),90-activity.watched));
  activity.sessionMinutes=(activity.sessionMinutes||0)+minutes;activity.watched+=minutes;activity.until=state.minutes+Math.max(0,45-activity.sessionMinutes);a.facing='up';
 }
}
