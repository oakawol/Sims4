import type { Actor, Point, WorldState } from './types';
import { GANGS, type GangId } from './gang-world';
import { ensureGangState, gangNightId } from './gangs';
import { gangExportTarget, GANG_PACKAGE_PRICE } from './gang-economy';
import { building, TOWN } from './world';
import { ensureDogPacks, nearestPack, packCentroid } from './dog-packs';
import { realNameFor } from './resident-names';
import { onShift } from './work';

export interface NightSound { id:string; kind:'bark'|'alarm'; x:number; y:number; zone:string; at:number; dogs?:number; seed?:number }
export interface OutsiderVisit { gang:GangId; night:number; actorId:string; quantity:number; stage:'arriving'|'dealing'|'leaving'|'done'; dealUntil?:number; paid?:number; noticed?:boolean; reserved?:number; spawnedAt?:number }
export interface GangTheft { id:string; gang:GangId; night:number; thiefId:string; buildingId:string; stage:'travel'|'breaking'|'fleeing'|'done'|'aborted'; breakUntil?:number; loot?:number; warned?:boolean }
export interface NightEventsState {
  nextBarkAt?:number; nextWhistleAt?:number; sequence:number;
  sounds:NightSound[]; outsiders:Partial<Record<GangId,OutsiderVisit>>; lastOutsiderNight:Partial<Record<GangId,number>>;
  thefts:GangTheft[]; lastTheftNight:Partial<Record<GangId,number>>; houseCooldown:Record<string,number>;
  log:{at:number;kind:string;text:string}[];
}
export interface NightHooks {
  goal(actor:Actor,zone:string,point:Point,activity:string):void;
  stop(id:string):void;
  say(id:string,text:string):void;
  crime(actor:Actor,kind:string,targetId?:string):boolean;
  heat(gang:GangId,amount:number):void;
  transaction(actor:Actor,amount:number,reason:string):void;
}
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const hash=(s:string)=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;};
export const minuteOfDay=(at:number)=>((at%1440)+1440)%1440;
export const isDeepNight=(at:number)=>{const m=minuteOfDay(at);return m>=1320||m<300;}; // 22:00-05:00
const EDGE:Record<GangId,Point>={malwa:{x:237,y:76},sarafa:{x:87,y:177}};
const OUTSIDER_AT:Record<GangId,number>={malwa:1230,sarafa:1275}; // 20:30 / 21:15
const THEFT_AT:Record<GangId,number>={malwa:90,sarafa:150}; // 01:30 / 02:30

// Migration/normalisation runs once per state object: ensureNightEvents
// is called from every NPC think and every tick, and rescanning all
// residents speech + dog packs each time was pure overhead. A loaded
// save is a new state object, so old-save cleanup still runs on load.
const ensuredNightEvents=new WeakMap<WorldState,NightEventsState>();
export function ensureNightEvents(state:WorldState):NightEventsState{
  const existing=state.nightEvents;
  if(existing&&ensuredNightEvents.get(state)===existing)return existing;
  const s=state.nightEvents??={sequence:0,sounds:[],outsiders:{},lastOutsiderNight:{},thefts:[],lastTheftNight:{},houseCooldown:{},log:[]};
  s.sounds=(s.sounds??[]).filter(sound=>(sound.kind as string)!=='whistle'); // purane save ki seeti awaaz bhi band
  delete s.nextWhistleAt; // seeti bubble bhi poora band — patrol sirf dikhegi, bolegi nahi
  for(const a of Object.values(state.npcs))if(a.speech&&/seeti/i.test(a.speech.text))a.speech=undefined;
  s.outsiders??={};s.lastOutsiderNight??={};s.thefts??=[];s.lastTheftNight??={};s.houseCooldown??={};s.log??=[];s.sequence??=0;
  state.animals??=[];
  ensureDogPacks(state.animals); // har mohalle me 2-3 kutton ka jhund, bubble band
  ensuredNightEvents.set(state,s);
  return s;
}
/** Awaaz kitni tez sunegi: pehle 34 tile ke paar bilkul band thi aur
 *  14 tile par bhi na ke barabar — isliye live me kuch suna hi nahi. */
