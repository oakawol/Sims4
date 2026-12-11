import type { WorldState } from './types';
import { createCommunityAid, canAidSpend, recordAidSpend } from './community-aid';
import { weatherForDay } from './town-life';
export interface Pothole { id:string; x:number; y:number; level:number; bornDay:number }
export interface Roadworks { potholes:Pothole[]; cleanliness:number; lastDay:number; repairedTotal:number; safaiRounds:number }
const SPOTS=[{x:20,y:76},{x:55,y:76},{x:90,y:76},{x:150,y:76},{x:34,y:60},{x:102,y:90},{x:170,y:64},{x:50,y:102},{x:120,y:102},{x:190,y:128}];
export function ensureRoadworks(state:WorldState):Roadworks{
  state.townLife??={};
  const rw:Roadworks=state.townLife.roadworks??={potholes:[{id:'pothole-1',x:55,y:76,level:3,bornDay:0},{id:'pothole-2',x:102,y:90,level:2,bornDay:0}],cleanliness:80,lastDay:Math.floor(state.minutes/1440),repairedTotal:0,safaiRounds:0};
  if(!state.vehicles.some(v=>v.id==='safai-vehicle'))state.vehicles.push({id:'safai-vehicle',kind:'truck',name:'Safai Nagar vehicle',x:33,y:74.9,color:0x2e8b6e,facing:'right',zone:'town',fuel:100,health:100,companyId:'cleaner'});
  return rw;
}
export const potholeSlowdown=(state:WorldState,x:number,y:number)=>{const rw=state.townLife?.roadworks as Roadworks|undefined;if(!rw)return 1;const near=rw.potholes.find(p=>Math.hypot(p.x-x,p.y-y)<1.2);if(!near)return 1;const waterlogged=weatherForDay(Math.floor(state.minutes/1440)).kind==='rain';return Math.max(.35,1-near.level*.07-(waterlogged?.12:0));};
type Hooks={news:(title:string,body:string)=>void};
export function roadworksTick(state:WorldState,hooks:Hooks){
  const rw=ensureRoadworks(state),day=Math.floor(state.minutes/1440),minute=state.minutes%1440;
  // Safai vehicle morning round along the main road, driven by a safai worker.
  const vehicle=state.vehicles.find(v=>v.id==='safai-vehicle')!;
  const driver=minute>=360&&minute<600?Object.values(state.npcs).find(a=>a.job==='Safai Karmachari'):undefined;
  if(minute>=360&&minute<600&&driver&&!driver.jailUntil&&!driver.hospitalUntil){
    const t=(minute-360)/240;vehicle.x=8+t*112;vehicle.y=58;vehicle.facing='right';vehicle.driver=driver.id;
    driver.zone='town';driver.x=vehicle.x;driver.y=vehicle.y;driver.vehicle=vehicle.id;driver.activity='Safai round: cleaning the main road';
  }else if(vehicle.driver){const d=state.npcs[vehicle.driver];if(d&&d.vehicle===vehicle.id){delete d.vehicle;d.activity='Safai round complete';}delete vehicle.driver;vehicle.x=33;vehicle.y=74.9;vehicle.facing='right';}
  if(day<=rw.lastDay)return;
  const days=day-rw.lastDay;rw.lastDay=day;
  for(let i=0;i<days;i++){
    const d=day-days+1+i;
    rw.cleanliness=Math.max(0,rw.cleanliness-(weatherForDay(d).kind==='rain'?16:8));
    // Monsoon: rain waterlogs the roads — existing potholes deepen twice
    // as fast and a fresh one opens the same day (cap 9 vs the dry cap 6),
    // so the road crew visibly falls behind until the rain stops.
    const monsoon=weatherForDay(d).kind==='rain';
    for(const p of rw.potholes)p.level=Math.min(10,p.level+(monsoon?2:1));
    if((monsoon&&rw.potholes.length<9)||(d%3===0&&rw.potholes.length<6)){
      const spot=SPOTS.map((_,i)=>SPOTS[(d*7+i)%SPOTS.length]).find(s=>!rw.potholes.some(p=>p.x===s.x&&p.y===s.y));
      if(spot){rw.potholes.push({id:monsoon?`pothole-monsoon-${d}`:`pothole-${d}`,...spot,level:monsoon?3:2,bornDay:d});
        hooks.news(monsoon?'Monsoon pothole':'Pothole reported',monsoon?`Baarish ke paani se (${spot.x}, ${spot.y}) ke paas naya gaddha khul gaya hai, sadak par paani bhara hai. Road crew Community Aid funds se bharegi.`:`A new pothole opened near (${spot.x}, ${spot.y}). Road crew will repair it from Community Aid funds.`);}}
    // Real civic workers do the work when present at their depot.
    const safai=Object.values(state.npcs).filter(a=>a.job==='Safai Karmachari'&&!a.jailUntil&&!a.hospitalUntil);
    if(safai.length){rw.cleanliness=Math.min(100,rw.cleanliness+25*safai.length);rw.safaiRounds++;}
    const crew=Object.values(state.npcs).filter(a=>a.job==='Road Repair Worker'&&!a.jailUntil&&!a.hospitalUntil);
    const aid=state.communityAid??=createCommunityAid();
    for(const _worker of crew){
      if(monsoon){const overtime=200;aid.balance-=overtime;recordAidSpend(aid,d,overtime);_worker.bank=(_worker.bank||0)+overtime;(aid.ledger??=[]).push({day:d,source:'community-aid',destination:_worker.id,amount:overtime,reason:'Monsoon road-worker overtime'});state.ledger.push({at:state.minutes,actor:_worker.id,amount:overtime,reason:'Monsoon road-worker overtime'});}
      const worst=[...rw.potholes].sort((a,b)=>b.level-a.level)[0];if(!worst)break;
      const cost=150;if(!canAidSpend(aid,d,cost))break;aid.balance-=cost;recordAidSpend(aid,d,cost);(aid.ledger??=[]).push({day:d,source:'community-aid',destination:'road_depot',amount:cost,reason:'Pothole repair'});
      worst.level-=2;rw.repairedTotal++;
      if(worst.level<=0){rw.potholes=rw.potholes.filter(p=>p!==worst);hooks.news('Pothole repaired',`Road crew filled the pothole at (${worst.x}, ${worst.y}) for ₹${cost} from Community Aid.`);}
    }
  }
}
