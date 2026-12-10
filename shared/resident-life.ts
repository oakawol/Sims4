import type { Actor, Point, Prop, Role, WorldState } from './types';
import { building, CAREERS, freshNeeds, TOWN } from './world';
import { clothingKey, givePujariOutfit, syncWorkOutfit, uniformForRole } from './clothing';
import { careerDailyPay, careerTitle, PROMOTION_REQUIREMENTS, workPerformance, workUnitPay } from './work-rewards';
import { shiftAt } from './work';
import { findPath, invalidateSolidIndex, isOpen, lineOfSight, standAt } from './pathfinding';
import { bedFoot } from './beds';
import { npcRestWindow } from './sleep-schedule';
import { npcNeedsRecovery } from './npc-needs';
import { ensureCompanyVehicle } from './vehicle-economy';
import { POLICE_PARKING_BAYS, SERVICE_HOME_BAYS } from './parking';
import { recordWorkplaceFine } from './bills';
import { leaveOnDay, onWorkBreak } from './social-influence';
import { ensureAidHousing } from './community-aid-housing';
import { chooseHomeSpot, ensureHomeLiving, homeActivitySpots, HOME_ACTIVITY_LABELS } from './home-life';
import { weekendGardenThink, type GardenPay } from './weekend-garden';
import { flatAssignment, isApartmentBuilding } from './flats';
import { ensureRealNames, realNameFor } from './resident-names';
import { ensureMuslimResidents } from './faith-residents';
export { isWeekendGardenTime, buyGardenChaat, GARDEN_CHAAT_PRICE } from './weekend-garden';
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
 // Tall halls (Community Aid dormitory) fill the first rows with beds;
 // the second freelance desk there is candidate ~75, so a 60-candidate
 // cap silently left later residents deskless.
 for(const point of candidates.slice(0,600)){
  const candidate={...prop,...point};
  if(props.some(p=>overlap(candidate,p)))continue;
  // Never park equipment on a bed's approach foot.
  if(props.some(p=>p.kind==='bed'&&(()=>{const f=bedFoot(p);return f.x>=point.x-.3&&f.x<point.x+(prop.w||1)-.1&&f.y>=point.y-.3&&f.y<point.y+(prop.h||1)-.1;})()))continue;
  // Nor on an existing desk's standing approach: stacked aid-bhavan desks
  // at (19,5)/(19,6) left the north desk's user standing inside the south
  // desk, so their freelance progress never advanced.
  if(props.some(p=>p.kind==='desk'&&p.x+.5>=point.x&&p.x+.5<point.x+(prop.w||1)&&p.y+1.5>=point.y&&p.y+1.5<point.y+(prop.h||1)))continue;
  const updated=[...props,candidate],approach={x:point.x+.5,y:point.y+(prop.h||1)+.7};
  if(!isOpen(zone,approach.x,approach.y,updated)||!findPath(zone,room.interior.spawn,approach,updated).length)continue;
  // Nor seal off an existing desk: a desk at (19,9) in the aid dormitory
  // east corridor enclosed the approach of the desk at (19,6) between
  // beds, lockers and itself, leaving its owner waiting for a clear route.
  if(props.some(p=>p.kind==='desk'&&Math.hypot(p.x-point.x,p.y-point.y)<8
    &&!findPath(zone,room.interior.spawn,{x:p.x+.5,y:p.y+1.5},updated).length))continue;
  
  if(prop.kind==='television'&&[-1,0,1].some(offset=>!isOpen(zone,point.x+.5+offset,point.y+2,updated)))continue;
  props.push(candidate);return candidate;
 }
 return undefined;
}
/** All home computer users share these reservations, including player remote tasks. */
export function homeDesk(state:WorldState,a:Actor,reserve=true,preferredId?:string):Prop|undefined {
  const props=state.furniture[a.home]||[],all=actors(state);
  // Apartment residents use the desk in their own flat, never a
  // neighbour's desk across the corridor.
  const flatId=isApartmentBuilding(a.home)?flatAssignment(a.home,props,all).get(a.id):undefined;
  const desks=props.filter(p=>p.kind==='desk'&&(!flatId||p.flatId===flatId));
  if(!desks.length)return undefined;
  const occupied=new Set<string>();
  for(const other of all){if(other.id===a.id||other.zone!==a.home)continue;const act=other.activity;const laptop=act.includes('laptop')||act.includes('Coding')||act.includes('Freelancing');if(other.homeDeskId&&laptop)occupied.add(other.homeDeskId);if(other.taskStationId&&other.taskUntil)occupied.add(other.taskStationId);if(other.freelance?.deskId&&act==='Freelancing at home laptop')occupied.add(other.freelance.deskId);
   // Proximity is only a fallback for users with no explicit desk
   // reservation; otherwise a freelancer at their own desk also marked
   // the neighbouring desk (two tiles away in the aid dormitory) occupied,
   // so its owner could never progress.
   const explicit=other.taskStationId||other.freelance?.deskId||other.homeDeskId;
   if(!explicit&&(act.includes('laptop')||act.includes('Coding')))for(const desk of desks)if(Math.hypot(other.x-desk.x,other.y-desk.y)<2)occupied.add(desk.id);}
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
export function ensureLifeExpansion(state:WorldState):void {
 // Joshi Jewellery gets its jeweller on old saves too: Kushal moves
 // from the kirana (still staffed by Amit/Om/Mira) to the jewellery counter.
 const kushal=state.npcs.kushal;if(kushal&&(kushal.job==='Shop assistant'&&kushal.workplace==='grocer'||kushal.job==='Poha vendor'))Object.assign(kushal,{job:'Jeweller',workplace:'poha',shift:[480,1200],workdays:6});for(const id of ['malwa_enforcer3','malwa_enforcer4','sarafa_enforcer3','sarafa_enforcer4'])delete state.npcs[id];for(const [id,workplace,start] of [['ajay','bar',960],['varun','nightclub',1200]] as const){const actor=state.npcs[id];if(actor&&actor.job==='Unemployed')Object.assign(actor,{job:'Bartender',workplace,shift:[start,start+480],workdays:5,salary:1550});}
 const first=(state.lifeExpansionVersion||0)<1;
 const wingBases:Record<string,number>={home_market:50,home_police:26,home_medical:26,home_craft:26,gang_malwa:26,gang_sarafa:26};


 const bedSpot=(home:string,props:Prop[]):Point|undefined=>{
  const room=building(home)!;
  const ys:number[]=[];for(let y=wingBases[home]??2;y+3<room.interior.height;y+=5)ys.push(y);for(let y=2;y+3<room.interior.height;y+=1)if(!ys.includes(y))ys.push(y);
  for(const y of ys)for(let x=2;x+2<room.interior.width;x+=3){
   const candidate={id:'candidate',kind:'bed',name:'bed',x,y,w:2,h:3};
   if(props.some(p=>overlap(candidate,p)))continue;
   const foot=bedFoot(candidate),updated=[...props,candidate];
   if(isOpen(home,foot.x,foot.y,updated)&&findPath(home,room.interior.spawn,foot,updated).length)return{x,y};
  }
  return undefined;
 };
 // Repair generated beds from older saves that landed outside the interior
 // or with a blocked foot, keeping the resident and their reservation.
 for(const home of Object.keys(wingBases)){
  const props=state.furniture[home]||[],room=building(home)!;
  for(const bed of props.filter(p=>p.id.startsWith(home+':expansion-bed-'))){
   const foot=bedFoot(bed);
   if(bed.x>=0&&bed.y>=0&&bed.x+2<=room.interior.width&&bed.y+3<=room.interior.height&&isOpen(home,foot.x,foot.y,props)&&findPath(home,room.interior.spawn,foot,props).length)continue;
   const spot=bedSpot(home,props.filter(p=>p!==bed));
   if(spot){bed.x=spot.x;bed.y=spot.y;invalidateSolidIndex(props);const owner=bed.bedReservedFor?state.npcs[bed.bedReservedFor]:undefined;if(owner&&owner.zone===home&&!isOpen(home,owner.x,owner.y,props)){owner.x=bed.x;owner.y=bed.y+3.5;}}
  }
 }
 const add=(id:string,job:string,home:string,index:number,gang?:'malwa'|'sarafa')=>{
  if(state.npcs[id])return;
  const room=building(home)!, props=state.furniture[home]||=[];
  // Reuse a spare canonical bed (e.g. the Mayor bedroom bed) instead of
  // adding a duplicate expansion bed beside it.
  const claimed=new Set(Object.values(state.npcs).filter(a=>a.home===home).map(a=>a.sleepBedId));
  // Apartment quarters already reserve this resident's own flat bed.
  const spare=props.find(prop=>prop.kind==='bed'&&prop.bedReservedFor===id)
    ||props.find(prop=>prop.kind==='bed'&&!prop.bedReservedFor&&!claimed.has(prop.id)
    &&isOpen(home,bedFoot(prop).x,bedFoot(prop).y,props)&&findPath(home,room.interior.spawn,bedFoot(prop),props).length);
  let bed:Prop;
  if(spare){if(!spare.bedReservedFor)spare.bedReservedFor=id;bed=spare;}
  else{
   const spot=bedSpot(home,props)??{x:2+(index%6)*3,y:wingBases[home]+Math.floor(index/6)*5};
   bed={id:`${home}:expansion-bed-${id}`,kind:'bed',name:`${realNameFor(id,index%2?'female':'male')} bed`,x:spot.x,y:spot.y,w:2,h:3,bedReservedFor:id};
   props.push(bed);
  }
  const actor:Actor={id,name:realNameFor(id,index%2?'female':'male'),gender:index%2?'female':'male',job,home,workplace:job==='Police officer'?'police':job==='Paramedic'?'hospital':job==='Food delivery rider'?'cafe':gang?home:'',zone:home,x:bed.x,y:bed.y+3.5,sleepBedId:bed.id,color:0x668da5,skin:0xcb946d,hair:0x252129,facing:'down',activity:'Getting ready at home',cash:1000,bank:3000,needs:freshNeeds(),inventory:{groceries:5},relationships:{},contacts:[],wanted:0,jailUntil:0,hospitalUntil:0,salary:1330,lastPaidDay:-1};
  if(gang){actor.gang=gang;actor.gangResident={gang,duty:'enforcer'};actor.workplace=home;}
  state.npcs[id]=actor;
 };
 // Older saves gave the Mayor a second, expansion bed in the living hall
 // (the elections system already assigns mayor_house:bed1) and labelled
 // expansion beds with raw resident ids. Drop the unused duplicate and
 // humanise the labels; custom furniture is untouched.
 for(const [home,props] of Object.entries(state.furniture)){
  for(const prop of [...props]){
   if(!prop.id.startsWith(`${home}:expansion-bed-`))continue;
   const ownerId=prop.id.slice(home.length+15),owner=state.npcs[ownerId];
   if(owner&&owner.home===home&&owner.sleepBedId&&owner.sleepBedId!==prop.id
     &&props.some(other=>other.id===owner.sleepBedId&&other.kind==='bed')){
    props.splice(props.indexOf(prop),1);continue;
   }
   if(prop.name===`${ownerId} reserved bed`)
    prop.name=`${owner?.name||realNameFor(ownerId,owner?.gender)} bed`;
  }
 }
 for(let i=0;i<10;i++)add(`delivery_rider_${i+1}`,'Food delivery rider','home_market',i);
 let civicIdx=20;for(const [id,job,home,workplace,salary] of [['civic_mayor','Mayor','mayor_house','community_aid',2000],['civic_safai_1','Safai Karmachari','home_market','cleaner',1000],['civic_safai_2','Safai Karmachari','home_craft','cleaner',1000],['civic_road_1','Road Repair Worker','home_craft','road_depot',1050],['civic_road_2','Road Repair Worker','home_market','road_depot',1050],['civic_bijli_1','Bijli Lineman','home_medical','utility',1150],['civic_clerk_1','Bill Clerk','home_market','utility',1050]] as const){add(id,job,home,civicIdx++);const a=state.npcs[id];if(a){a.workplace=workplace;a.salary=salary;}}
 // Mandir pujari: a real resident who lives at Community Aid Bhavan
 // (dormitory bed reserved by ensureAidHousing below), does aarti duty
 // at Shri Ganesh Mandir and is paid from the aid fund.
 if(!state.npcs.civic_pujari){
  const spawn=building('community_aid')!.interior.spawn;
  state.npcs.civic_pujari={id:'civic_pujari',name:'Pandit Ramesh Shastri',age:52,gender:'male',job:'Mandir Pujari',home:'community_aid',workplace:'mandir',zone:'community_aid',x:spawn.x,y:spawn.y,color:0xf59e0b,skin:0xb97a56,hair:0x3a3a3a,facing:'down',activity:'Resting at Community Aid Bhavan',cash:1000,bank:3000,needs:freshNeeds(),inventory:{groceries:5},relationships:{},contacts:[],wanted:0,jailUntil:0,hospitalUntil:0,salary:1000,shift:[360,1320],workdays:7,lastPaidDay:-1,faithPlace:'mandir'};
 }
 // Masjid imam: Muslim resident, lives at Community Aid, namaz duty at Jama Masjid.
 if(!state.npcs.civic_imam){
  const spawn=building('community_aid')!.interior.spawn;
  state.npcs.civic_imam={id:'civic_imam',name:'Maulana Abdul Rahman',age:48,gender:'male',job:'Masjid Imam',home:'community_aid',workplace:'masjid',zone:'community_aid',x:spawn.x+1,y:spawn.y,color:0x047857,skin:0xa8744c,hair:0x222222,facing:'down',activity:'Resting at Community Aid Bhavan',cash:1000,bank:3000,needs:freshNeeds(),inventory:{groceries:5},relationships:{},contacts:[],wanted:0,jailUntil:0,hospitalUntil:0,salary:1000,shift:[360,1320],workdays:7,lastPaidDay:-1,faithPlace:'masjid'};
 }
 const imam=state.npcs.civic_imam;
 if(imam){imam.job='Masjid Imam';imam.home='community_aid';imam.workplace='masjid';imam.salary=1000;imam.shift=[360,1320];imam.workdays=7;imam.faithPlace='masjid';}
 const pujari=state.npcs.civic_pujari;
 if(pujari){pujari.job='Mandir Pujari';pujari.home='community_aid';pujari.workplace='mandir';pujari.salary=1000;pujari.shift=[360,1320];pujari.faithPlace='mandir';pujari.workdays=7;givePujariOutfit(pujari);}
  for(let i=0;i<11;i++)add(`police_officer_${i+1}`,'Police officer','home_police',i);
 for(let i=0;i<10;i++)add(`paramedic_${i+1}`,'Paramedic','home_medical',i);
 
 for(let i=0;i<2;i++)add(`freelancer_${i+1}`,'Unemployed','home_craft',i);
 for(const room of TOWN.buildings.filter(b=>b.kind==='home'||b.id==='playerhome'||b.kind==='mayor_house')){
  const props=state.furniture[room.id]||=[];
  // Repair only generated equipment from the first migration; player decorations stay intact.
  if((state.lifeExpansionVersion||0)<3)for(const prop of [...props]){
   const blocksBed=props.some(other=>other.kind==='bed'&&(()=>{const f=bedFoot(other);return f.x>=prop.x-.3&&f.x<prop.x+(prop.w||1)-.1&&f.y>=prop.y-.3&&f.y<prop.y+(prop.h||1)-.1;})());
   if(!(prop.id===`${room.id}:television`||prop.id.startsWith(`${room.id}:freelance-`))||!(blocksBed||props.some(other=>other!==prop&&overlap(prop,other))))continue;
   const index=props.indexOf(prop);props.splice(index,1);
   if(!placeEquipment(state,room.id,prop))props.splice(index,0,prop);
  }
  const unemployed=Object.values(state.npcs).filter(a=>a.home===room.id&&a.job==='Unemployed');
  if(!isApartmentBuilding(room.id))unemployed.forEach(a=>{const id=`${room.id}:freelance-${a.id}`;if(!props.some(p=>p.id===id))placeEquipment(state,room.id,{id,kind:'desk',name:'Freelance laptop',x:0,y:0,w:2,h:1});});
  // TV in front of the sofa (never beside it) plus dining/reading
  // chairs, bookshelf and bedside table for older saves.
  ensureHomeLiving(state,room.id,room.interior.width,room.interior.height);
 }
 for(const actor of Object.values(state.npcs)){
  actor.role??=roleFor(actor);
  if(first){const uniform=uniformForRole(actor.role);if(uniform)actor.inventory[clothingKey(uniform.id)]=Math.max(1,actor.inventory[clothingKey(uniform.id)]||0);
   if(actor.gangResident){actor.inventory.pistol=1;actor.inventory.ammo=12;}}
  if(actor.job==='Food delivery rider')ensureCompanyVehicle(state,actor);
  syncWorkOutfit(actor,state.minutes);
 }
 for(const [kind,count,base] of [['police',6,'policecar'],['ambulance',3,'ambulance']] as const){
  for(let i=0;i<count;i++){const id=i?`${base}${i+1}`:base;if(!state.vehicles.some(v=>v.id===id)){const bay=kind==='police'?POLICE_PARKING_BAYS[i]:SERVICE_HOME_BAYS.hospital[i];state.vehicles.push({id,kind,name:kind==='police'?'Police response car':'Ambulance',x:bay.x,y:bay.y,zone:'town',color:0xe3e9ef,facing:bay.facing,fuel:100,health:100});}}
 }
 // Spread the patrol fleet into its marked bays. Old saves spawned the cars
 // 2 tiles apart in a row south of the station, so they sat on top of each
 // other. Only idle cars still near the station are moved; a car out on a
 // call or parked elsewhere in town keeps its place.
 {
  const door=building('police')!.door;
  const fleet=state.vehicles.filter(v=>v.kind==='police'&&v.zone==='town'&&!v.driver&&Math.hypot(v.x-door.x,v.y-door.y)<20)
   .sort((a,b)=>a.id.localeCompare(b.id,undefined,{numeric:true}));
  const taken=new Set<string>();
  for(const car of fleet){
   const own=POLICE_PARKING_BAYS.findIndex(bay=>Math.hypot(car.x-bay.x,car.y-bay.y)<.6);
   if(own>=0&&!taken.has(String(own))){taken.add(String(own));car.facing=POLICE_PARKING_BAYS[own].facing;continue;}
   const free=POLICE_PARKING_BAYS.findIndex((bay,i)=>!taken.has(String(i))&&!fleet.some(other=>other!==car&&Math.hypot(other.x-bay.x,other.y-bay.y)<.6));
   if(free<0)continue;
   taken.add(String(free));
   car.x=POLICE_PARKING_BAYS[free].x;car.y=POLICE_PARKING_BAYS[free].y;car.facing=POLICE_PARKING_BAYS[free].facing;
   delete car.parking;delete car.parkingTarget;
  }
 }
 // Every unemployed resident (and the pujari) lives at Community Aid
 // Bhavan with a reserved dormitory bed; employed residents who were
 // living there move back out to a house/apartment bed.
 ensureAidHousing(state);
 ensureFreelanceDesks(state);
 // Real names for everyone: renames generic/numbered NPCs in old saves
 // (ids/relationships untouched) and rewrites quoted old names in text.
 ensureRealNames(state);
 ensureMuslimResidents(state);
 state.lifeExpansionVersion=3;
}
/**
 * A resident's generated freelance laptop belongs in the home they
 * actually live in. Desks are first placed per house, then aid housing
 * moves unemployed residents into Community Aid Bhavan and elections can
 * move a resident back out (freelancer_1 becomes Opposition Leader), so
 * this runs after both: unemployed residents get a desk at the bhavan,
 * and a desk left behind in a previous home follows its owner. A salaried
 * resident keeps their laptop at home; only freelance earning is gated
 * on being unemployed.
 */
export function ensureFreelanceDesks(state:WorldState):void {
 // One pass over furniture to find each generated desk's current home;
 // this also runs from the economy tick when job changes move residents.
 const deskHomes=new Map<string,string[]>();
 for(const [home,props] of Object.entries(state.furniture))
  for(const prop of props){
   const marker=`${home}:freelance-`;
   if(prop.id.startsWith(marker)){
    const owner=prop.id.slice(marker.length),homes=deskHomes.get(owner);
    if(homes)homes.push(home);else deskHomes.set(owner,[home]);
   }
  }
 for(const actor of Object.values(state.npcs)){
  if(actor.gangResident)continue;
  if(actor.job!=='Unemployed'&&!deskHomes.has(actor.id))continue;
  // Remove only the stale desks the index actually found, instead of
  // scanning every home's furniture for every resident on every call.
  for(const home of deskHomes.get(actor.id)||[]){
   if(home===actor.home)continue;
   const props=state.furniture[home],stale=props.findIndex(p=>p.id===`${home}:freelance-${actor.id}`);
   if(stale>=0)props.splice(stale,1);
  }
  const kind=building(actor.home)?.kind,props=state.furniture[actor.home];
  if(!props||!kind||!['home','playerhome','mayor_house','aid'].includes(kind))continue;
  const id=`${actor.home}:freelance-${actor.id}`;
  if(!props.some(p=>p.id===id))placeEquipment(state,actor.home,{id,kind:'desk',name:'Freelance laptop',x:0,y:0,w:2,h:1});
 }
}
export function npcCareerTick(state:WorldState,a:Actor,gm:number,productive:boolean,pay:Pay):void {
 if(a.gangResident||a.job==='Unemployed'||a.job==='School student'||a.job==='College student'||gm<=0)return;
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
 r.scheduledMinutes=(r.scheduledMinutes||0)+minutes;
 // Attendance is recorded below only when the resident is actually at
 // work; merely being inside shift hours (away from the laptop, travelling,
 // on a break) must not create a zero-minute attendance record.
 if(r.attendance>0)a.npcWork={day,minutes:Math.round(r.attendance)};else delete a.npcWork;
 const leave=leaveOnDay(a,day);
 if(leave){r.excused=true;r.excusedMinutes=shift.end-shift.start;r.reviewEligible=false;if(leave.paid&&leave.paidAt===undefined){leave.paidAt=now;a.lastPaidDay=day;credit(a.salary||r.dailyRate,leave.kind==='sick'?'Paid sick leave':'Paid holiday');}review();return;}
 if(onWorkBreak(a,now)){r.excused=true;r.excusedMinutes=Math.min(shift.end-shift.start,(r.excusedMinutes||0)+minutes);review();return;}
 if(a.hospitalUntil>now){r.excused=true;r.excusedMinutes=(r.excusedMinutes||0)+minutes;review();return;}
 if(a.jailUntil>now||a.needs.health<15){review();return;}
 const attending=a.zone===a.workplace||productive;
 const uniform=uniformForRole(a.role),wearing=syncWorkOutfit(a,Math.min(now,shift.end-1e-7));
 if(attending){r.attendance+=minutes;if(wearing||!uniform)r.uniformMinutes+=minutes;else{r.missingUniform+=minutes;if(r.missingUniform>=15&&!r.uniformFined){r.uniformFined=true;fine(60,'NPC uniform fine');}}}
 if(productive&&r.tasks<6){r.productiveMinutes+=minutes;while(r.productiveMinutes>=12&&r.tasks<6){r.productiveMinutes-=12;r.tasks++;r.pendingPay=(r.pendingPay||0)+workUnitPay(r.dailyRate,r.tasks);}}
 if(r.attendance>0)a.npcWork={day,minutes:Math.round(r.attendance)};else delete a.npcWork;
 if(r.attendance>=120&&a.lastPaidDay!==day){a.lastPaidDay=day;credit(a.salary||r.dailyRate,'Daily wages');r.pendingPay=0;}
 review();
}
/** Release a home-activity reservation and its seat, if any. */
export function clearHomeActivity(a:Actor):void {
 if(a.homeActivity){delete a.homeActivity.until;delete a.homeActivity.seat;delete a.homeActivity.spotId;delete a.homeActivity.spotKind;delete a.homeActivity.televisionId;delete a.homeActivity.seatPropId;delete a.homeActivity.seated;delete a.homeActivity.activity;}
 if(a.seatedAt?.zone===a.home)delete a.seatedAt;
}
/** True while a reserved home session (TV/PC/book/...) is still running. */
export function homeActivityActive(state:WorldState,a:Actor):boolean {
 return !!(a.homeActivity?.spotId&&a.homeActivity.seat&&(a.homeActivity.until||0)>state.minutes&&a.zone===a.home);
}
export function homeActivityThink(state:WorldState,a:Actor,goal:(a:Actor,z:string,p:Point,activity:string)=>void,duty:boolean):boolean {
 const now=state.minutes,day=Math.floor(now/1440),minute=((now%1440)+1440)%1440;
 if(a.job==='Unemployed'&&a.freelance?.day!==day)a.freelance={day,tasks:0,progress:0};
 if(a.homeActivity?.day!==day)a.homeActivity={day,watched:0};
 const clear=()=>clearHomeActivity(a);
 if(duty||npcRestWindow(a,now)||npcNeedsRecovery(a)||residentAssigned(state,a.id)||a.needs.energy<30||a.needs.hunger<25||a.needs.water<25){clear();delete a.homeDeskId;return false;}
 const props=state.furniture[a.home]||[];
 // Unemployed aid residents spend an hour most mornings at the job help
 // desk looking for work before freelancing at their dorm laptop.
 if(a.job==='Unemployed'&&a.home==='community_aid'&&minute>=600&&minute<660
   &&([...a.id].reduce((n,c)=>n+c.charCodeAt(0),0)+day)%2===0){
  const desk=props.find(p=>p.id==='community_aid:job-desk');
  if(desk){goal(a,a.home,standAt(a.home,{x:desk.x+.5,y:desk.y+1.5},props),'Looking for work at job help desk');return true;}
 }
 if(a.job==='Unemployed'&&a.freelance!.tasks<4&&minute>=540&&minute<1260){
  const desk=homeDesk(state,a);
  if(!desk)return false;
  a.freelance!.deskId=desk.id;goal(a,a.home,standAt(a.home,{x:desk.x+.5,y:desk.y+1.5},props),'Freelancing at home laptop');return true;
 }
 // Distributed home life: sofa/TV, PC desk, reading chair, kitchen
 // counter, dining chairs and plants, reserved per resident so
 // housemates never stack on one "relaxing" spot. Claim the time when
 // already home, in the evening, or on a deterministic home block;
 // otherwise town/social routines still get their turn.
 const homeBlock=[...a.id].reduce((n,c)=>n+c.charCodeAt(0),0)%3===Math.floor(now/180)%3;
 if(a.zone!==a.home&&minute<1020&&!homeBlock)return false;
 // Stagger relax start times: residents heading home to relax set off in
 // a per-resident phase window instead of all moving on the same tick.
 // (Residents already home claim their reserved spot immediately.)
 if(a.zone!==a.home&&!(a.homeActivity!.spotId&&(a.homeActivity!.until||0)>now)){
  const phase=[...a.id].reduce((n,c)=>n+c.charCodeAt(0),0)%24;
  if(((Math.floor(now)+phase)%24)>=18)return false;
 }
 const allSpots=homeActivitySpots(a.home,props);
 // A running session keeps its exact reserved spot until it ends, even
 // past the daily TV cap: re-choosing here made residents stand up and
 // shuffle between sofa cushions mid-programme.
 const current=a.homeActivity!.spotId&&(a.homeActivity!.until||0)>now?allSpots.find(spot=>spot.id===a.homeActivity!.spotId):undefined;
 const spots=allSpots.filter(spot=>spot.kind!=='tv'||a.homeActivity!.watched<150);
 if(!current&&!spots.length)return false;
 const spot=current||chooseHomeSpot(state,a,spots);
 if(!spot){clear();return false;}
 if(!current){
  a.homeActivity!.spotId=spot.id;a.homeActivity!.spotKind=spot.kind;a.homeActivity!.seat={...spot.point};
  a.homeActivity!.facing=spot.facing;a.homeActivity!.sessionMinutes=0;
  a.homeActivity!.seatPropId=spot.seatPropId;a.homeActivity!.seated=spot.seated;a.homeActivity!.activity=spot.activity;
  a.homeActivity!.until=now+50+([...a.id].reduce((n,c)=>n+c.charCodeAt(0),0)%40);
  if(spot.kind==='tv')a.homeActivity!.televisionId=spot.propId;else delete a.homeActivity!.televisionId;
 }
 // Already settled on the reserved seat: stay put. Re-issuing the goal
 // pathfound to the open tile beside the sofa, then the tick snapped
 // the resident back onto the cushion — the stand/sit glitch loop.
 if(a.zone===a.home&&a.activity===spot.activity&&Math.hypot(a.x-spot.point.x,a.y-spot.point.y)<0.8)return true;
 goal(a,a.home,spot.point,spot.activity);return true;
}
export function homeActivityTick(state:WorldState,a:Actor,gm:number,pay:Pay):void {
 // Nothing to advance or clear for residents not freelancing, doing a
 // home activity, or holding a home desk/seat. This runs for every NPC
 // every step, and the blocked check below scans incidents/rosters.
 if(a.activity!=='Freelancing at home laptop'&&!HOME_ACTIVITY_LABELS.test(a.activity)
   &&!a.homeActivity?.seat&&!a.homeActivity?.until&&!a.homeDeskId)return;
 const blocked=a.zone!==a.home||a.vehicle||npcNeedsRecovery(a)||residentAssigned(state,a.id)||!!shiftAt(a,state.minutes)||npcRestWindow(a,state.minutes);
 if(blocked){clearHomeActivity(a);if(!(a.role==='coder'&&a.zone===a.home&&/laptop|Coding/.test(a.activity)))delete a.homeDeskId;return;}
 if(a.target)return;
 const minute=((state.minutes%1440)+1440)%1440,props=state.furniture[a.home]||[];
 if(a.activity==='Freelancing at home laptop'&&a.freelance&&a.freelance.day===Math.floor(state.minutes/1440)&&a.freelance.tasks<4&&minute>=540&&minute<1260){
  const desk=homeDesk(state,a);if(!desk||desk.id!==a.freelance.deskId||Math.hypot(a.x-desk.x,a.y-desk.y)>3||!lineOfSight(a.home,a,{x:desk.x+.5,y:desk.y+1.5},props))return;
  a.facing='up';a.freelance.progress+=gm;
  while(a.freelance.progress>=30&&a.freelance.tasks<4){a.freelance.progress-=30;a.freelance.tasks++;const earned=a.earnedIncome||0;pay(a,50,'Completed home freelance task','freelance');const entry=state.ledger[state.ledger.length-1];if(entry?.actor===a.id&&entry.amount===50)entry.incomeKind='freelance';if((a.earnedIncome||0)===earned)a.earnedIncome=earned+50;}
  return;
 }
 const activity=a.homeActivity;
 // Legacy saves: "Watching television" with a TV id but no seat spot.
 if(a.activity==='Watching television'&&activity?.televisionId&&!activity.seat){
  const tv=props.find(p=>p.id===activity.televisionId&&p.kind==='television');
  if(tv&&Math.hypot(a.x-tv.x,a.y-tv.y)<=3.5){activity.watched+=gm;activity.sessionMinutes=(activity.sessionMinutes||0)+gm;a.facing='up';}
  return;
 }
 if(!activity?.seat||!HOME_ACTIVITY_LABELS.test(a.activity))return;
 if((activity.until||0)<=state.minutes){clearHomeActivity(a);return;}
 // Arrived beside the furniture: settle onto the exact seat/spot and
 // face the TV, desk, counter or table being used.
 if(Math.hypot(a.x-activity.seat.x,a.y-activity.seat.y)>1.8)return;
 a.x=activity.seat.x;a.y=activity.seat.y;if(activity.facing)a.facing=activity.facing;
 if(activity.seated&&activity.seatPropId&&a.seatedAt?.propId!==activity.seatPropId){
  const slot=Number(/-(\d+)$/.exec(activity.spotId||'')?.[1]||0);
  a.seatedAt={zone:a.home,propId:activity.seatPropId,slot,x:activity.seat.x,y:activity.seat.y,facing:activity.facing||'down',since:state.minutes};
 }
 activity.sessionMinutes=(activity.sessionMinutes||0)+gm;
 const boost=(need:keyof Actor['needs'],amount:number)=>{a.needs[need]=Math.min(100,a.needs[need]+amount*gm);};
 if(activity.spotKind==='tv'){activity.watched+=gm;boost('social',.25);boost('energy',.12);}
 else if(activity.spotKind==='pc'){boost('social',.15);}
 else if(activity.spotKind==='book'){boost('energy',.18);boost('social',.05);}
 else if(activity.spotKind==='kitchen'){boost('water',.5);boost('hunger',.15);}
 else if(activity.spotKind==='dining'){boost('water',.35);boost('social',.2);}
 else if(activity.spotKind==='plant'){boost('energy',.1);boost('social',.08);}
 else if(activity.spotKind==='nap'){boost('energy',.6);}
}

/**
 * Weekend Rajwada Garden hangouts: off-shift residents stroll, sit,
 * chat by the fountain and buy chaat on Sat/Sun daytime. Logic lives
 * in shared/weekend-garden.ts; duty/rest facts are supplied by the sim
 * so they match its exact shift/rest checks.
 */
export function weekendGardenResidentThink(state:WorldState,a:Actor,
 goal:(a:Actor,z:string,p:Point,activity:string)=>void,pay:GardenPay,
 dutySoon:boolean,restSoon:boolean,nextShiftStart?:number):boolean {
 return weekendGardenThink(state,a,goal,pay,{dutySoon,restSoon,nextShiftStart});
}