export function nightSoundVolume(kind:NightSound['kind'],distance:number,indoors=false):number{
  // Kutta sirf paas ho tabhi sunega (30 tile); door ka bhonkna spam nahi.
  // Alarm ghanti door tak jaati hai, woh alag baat hai.
  const radius=kind==='bark'?(indoors?22:30):(indoors?48:62);
  if(distance>radius)return 0;
  return Math.max(.06,(1-distance/radius)**.9)*(indoors?.55:1);
}

/**
 * Raat ki asal zindagi: kutte bhonkte hain, police patrol chup-chaap dikhti hai (seeti bubble/awaaz dono band),
 * gang wale gharon me chori karte hain, aur bahar wala aadmi roz dono
 * gang base par aakar packet kharid kar sheher se nikal jata hai.
 * Pehle ye sab sirf kagaz par tha (nightAmbience pure function, export
 * bina dikhe dawn settlement me) — isliye raat ko kuch dikhta nahi tha.
 */
export class NightEventsService{
  constructor(private state:WorldState,private hooks:NightHooks){ensureNightEvents(state);}
  private log(kind:string,text:string){const s=ensureNightEvents(this.state);s.log.push({at:this.state.minutes,kind,text});if(s.log.length>40)s.log.splice(0,s.log.length-40);}
  private sound(kind:NightSound['kind'],p:Point,zone='town',extra:{dogs?:number;seed?:number}={}){
    const s=ensureNightEvents(this.state);
    s.sounds.push({id:`night-${++s.sequence}`,kind,x:p.x,y:p.y,zone,at:this.state.minutes,...extra});
    if(s.sounds.length>24)s.sounds.splice(0,s.sounds.length-24);
  }
  /** Poora jhund ek saath bhonkta hai — koi "Bhow" bubble nahi, sirf
   *  asli woof-woof awaaz, aur woh bhi sirf paas wale ko sunegi. */
  bark(near?:Point,reason='stranger'):boolean{
    const target=near||this.listener()||GANGS.sarafa.entrance;
    const pack=nearestPack(this.state.animals,target);
    if(!pack.length)return false;
    for(const dog of pack){
      dog.activity='Barking at a '+reason+' with the pack';
      dog.speech=undefined;
      dog.facing=target.x<dog.x?'left':'right';
    }
    this.sound('bark',packCentroid(pack),'town',{dogs:pack.length,seed:hash(pack[0].id+Math.floor(this.state.minutes))});
    this.log('bark',`${pack.map(d=>d.name).join(', ')} barked at a ${reason}`);
    return true;
  }
  /** Online player jahan hai — awaaz wahi ke aas-paas honi chahiye,
   *  sheher ke dusre kone me bhonkna player ko kabhi sunta hi nahi tha. */
  private listener():Point|undefined{
    const player=Object.values(this.state.players).find(p=>p.online);
    if(!player)return undefined;
    return player.zone==='town'?player:(building(player.zone)?.door||player);
  }
  private ambience(){
    const s=ensureNightEvents(this.state),at=this.state.minutes;
    if(!isDeepNight(at)){s.nextBarkAt=undefined;return;}
    // Raat shuru hote hi pehla bhonkna jaldi — player ko pata chale.
    s.nextBarkAt??=at+1;
    const ear=this.listener();
    if(at>=s.nextBarkAt){
      const hot=[...Object.values(this.state.npcs).filter(a=>a.zone==='town'&&(a.gangResident||a.job==='Police officer'||a.job==='Out-of-town buyer'))]
        .sort((a,b)=>hash(a.id+Math.floor(at/30))-hash(b.id+Math.floor(at/30)))[0];
      // Player ke paas koi garam halchal ho to wahi wajah, warna player ke
      // mohalle wala kutta bhonkega taaki awaaz/bubble dikhe-sune.
      const hotNearEar=hot&&ear&&dist(hot,ear)<=24;
      const target=hotNearEar?hot:(ear||hot);
      // Player online ho to bhonkna sirf uske paas wale jhund ka — door
      // ke mohalle ka shor player tak spam bankar nahi aayega.
      const pack=target?nearestPack(this.state.animals,target):[];
      if(ear&&(!pack.length||dist(packCentroid(pack),ear)>28)){
        s.nextBarkAt=at+6; // player jhund ke paas aaye tab phir dekhenge
      }else{
        this.bark(target,hotNearEar?(hot!.job==='Police officer'?'police patrol':hot!.job==='Out-of-town buyer'?'stranger':'gang member'):'night passer-by');
        s.nextBarkAt=at+14+(hash('barkgap'+Math.floor(at))%10); // 14-23 min, chorus spam nahi
      }
    }
  }
  // ---- Bahar wala aadmi (unknown outsider) ----
  private spawnOutsider(gang:GangId,night:number){
    const s=ensureNightEvents(this.state),faction=ensureGangState(this.state).factions[gang];
    const quantity=gangExportTarget(gang,night,faction.stock,(faction as any).aiExportTarget);
    const id=`outsider-${gang}-${night}`;
    if(!this.state.npcs[id]){
      const edge=EDGE[gang];
      this.state.npcs[id]={id,name:realNameFor(id,'male',new Set(Object.values(this.state.npcs).map(a=>a.name))),gender:'male',job:'Out-of-town buyer',home:'town',workplace:'',zone:'town',
        x:edge.x,y:edge.y,color:0x374151,skin:0xc58d69,hair:0x1f2937,facing:'left',
        activity:'Out-of-town visitor · arrived from out of town',cash:quantity*GANG_PACKAGE_PRICE+2000,bank:0,
        needs:{hunger:80,water:80,energy:85,hygiene:80,health:100,social:50},inventory:{},relationships:{},contacts:[],
        wanted:0,jailUntil:0,hospitalUntil:0,nightVisitor:{gang,night}};
    }
    // Reserve tonight's export packets up front so street sellers cannot
    // drain the stock below the outsider's order before he arrives.
    const reserved=Math.max(0,Math.min(quantity,faction.stock));faction.stock-=reserved;
    // Do not reset lastExport here: the gang app then showed "export 0"
    // every evening/night until dawn settlement, even after a normal
    // export the night before. The deal (or dawn settlement) updates it.
    s.outsiders[gang]={gang,night,actorId:id,quantity,stage:'arriving',reserved,spawnedAt:this.state.minutes};
    s.lastOutsiderNight[gang]=night;
    this.bark(GANGS[gang].entrance,'stranger');
    this.log('outsider',`${this.state.npcs[id].name} arrived in town for ${GANGS[gang].name} (${quantity} packets)`);
  }
  private outsiderTick(){
    const s=ensureNightEvents(this.state),at=this.state.minutes,m=minuteOfDay(at),night=gangNightId(at);
    for(const gang of ['malwa','sarafa'] as GangId[]){
      let visit=s.outsiders[gang];
      const due=m>=OUTSIDER_AT[gang]||m<360;
      if(due&&s.lastOutsiderNight[gang]!==night&&(!visit||visit.stage==='done'))this.spawnOutsider(gang,night);
      visit=s.outsiders[gang];if(!visit||visit.stage==='done')continue;
      const actor=this.state.npcs[visit.actorId];
      if(!actor){visit.stage='done';continue;}
      const entrance=GANGS[gang].entrance;
      if(visit.stage==='arriving'){
        actor.activity=`Out-of-town visitor · going to ${GANGS[gang].name} base`;
        // Stuck en route (blocked path) for 90+ game-minutes: he finds the
        // base anyway instead of the whole export silently never happening.
        if(at-(visit.spawnedAt??at)>90&&!(actor.zone==='town'&&dist(actor,entrance)<=2.6)){
          actor.zone='town';actor.x=entrance.x+1.2;actor.y=entrance.y+1.2;this.hooks.stop(actor.id);
        }
        if(actor.zone==='town'&&dist(actor,entrance)<=2.6){
          visit.stage='dealing';visit.dealUntil=at+8;
          actor.activity=`Out-of-town visitor · buying ${visit.quantity} packets`;
          const leader=this.state.npcs[GANGS[gang].leaderId];
          if(leader)leader.speech={text:'Sauda pakka. Packet gin lo.',until:at+4};
          this.bark(entrance,'stranger');
        }
      }else if(visit.stage==='dealing'&&at>=(visit.dealUntil??0)){
        const faction=ensureGangState(this.state).factions[gang];
        const reserved=visit.reserved??0;
        const sold=Math.max(0,Math.min(visit.quantity,reserved+faction.stock));
        faction.stock-=Math.max(0,sold-reserved);faction.stock+=Math.max(0,reserved-sold);visit.reserved=0;
        visit.paid=sold*GANG_PACKAGE_PRICE;visit.quantity=sold;
        faction.budget+=visit.paid;faction.lastExport=sold;(faction as any).lastExportNight=visit.night;
        actor.cash=Math.max(0,actor.cash-visit.paid);actor.inventory.gang_drugs=(actor.inventory.gang_drugs||0)+sold;
        // Sauda hote hi heat badhti hai; police paas ho to aur zyada.
        const officerNear=Object.values(this.state.npcs).some(a=>a.job==='Police officer'&&a.zone==='town'&&dist(a,entrance)<18);
        visit.noticed=officerNear;
        this.hooks.heat(gang,officerNear?10:5);
        const leader=this.state.npcs[GANGS[gang].leaderId];
        if(leader)this.hooks.crime(leader,'drug export sale',actor.id);
        actor.activity='Out-of-town visitor · leaving town with the packets';
        visit.stage='leaving';
        this.log('outsider',`Outsider bought ${sold} packets from ${GANGS[gang].name} for ₹${visit.paid}${officerNear?' (police nearby — heat up)':''}`);
      }else if(visit.stage==='leaving'){
        actor.activity='Out-of-town visitor · leaving town with the packets';
        if(at-(visit.spawnedAt??at)>300){delete this.state.npcs[actor.id];this.hooks.stop(actor.id);visit.stage='done';}
        else if(actor.zone==='town'&&dist(actor,EDGE[gang])<=2.5){
          delete this.state.npcs[actor.id];this.hooks.stop(actor.id);visit.stage='done';
          this.log('outsider',`${actor.name} left town (${GANGS[gang].name})`);
        }
      }
      // Subah tak atka rahe to saaf karo, agle din naya aayega.
      if(m>=360&&m<1200&&visit.stage!=='done'){
        if(visit.reserved){
          // The outsider came and the packets were reserved for him:
          // complete the sale as he leaves town instead of silently
          // cancelling the whole night's export because he was stuck,
          // injured or jailed on the way to the base.
          const faction=ensureGangState(this.state).factions[gang];
          const sold=visit.reserved;visit.reserved=0;visit.paid=sold*GANG_PACKAGE_PRICE;visit.quantity=sold;
          faction.budget+=visit.paid;faction.lastExport=sold;(faction as any).lastExportNight=visit.night;
          this.hooks.heat(gang,5);
          this.log('outsider',`Outsider bought ${sold} packets from ${GANGS[gang].name} for ₹${visit.paid} (dawn departure)`);
        }
        delete this.state.npcs[visit.actorId];this.hooks.stop(visit.actorId);visit.stage='done';}
    }
  }
  // ---- Gang ghar-chori ----
  private startTheft(gang:GangId,night:number){
    const s=ensureNightEvents(this.state),at=this.state.minutes;
    // Only an on-duty runner: rest-day crew sleep in their bunks instead
    // of being woken for a theft (roster rest days are real).
    const thief=Object.values(this.state.npcs).find(a=>a.gangResident?.gang===gang&&a.gangResident.duty==='runner'&&onShift(a,at)&&!a.gangMission&&a.jailUntil<=at&&a.hospitalUntil<=at&&a.needs.health>=40&&!s.thefts.some(t=>t.thiefId===a.id&&t.stage!=='done'&&t.stage!=='aborted'));
    if(!thief)return;
    const homes=TOWN.buildings.filter(b=>['home','playerhome'].includes(b.kind)&&(s.houseCooldown[b.id]??-99)<=night-7);
    const scored=homes.map(b=>{
      const residents=[...Object.values(this.state.npcs),...Object.values(this.state.players)].filter(a=>a.home===b.id);
      const wealth=residents.reduce((sum,a)=>sum+a.cash+a.bank,0);
      return {b,residents,wealth,score:wealth/1000+hash(b.id+night)%40};
    }).filter(x=>x.residents.length&&x.wealth>600).sort((a,b)=>b.score-a.score);
    const target=scored[hash('theft'+gang+night)%Math.min(4,scored.length)];
    if(!target)return;
    s.thefts.push({id:`theft-${gang}-${night}`,gang,night,thiefId:thief.id,buildingId:target.b.id,stage:'travel'});
    s.lastTheftNight[gang]=night;s.houseCooldown[target.b.id]=night;
    thief.activity=`Sneaking towards ${target.b.name}`;
    this.log('theft',`${GANGS[gang].name} planned a house theft at ${target.b.name}`);
  }
  private finishTheft(theft:GangTheft){
    const s=ensureNightEvents(this.state),at=this.state.minutes;
    const thief=this.state.npcs[theft.thiefId],place=building(theft.buildingId);if(!thief||!place){theft.stage='aborted';return;}
    const residents=[...Object.values(this.state.npcs),...Object.values(this.state.players)].filter(a=>a.home===theft.buildingId);
    const awake=residents.some(a=>a.zone===theft.buildingId&&a.activity!=='Sleeping'&&a.online!==false);
    let want=Math.round(700+(hash(theft.id)%1600));if(awake)want=Math.round(want*.45);
    let loot=0;
    for(const resident of residents){
      if(loot>=want)break;
      const fromCash=Math.min(resident.cash,want-loot);resident.cash-=fromCash;loot+=fromCash;
      const fromBank=Math.min(resident.bank,want-loot);resident.bank-=fromBank;loot+=fromBank;
      if(fromCash+fromBank>0)this.state.ledger.push({at,actor:resident.id,amount:-(fromCash+fromBank),reason:`Stolen in night theft at ${place.name}`});
      if(this.state.players[resident.id])this.hooks.say(resident.id,`Chori! Raat ko ${place.name} se ₹${fromCash+fromBank} chori ho gaye. Police ko report ho gayi hai.`);
    }
    const faction=ensureGangState(this.state).factions[theft.gang];
    faction.budget+=loot;theft.loot=loot;theft.stage='fleeing';
    thief.activity='Fleeing after the house theft';
    this.hooks.heat(theft.gang,5);
    this.hooks.crime(thief,'burglary at '+place.name);
    this.bark(place.door,'thief');
    this.log('theft',`${thief.name} stole ₹${loot} from ${place.name} for ${GANGS[theft.gang].name}`);
    void s;
  }
  private theftTick(){
    const s=ensureNightEvents(this.state),at=this.state.minutes,m=minuteOfDay(at),night=gangNightId(at);
    for(const gang of ['malwa','sarafa'] as GangId[]){
      // Har raat har ghar nahi: takreeban aadhi raaton ko ek chori per gang.
      const tonight=hash('theftnight'+gang+night)%2===0;
      if(tonight&&m>=THEFT_AT[gang]&&m<360&&s.lastTheftNight[gang]!==night)this.startTheft(gang,night);
    }
    for(const theft of s.thefts){
      if(theft.stage==='done'||theft.stage==='aborted')continue;
      const thief=this.state.npcs[theft.thiefId],place=building(theft.buildingId);
      if(!thief||!place||thief.jailUntil>at||thief.hospitalUntil>at){theft.stage='aborted';continue;}
      if(theft.stage==='travel'){
        thief.activity=`Sneaking towards ${place.name}`;
        if(!theft.warned&&thief.zone==='town'&&dist(thief,place.door)<14){
          theft.warned=true;this.bark(place.door,'stranger');
          for(const p of Object.values(this.state.players))if(p.home===theft.buildingId&&p.online)
            this.hooks.say(p.id,`Kutte bhonk rahe hain ${place.name} ke bahar — koi ajnabi ghoom raha hai. Jaag kar dekho!`);
        }
        if(thief.zone==='town'&&dist(thief,place.door)<=2.2){
          theft.stage='breaking';theft.breakUntil=at+6;thief.activity=`Breaking into ${place.name}`;
          this.sound('alarm',place.door);this.bark(place.door,'thief');
        }
      }else if(theft.stage==='breaking'){
        thief.activity=`Breaking into ${place.name}`;
        const policeNear=Object.values(this.state.npcs).some(a=>a.job==='Police officer'&&a.zone==='town'&&dist(a,place.door)<8&&a.jailUntil<=at);
        const playerAwakeHome=Object.values(this.state.players).some(p=>p.home===theft.buildingId&&p.online&&p.zone===theft.buildingId&&p.activity!=='Sleeping');
        if(policeNear||playerAwakeHome){
          theft.stage='fleeing';thief.activity='Fleeing — alarm raised';
          this.hooks.heat(theft.gang,4);this.hooks.crime(thief,'burglary at '+place.name);
          this.log('theft',`${thief.name} fled from ${place.name} (${policeNear?'police nearby':'resident awake'})`);
        }else if(at>=(theft.breakUntil??0))this.finishTheft(theft);
      }else if(theft.stage==='fleeing'){
        if(thief.zone==='town'&&dist(thief,GANGS[theft.gang].entrance)<=3){theft.stage='done';thief.activity='Back at the gang base';}
      }
      if(m>=360&&m<1200&&theft.stage!=='done'){theft.stage='aborted';}
    }
    s.thefts=s.thefts.filter(t=>(t.stage!=='done'&&t.stage!=='aborted')||t.night>=night-1);
  }
  /** Visitor/thief movement; sim think() me sabse pehle. */
  think(actor:Actor):boolean{
    const s=ensureNightEvents(this.state);
    const visit=Object.values(s.outsiders).find(v=>v&&v.actorId===actor.id&&v.stage!=='done');
    if(visit){
      if(visit.stage==='arriving')this.hooks.goal(actor,'town',GANGS[visit.gang].entrance,`Out-of-town visitor · going to ${GANGS[visit.gang].name} base`);
      else if(visit.stage==='leaving')this.hooks.goal(actor,'town',EDGE[visit.gang],'Out-of-town visitor · leaving town with the packets');
      else {this.hooks.stop(actor.id);actor.activity=`Out-of-town visitor · buying ${visit.quantity} packets`;}
      return true;
    }
    const theft=s.thefts.find(t=>t.thiefId===actor.id&&t.stage!=='done'&&t.stage!=='aborted');
    if(theft){
      const place=building(theft.buildingId);
      if(theft.stage==='travel'&&place)this.hooks.goal(actor,'town',place.door,`Sneaking towards ${place.name}`);
      else if(theft.stage==='fleeing')this.hooks.goal(actor,'town',GANGS[theft.gang].entrance,'Fleeing after the house theft');
      else this.hooks.stop(actor.id);
      return true;
    }
    return false;
  }
  tick(minutes:number){
    if(minutes<=0||this.state.speed<=0)return;
    const s=ensureNightEvents(this.state);
    s.sounds=s.sounds.filter(sound=>this.state.minutes-sound.at<12);
    this.ambience();this.outsiderTick();this.theftTick();
  }
}
