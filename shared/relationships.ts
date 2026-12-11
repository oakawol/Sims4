import type { Actor, Command, DateActivity, InvitationKind, JointAccount, Point, Prop, SocialInvitation, WorldState } from './types';
import { building, TOWN } from './world';
import { assignedBed } from './beds';
import { nightlifeImpaired } from './nightlife';
import { onShift } from './work';
import { createGramPost } from './indoregram';
import { faithPlaceFor } from './prayer';

export const WEDDING_RING_PRICE=2500;
export const WEDDING_VENUES=['rajwada','mandir','masjid'] as const;

const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const kinds:InvitationKind[]=['dating','casual','kiss','makeout','private','date','cohabit','shareFinances','marriage'];
const intimate=(kind:InvitationKind)=>['casual','kiss','makeout','private'].includes(kind);
export const socialNight=(at:number)=>Math.floor((at-720)/1440);
const family=(status?:string)=>/family|sibling|parent|child/i.test(status||'');
/**
 * Family adjacency index, rebuilt at most once per game minute per world.
 * The old BFS rescanned every resident for every node it visited, so one
 * socialEligibility call was O(n^2) and the leisure sweep O(n^3) at 450
 * residents. Entries are indexed both ways, so one-sided family records
 * still count. A family link created mid-minute is picked up next minute.
 */
const familyIndexCache=new WeakMap<WorldState,{minute:number;index:Map<string,Set<string>>}>();
function familyIndex(state:WorldState):Map<string,Set<string>>{
  const minute=Math.floor(state.minutes);
  const cached=familyIndexCache.get(state);
  if(cached&&cached.minute===minute)return cached.index;
  const index=new Map<string,Set<string>>();
  const link=(x:string,y:string)=>{let set=index.get(x);if(!set)index.set(x,set=new Set());set.add(y);};
  for(const actor of [...Object.values(state.players||{}),...Object.values(state.npcs||{})]){
    for(const [otherId,rel] of Object.entries(actor.relationships||{})){
      if(family(rel?.status)){link(actor.id,otherId);link(otherId,actor.id);}
    }
    for(const otherId of [...((actor as any).parentIds||[]),...((actor as any).childrenIds||[])]){link(actor.id,otherId);link(otherId,actor.id);}
  }
  familyIndexCache.set(state,{minute,index});
  return index;
}
const relatives=(state:WorldState,a:Actor,b:Actor)=>{
  if(family(a.relationships[b.id]?.status)||family(b.relationships[a.id]?.status))return true;
  const index=familyIndex(state);
  const seen=new Set([a.id]),pending=[a.id];
  while(pending.length){
    const id=pending.pop()!;
    for(const otherId of index.get(id)||[]){
      if(otherId===b.id)return true;
      if(!seen.has(otherId)){seen.add(otherId);pending.push(otherId);}
    }
  }
  return false;
};
export const canBreakUp=(a:Actor,b:Actor)=>a.marriedTo===b.id||b.marriedTo===a.id||['dating','married'].includes(a.relationships[b.id]?.status||'')||['dating','married'].includes(b.relationships[a.id]?.status||'')||(!!a.householdId&&a.householdId===b.householdId);
const committed=(a:Actor,other:string)=>!!a.marriedTo&&a.marriedTo!==other||Object.entries(a.relationships).some(([id,r])=>id!==other&&['dating','married'].includes(r.status));

/** DilSe Partner stage, or exclusive dating with deep trust + affection. */
export function marriageStageReason(state:WorldState,a:Actor,b:Actor):string{
  if(a.marriedTo===b.id||b.marriedTo===a.id)return 'You are already married to each other.';
  const partner=state.dating?.matches.some(m=>!m.blockedBy&&m.stage==='partner'&&m.participantIds.includes(a.id)&&m.participantIds.includes(b.id));
  if(partner)return '';
  const r=a.relationships[b.id],s=b.relationships[a.id];
  if(r?.status==='dating'&&s?.status==='dating'&&Math.min(r.affection,s.affection)>=75&&Math.min(r.trust,s.trust)>=65)return '';
  return 'Shaadi ke liye DilSe Partner stage, ya dating me affection 75+ aur trust 65+ chahiye.';
}
export const marriageEligibility=(state:WorldState,a:Actor,b:Actor)=>socialEligibility(state,a,b,'marriage');
/** This is also used by the UI; every execution repeats the same checks. */
export function socialEligibility(state:WorldState,a:Actor,b:Actor,kind:InvitationKind,proximity=true,allowTravel=false):{ready:boolean;reason:string}{
  let reason='';
  if(a.id===b.id)reason='Choose another person.';
  else if((a.age??0)<18||(b.age??0)<18||a.ageGroup==='kid'||a.ageGroup==='teen'||b.ageGroup==='kid'||b.ageGroup==='teen')reason='Only adults can accept romantic invitations.';
  else if(a.gender===b.gender)reason='This resident prefers an opposite-gender romantic partner.';
  else if(relatives(state,a,b))reason='Family members cannot be romantic partners.';
  else if(committed(a,b.id)||committed(b,a.id))reason='One of you is already committed to another partner.';
  else if([a,b].some(p=>p.online===false||p.jailUntil>state.minutes||p.hospitalUntil>state.minutes||p.needs.health<30||p.needs.energy<15||/sleeping/i.test(p.activity)||p.urgentNeed||p.taskUntil||onShift(p,state.minutes)||!allowTravel&&(p.vehicle||p.taxiRideId)||state.incidents.some(i=>i.responderId===p.id&&!['resolved','treated','extinguished'].includes(i.status))))reason='One of you is unavailable or has work or urgent needs.';
  else if(proximity&&(a.zone!==b.zone||distance(a,b)>4))reason='Meet in person and move closer.';
  else if(intimate(kind)&&[a,b].some(p=>nightlifeImpaired(p,state.minutes)))reason='Intimacy requires both partners to be sober and capable of consent.';
  else if(kind==='marriage')reason=marriageStageReason(state,a,b);
  else if(['cohabit','shareFinances'].includes(kind)&&!['dating','married'].includes(a.relationships[b.id]?.status||''))reason='Establish an exclusive relationship first.';
  else if(kind==='shareFinances'&&(!a.householdId||a.householdId!==b.householdId))reason='Move in together before agreeing to pool future wages.';
  return {ready:!reason,reason:reason||'Both adults are eligible; explicit acceptance is required.'};
}
/** An accepted activity grants temporary guest entry, never a permanent key. */
export function hasSocialHomeAccess(state:WorldState,actor:Actor,homeId:string):boolean {
  return !!state.dates?.some(date=>date.buildingId===homeId&&date.participantIds.includes(actor.id)&&!['finished','cancelled'].includes(date.phase)&&state.minutes<date.endsAt&&date.participantIds.some(id=>{const host=state.npcs[id]||state.players[id];return !!host&&host.id!==actor.id&&host.home===homeId&&socialEligibility(state,actor,host,date.encounterKind||'date',false).ready;}));
}
interface Hooks { goal:(a:Actor,z:string,p:Point,activity:string)=>void; props:(z:string)=>Prop[]; say:(id:string,text:string)=>void; stop:(id:string)=>void; dine?:(a:Actor)=>void; transaction?:(a:Actor,amount:number,reason:string)=>void }
export class RelationshipsService {
  private lastTick=-1;
  constructor(private state:WorldState,private hooks:Hooks){this.normalize();}
  private actors(){return [...Object.values(this.state.players),...Object.values(this.state.npcs)];}
  private actor(id:string){return this.state.players[id]||this.state.npcs[id];}
  private id(prefix:string){this.state.socialSequence=(this.state.socialSequence||0)+1;return `${prefix}-${this.state.socialSequence}`;}
  normalize(){
    const s=this.state;s.invitations||=[];s.weddings=(s.weddings||[]).slice(-20);s.activeWedding=s.weddings.filter(w=>w.phase!=='finished').at(-1);s.dates||=[];s.households||={};s.jointAccounts||={};s.socialCommandReceipts||=[];
    for(const a of this.actors())if(!Number.isFinite(a.age))a.age=21+Array.from(a.id).reduce((n,c)=>n+c.charCodeAt(0),0)%30;
  }
  private relation(a:Actor,b:Actor){return a.relationships[b.id]||=( {trust:35,affection:5,attraction:15,status:'acquaintance',memories:[]} );}
  propose(from:Actor,to:Actor,kind:InvitationKind,buildingId?:string):string{
    if(kind==='marriage')return this.proposeMarriage(from,to,buildingId);
    const eligibility=socialEligibility(this.state,from,to,kind);if(!eligibility.ready)return eligibility.reason;
    if(!kinds.includes(kind))return 'Choose a supported invitation.';
    if(this.state.invitations!.some(i=>i.status==='pending'&&(i.toId===to.id||i.fromId===from.id&&i.toId===to.id)))return 'There is already a pending invitation.';
    const r=this.relation(to,from), threshold=kind==='dating'||kind==='date'?50:kind==='cohabit'?80:kind==='shareFinances'?70:60;
    if(this.state.npcs[from.id]&&this.state.npcs[to.id]){const own=this.relation(from,to);if(own.trust<threshold||own.affection<(kind==='dating'?25:kind==='cohabit'?65:kind==='shareFinances'?50:40))return `${from.name} is not ready for that mutual agreement.`;}
    if(this.state.npcs[to.id]&&(r.trust<threshold||r.affection<(kind==='dating'?25:kind==='cohabit'?65:kind==='shareFinances'?50:40)))return `${to.name} wants to build more trust and affection first.`;
    const i:SocialInvitation={id:this.id('invitation'),fromId:from.id,toId:to.id,kind,createdAt:this.state.minutes,expiresAt:this.state.minutes+30,night:socialNight(this.state.minutes),status:'pending',...(buildingId?{buildingId}:{})};
    this.state.invitations!.push(i);
    this.hooks.say(to.id,`${from.name} invites you to ${kind==='casual'?'a casual encounter (no relationship commitment)':kind==='dating'?'start an exclusive relationship':kind}. Accept or decline in Relationships.`);
    // Authored NPC consent is a separate decision; players can only accept through a command.
    if(this.state.npcs[to.id])return this.respond(to,i.id,true);
    return 'Invitation sent. They must explicitly accept.';
  }

  proposeMarriage(from:Actor,to:Actor,venueId='rajwada'):string{
    const venue=WEDDING_VENUES.includes(venueId as typeof WEDDING_VENUES[number])?venueId:'rajwada';
    const eligibility=socialEligibility(this.state,from,to,'marriage');if(!eligibility.ready)return eligibility.reason;
    if((from.householdId||to.householdId)&&from.householdId!==to.householdId)return 'Pehle purana shared household chhodo, phir shaadi ka proposal do.';
    if(this.state.invitations!.some(i=>i.status==='pending'&&i.kind==='marriage'&&[i.fromId,i.toId].includes(from.id)))return 'Ek shaadi ka proposal pehle se pending hai.';
    from.inventory||={};
    if(!(from.inventory.wedding_ring>0)){
      if(from.zone!=='poha')return `Pehle wedding ring kharido — Joshi Jewellery & Craft Market se ₹${WEDDING_RING_PRICE} ki milegi.`;
      if(from.cash<WEDDING_RING_PRICE)return `Wedding ring ke liye ₹${WEDDING_RING_PRICE} cash chahiye.`;
      if(this.hooks.transaction)this.hooks.transaction(from,-WEDDING_RING_PRICE,'Purchased 1 Wedding ring');else from.cash-=WEDDING_RING_PRICE;
      from.inventory.wedding_ring=1;
    }
    const i:SocialInvitation={id:this.id('invitation'),fromId:from.id,toId:to.id,kind:'marriage',createdAt:this.state.minutes,expiresAt:this.state.minutes+120,night:socialNight(this.state.minutes),status:'pending',buildingId:venue};
    this.state.invitations!.push(i);
    this.hooks.say(to.id,`${from.name} ne tumhe shaadi ke liye propose kiya hai — ${building(venue)?.name||venue} me ceremony hogi. Accept ya decline karo.`);
    if(this.state.npcs[to.id]){
      const r=this.relation(to,from);
      const partner=this.state.dating?.matches.some(m=>!m.blockedBy&&m.stage==='partner'&&m.participantIds.includes(from.id)&&m.participantIds.includes(to.id));
      if(!partner&&(r.affection<70||r.trust<60||r.attraction<25)){i.status='declined';r.affection=Math.max(0,r.affection-2);return `${to.name} ne abhi shaadi ke liye mana kar diya — rishta aur gehra karo.`;}
      return this.respond(to,i.id,true);
    }
    return `Shaadi ka proposal ${to.name} ko bheja. Unke accept karte hi ${building(venue)?.name||venue} me ceremony hogi.`;
  }
  private marry(a:Actor,b:Actor,i:SocialInvitation):{ok:boolean;text:string}{
    const proposer=this.actor(i.fromId)||a, venue=i.buildingId&&WEDDING_VENUES.includes(i.buildingId as typeof WEDDING_VENUES[number])?i.buildingId:'rajwada';
    if((proposer.inventory.wedding_ring||0)>0)proposer.inventory.wedding_ring--;
    const r=this.relation(a,b),s=this.relation(b,a);
    r.status=s.status='married';a.marriedTo=b.id;b.marriedTo=a.id;a.marriedAt=b.marriedAt=this.state.minutes;
    r.affection=s.affection=Math.min(100,Math.max(r.affection,s.affection)+5);
    r.memories=[...(r.memories||[]),`Humari shaadi ${building(venue)?.name||venue} me hui.`].slice(-32);
    s.memories=[...(s.memories||[]),`Humari shaadi ${building(venue)?.name||venue} me hui.`].slice(-32);
    // Joint household: player's home wins; NPC couples pick a real house/
    // apartment (never Community Aid / gang base) with a bed for both.
    const primary=this.state.players[a.id]?a:this.state.players[b.id]?b:proposer;
    const other=primary.id===a.id?b:a;
    const homeOk=(h:string)=>{const bld=building(h);return !!bld&&['home','playerhome'].includes(bld.kind);};
    const bedOk=(h:string)=>{const residents=this.actors().map(m=>m.id===other.id?{...m,home:h,sleepBedId:undefined}:m.id===primary.id?{...m,home:h}:m);return residents.filter(m=>m.home===h).every(m=>assignedBed(m,this.hooks.props(h),residents));};
    const home=[primary.home,other.home].find(h=>homeOk(h)&&bedOk(h))||[primary.home,other.home].find(homeOk)||primary.home;
    let household=primary.householdId?this.state.households![primary.householdId]:undefined;
    if(!household||!household.memberIds.includes(other.id)){
      const id=this.id('household');
      household={id,homeId:home,memberIds:[a.id,b.id],previousHousing:{[a.id]:{home:a.home,rentDue:a.rentDue,rental:a.rental?{...a.rental}:undefined},[b.id]:{home:b.home,rentDue:b.rentDue,rental:b.rental?{...b.rental}:undefined}}};
      this.state.households![id]=household;
    }
    household.married=true;household.billsSplit=true;household.mealBuffUntil=this.state.minutes+1440;household.homeId=home;
    a.householdId=b.householdId=household.id;
    a.childrenEligible=b.childrenEligible=homeOk(home)&&bedOk(home);
    for(const spouse of [a,b])if(spouse.home!==home){spouse.home=home;delete spouse.sleepBedId;delete spouse.rentDue;delete spouse.rental;if(this.state.npcs[spouse.id])this.hooks.stop(spouse.id);}
    // Guests: 6-10 friendly/nearby available NPCs.
    const venueDoor=building(venue)?.door||{x:0,y:0};
    const officiant=venue!=='masjid'?this.state.npcs.civic_pujari:undefined;
    const guests=Object.values(this.state.npcs).filter(n=>n.id!==a.id&&n.id!==b.id&&n.id!==officiant?.id&&n.online!==false&&n.jailUntil<=this.state.minutes&&n.hospitalUntil<=this.state.minutes&&!onShift(n,this.state.minutes))
      .map(n=>({n,score:Math.max(n.relationships[a.id]?.trust||0,n.relationships[b.id]?.trust||0,a.relationships[n.id]?.trust||0,b.relationships[n.id]?.trust||0)-(n.zone==='town'?distance(n,venueDoor):20)}))
      .sort((x,y)=>y.score-x.score).slice(0,officiant?7:8).map(v=>v.n);
    if(officiant&&officiant.jailUntil<=this.state.minutes&&officiant.hospitalUntil<=this.state.minutes)guests.unshift(officiant);
    const spawn=building(venue)?.interior.spawn||{x:12,y:16};
    const wedding={id:this.id('wedding'),spouseIds:[a.id,b.id] as [string,string],venueId:venue,guestIds:guests.map(g=>g.id),phase:'gathering' as const,startedAt:this.state.minutes,endsAt:this.state.minutes+120,...(officiant&&guests.includes(officiant)?{officiantId:officiant.id}:{})};
    this.state.weddings=[...(this.state.weddings||[]),wedding].slice(-20);this.state.activeWedding=wedding;
    [a,b].forEach((spouse,index)=>{spouse.activity='Celebrating their wedding';if(this.state.npcs[spouse.id])this.hooks.goal(spouse,venue,{x:spawn.x+(index?1.2:-1.2),y:spawn.y-2},'Celebrating their wedding');else this.hooks.say(spouse.id,`Shaadi ho gayi! Ceremony ${building(venue)?.name||venue} me hai — wahan aao, sab intezaar kar rahe hain.`);});
    guests.forEach((guest,index)=>this.hooks.goal(guest,venue,guest.id===officiant?.id?{x:spawn.x,y:spawn.y-3.5}:{x:spawn.x-4+(index%5)*2,y:spawn.y+1+Math.floor(index/5)*2},guest.id===officiant?.id?'Conducting the wedding ceremony':`Attending ${a.name} aur ${b.name} ki shaadi`));
    this.state.news.unshift({id:this.id('news'),title:`${a.name} aur ${b.name} ki shaadi!`,body:`${building(venue)?.name||venue} me ${a.name} aur ${b.name} ki shaadi hui. ${guests.length} mehmaan shamil hue, ab dono ${building(home)?.name||home} me saath rahenge.`,at:this.state.minutes});
    this.state.news=this.state.news.slice(0,80);
    try{createGramPost(this.state,this.state.npcs[a.id]?a:b,{caption:`Shaadi mubarak! ${a.name} ❤️ ${b.name} — ${building(venue)?.name||venue} me humari shaadi ho gayi!`,kind:'moment',category:'lifestyle'});}catch{/* gram optional */}
    return {ok:true,text:`Shaadi ho gayi! ${a.name} aur ${b.name} ab pati-patni hain, ${building(home)?.name||home} me saath rahenge. Ceremony ${building(venue)?.name||venue} me chal rahi hai.`};
  }
  private weddingTick(){
    for(const w of this.state.weddings||[]){
      if(w.phase==='finished')continue;
      const spouses=w.spouseIds.map(id=>this.actor(id)).filter(Boolean) as Actor[];
      const guests=w.guestIds.map(id=>this.state.npcs[id]).filter(Boolean);
      if(this.state.minutes>=w.endsAt){w.phase='finished';for(const p of [...spouses,...guests])if(this.state.npcs[p.id]){this.hooks.stop(p.id);if(/wedding|shaadi/i.test(p.activity))p.activity='Standing';}continue;}
      const arrived=[...spouses,...guests].filter(p=>this.state.npcs[p.id]).every(p=>p.zone===w.venueId);
      if(w.phase==='gathering'&&(arrived||this.state.minutes>=w.startedAt+20)){
        w.phase='celebrating';w.celebratedAt=this.state.minutes;
        for(const p of [...spouses,...guests]){p.needs.social=Math.min(100,p.needs.social+15);if(this.state.npcs[p.id])p.activity=w.spouseIds.includes(p.id)?'Celebrating their wedding':p.id===w.officiantId?'Conducting the wedding ceremony':`Attending ${spouses[0]?.name||''} aur ${spouses[1]?.name||''} ki shaadi`;}
      }
    }
    this.state.weddings=(this.state.weddings||[]).slice(-20);
    this.state.activeWedding=this.state.weddings.filter(w=>w.phase!=='finished').at(-1);
  }
  private householdUpgrade(actor:Actor,homeId:string):string{
    const h=this.state.households![actor.householdId||''];
    if(!h||!h.memberIds.includes(actor.id)||!h.married)return 'Bigger ghar sirf married joint household le sakta hai.';
    const target=building(homeId);if(!target||!['home','playerhome'].includes(target.kind))return 'Ek residential ghar chuno.';
    if(h.homeId===homeId)return 'Tum pehle se yahi rehte ho.';
    const spouse=this.actor(h.memberIds.find(id=>id!==actor.id)||'');
    if(this.actors().some(p=>p.home===homeId&&!h.memberIds.includes(p.id))||this.actors().some(p=>(p.ownedHomes||[]).includes(homeId)&&!h.memberIds.includes(p.id)))return 'Ye ghar occupied hai. Tulsi Courtyard Home sale par hai.';
    const owned=(actor.ownedHomes||[]).includes(homeId)||(spouse?.ownedHomes||[]).includes(homeId);
    const cost=owned?0:25000, account=this.state.jointAccounts?.[actor.jointAccountId||''];
    const joint=account?.active?account.balance:0;
    if(joint+actor.cash+actor.bank<cost)return `Bigger ghar ke liye ₹${cost} chahiye — joint account aur apni bachat milakar kam pad rahe hain.`;
    let left=cost;
    if(account?.active&&left>0){const pay=Math.min(account.balance,left);account.balance-=pay;left-=pay;this.entry(account,actor.id,-pay,'Bigger ghar: '+target.name);}
    if(left>0){const bank=Math.min(actor.bank,left);actor.bank-=bank;left-=bank;if(left>0){if(this.hooks.transaction)this.hooks.transaction(actor,-left,'Bigger ghar: '+target.name);else actor.cash-=left;}}
    for(const member of [actor,spouse].filter(Boolean) as Actor[]){member.home=homeId;delete member.sleepBedId;delete member.rentDue;delete member.rental;(member.ownedHomes||=[]).includes(homeId)||member.ownedHomes!.push(homeId);this.hooks.stop(member.id);}
    h.homeId=homeId;
    return `Mubarak! Tum dono ab ${target.name} me rehte ho.`;
  }
  private respond(actor:Actor,id:string,accept:boolean){
    const i=this.state.invitations!.find(v=>v.id===id);if(!i||i.toId!==actor.id)return 'This invitation is not addressed to you.';
    if(i.status!=='pending')return `Invitation already ${i.status}.`;
    if(this.state.minutes>=i.expiresAt){i.status='expired';return 'This invitation expired.';}
    if(!accept){i.status='declined';return 'Invitation declined.';}
    const from=this.actor(i.fromId);if(!from){i.status='expired';return 'The other participant is unavailable.';}
    const check=socialEligibility(this.state,from,actor,i.kind);if(!check.ready){i.status='expired';return check.reason;}
    const result=this.start(from,actor,i);i.status=result.ok?'accepted':'declined';return result.text;
  }
  private start(a:Actor,b:Actor,i:SocialInvitation):{ok:boolean;text:string}{
    const r=this.relation(a,b),s=this.relation(b,a);
    if(i.kind==='marriage')return this.marry(a,b,i);
    if(i.kind==='cohabit'){
      const home=a.home;
      if(a.householdId||b.householdId)return {ok:false,text:'Leave the existing shared household first.'};
      const members=this.actors().filter(m=>m.id!==b.id).map(m=>m.id===a.id?{...m,householdId:'pending-cohabit'}:m).concat({...b,home,sleepBedId:undefined,householdId:'pending-cohabit'});
      if(members.filter(m=>m.home===home).some(m=>!assignedBed(m,this.hooks.props(home),members)))return {ok:false,text:'Add a free eligible bed for every household member before moving in.'};
      const id=this.id('household');this.state.households![id]={id,homeId:home,memberIds:[a.id,b.id],previousHousing:{[a.id]:{home:a.home,rentDue:a.rentDue,rental:a.rental?{...a.rental}:undefined},[b.id]:{home:b.home,rentDue:b.rentDue,rental:b.rental?{...b.rental}:undefined}}};
      a.householdId=b.householdId=id;b.home=home;delete b.sleepBedId;delete b.rentDue;delete b.rental;this.hooks.stop(b.id);
    }else if(i.kind==='shareFinances'){
      if(a.jointAccountId||b.jointAccountId)return {ok:false,text:'A shared account already exists.'};
      const id=this.id('joint');this.state.jointAccounts![id]={id,memberIds:[a.id,b.id],balance:0,active:true,createdAt:this.state.minutes,transactions:[]};a.jointAccountId=b.jointAccountId=id;
    }else if(i.kind==='dating'){r.status=s.status='dating';}
    else if(i.kind==='date'){
      if(this.state.dates!.some(d=>!['finished','cancelled'].includes(d.phase)&&d.participantIds.some(id=>id===a.id||id===b.id)))return {ok:false,text:'Finish or cancel the existing date first.'};
      const bid=i.buildingId||'cafe';if(!building(bid)||!['cafe','bar','pub','nightclub',a.home,b.home].includes(bid))return {ok:false,text:'Choose a restaurant, nightlife venue or partner home.'};
      this.state.dates!.push({id:this.id('date'),participantIds:[a.id,b.id],buildingId:bid,phase:'travel',startedAt:this.state.minutes,updatedAt:this.state.minutes,endsAt:this.state.minutes+240});
    }else if(i.kind==='casual'||i.kind==='private'){
      if(this.state.dates!.some(d=>!['finished','cancelled'].includes(d.phase)&&d.participantIds.some(id=>id===a.id||id===b.id)))return {ok:false,text:'Finish or cancel your existing shared activity first.'};
      this.state.dates!.push({id:this.id('encounter'),encounterKind:i.kind,participantIds:[a.id,b.id],buildingId:b.home,phase:'travel',startedAt:this.state.minutes,updatedAt:this.state.minutes,endsAt:this.state.minutes+240});
    }else{
      a.activity=b.activity=i.kind==='kiss'?'Sharing a consensual kiss':i.kind==='makeout'?'Sharing a consensual embrace':'Spending private time together · fade to black';
    }
    r.affection=Math.min(100,r.affection+5);s.affection=Math.min(100,s.affection+5);
    return {ok:true,text:i.kind==='shareFinances'?'Future employment wages are now pooled. Existing cash and savings remain personal.':i.kind==='dating'?'You mutually agreed to an exclusive relationship.':`Both participants accepted ${i.kind}.`};
  }
  private entry(account:JointAccount,actorId:string,amount:number,reason:string){account.transactions.push({id:this.id('joint-transaction'),at:this.state.minutes,actorId,amount,reason});account.transactions=account.transactions.slice(-200);}
  coverNpcPurchase(actor:Actor,amount:number,reason:string):void {
    if(!this.state.npcs[actor.id]||!Number.isFinite(amount)||amount>=0||!/^(Meal at Aangan Family Restaurant|Evening drink:|Bar order:|Packed workplace lunch|Household grocery shopping)/.test(reason))return;
    const account=this.state.jointAccounts?.[actor.jointAccountId||''];
    const shortfall=Math.round(Math.max(0,-amount-Math.max(0,actor.cash))*100)/100;
    if(!shortfall||!account?.active||!account.memberIds.includes(actor.id)||!Number.isFinite(account.balance)||account.balance<shortfall)return;
    account.balance=Math.round((account.balance-shortfall)*100)/100;
    actor.cash=Math.round((actor.cash+shortfall)*100)/100;
    this.entry(account,actor.id,-shortfall,reason);
  }
  payroll(actor:Actor,amount:number,reason:string,employmentIncome?:boolean):boolean{
    const account=this.state.jointAccounts?.[actor.jointAccountId||''];
    // Simulation transactions pass an explicit classification. Keep the optional
    // legacy call shape for integrations that invoke payroll directly.
    const wages=employmentIncome??/wages|^Completed (?!home freelance).* task$|uniform bonus|perfect.*bonus|^NPC completed work unit$|^NPC uniform supplement$/i.test(reason);
    if(amount<=0||!account?.active||!account.memberIds.includes(actor.id)||!wages)return false;
    account.balance=Math.round((account.balance+amount)*100)/100;this.entry(account,actor.id,amount,reason);return true;
  }
  private separate(actor:Actor){
    const acc=this.state.jointAccounts![actor.jointAccountId||''];if(!acc?.active||!acc.memberIds.includes(actor.id))return 'No active joint account.';
    const ids=[...acc.memberIds].sort(),cents=Math.round(acc.balance*100),half=Math.floor(cents/2);
    ids.forEach((id,index)=>{const member=this.actor(id)!;const amount=(half+(index===0?cents%2:0))/100;member.bank=Math.round((member.bank+amount)*100)/100;this.entry(acc,id,-amount,'Equal separation settlement');delete member.jointAccountId;});acc.balance=0;acc.active=false;return 'Financial sharing ended. Remaining balance split equally; future wages are personal.';
  }
  private moveOut(a:Actor):string{
    const h=this.state.households![a.householdId||''];if(!h||!h.memberIds.includes(a.id))return 'You are not in a shared household.';
    const moved=h.memberIds.map(id=>this.actor(id)!).filter(p=>h.previousHousing[p.id]?.home!==h.homeId),moves=moved.length?moved:[a];
    const planned:Record<string,string>={};
    for(const p of moves){const old=h.previousHousing[p.id];const choices=[old?.home,...TOWN.buildings.filter(b=>['home','playerhome'].includes(b.kind)).map(b=>b.id)].filter((id):id is string=>!!id&&id!==h.homeId);const dest=choices.find(home=>{const residents=this.actors().map(m=>({...m,home:m.id===p.id?home:planned[m.id]||m.home,sleepBedId:m.id===p.id?undefined:m.sleepBedId}));return residents.filter(m=>m.home===home).every(m=>assignedBed(m,this.hooks.props(home),residents));});if(!dest)return 'No eligible accommodation is available. Add a free bed before moving out.';planned[p.id]=dest;}
    if(a.jointAccountId)this.separate(a);
    for(const p of moves){const old=h.previousHousing[p.id];p.home=planned[p.id];if(old&&old.home===p.home){p.rentDue=old.rentDue===undefined?undefined:Math.max(this.state.minutes,old.rentDue);if(old.rental)p.rental={...old.rental};else delete p.rental;}else{p.rentDue=this.state.minutes+10080;delete p.rental;}delete p.sleepBedId;this.hooks.stop(p.id);}
    for(const id of h.memberIds){const p=this.actor(id);if(p)delete p.householdId;}delete this.state.households![h.id];return 'Shared household ended; accommodation and rent restored.';
  }
  command(actor:Actor,c:Command):string|undefined{
    if(!['invitationRespond','dateCancel','moveOut','financialSharing','jointTransfer','proposeMarriage','householdUpgrade'].includes(c.type))return;
    const request=typeof c.requestId==='string'?c.requestId:'';const prior=this.state.socialCommandReceipts!.find(r=>r.actorId===actor.id&&r.requestId===request);if(request&&prior)return prior.text;
    let text='';
    if(c.type==='invitationRespond')text=typeof c.accept==='boolean'?this.respond(actor,String(c.invitationId),c.accept):'Choose Accept or Decline.';
    if(c.type==='moveOut')text=this.moveOut(actor);
    if(c.type==='proposeMarriage'){const target=this.actor(String(c.targetId));text=target?this.proposeMarriage(actor,target,String(c.venueId||'rajwada')):'Choose your partner.';}
    if(c.type==='householdUpgrade')text=this.householdUpgrade(actor,String(c.homeId||'home_sale'));
    if(c.type==='dateCancel'){const d=this.state.dates!.find(d=>d.id===c.dateId&&d.participantIds.includes(actor.id));if(d&&!['finished','cancelled'].includes(d.phase)){d.phase='cancelled';d.reason='Cancelled by a participant';d.updatedAt=this.state.minutes;d.participantIds.forEach(id=>{if(this.state.npcs[id])this.hooks.stop(id);});text='Date cancelled.';}else text='No active date found.';}
    if(c.type==='financialSharing')text=c.action==='end'?this.separate(actor):this.actor(String(c.npcId))?this.propose(actor,this.actor(String(c.npcId))!,'shareFinances'):'Choose your partner.';
    if(c.type==='jointTransfer'){
      const acc=this.state.jointAccounts![String(c.accountId)],amount=Number(c.amount);if(!acc?.active||!acc.memberIds.includes(actor.id))text='You do not own this active account.';
      else if(!Number.isSafeInteger(amount)||amount<=0)text='Enter a positive whole amount.';
      else if(!['deposit','withdraw','spend'].includes(String(c.action)))text='Choose deposit, withdraw or spend.';
      else if(c.action==='deposit'){if(actor.bank<amount)text='Insufficient personal bank balance.';else{actor.bank-=amount;acc.balance+=amount;this.entry(acc,actor.id,amount,'Personal deposit');text=`Deposited ₹${amount} into joint account.`;}}
      else if(acc.balance<amount)text='Insufficient joint funds.';
      else {acc.balance-=amount;actor.cash+=amount;this.entry(acc,actor.id,-amount,c.action==='spend'?'Joint spending cash':'Joint withdrawal');text=`Withdrew ₹${amount} from joint funds.`;}
    }
    if(request){this.state.socialCommandReceipts!.push({actorId:actor.id,requestId:request,text});}return text;
  }
  breakup(a:Actor,b:Actor):string{
    if(!canBreakUp(a,b))return 'You are not in a relationship with this person.';
    // Ending the relationship also withdraws consent for outstanding shared activities.
    for(const invitation of this.state.invitations!)if(invitation.status==='pending'&&[invitation.fromId,invitation.toId].includes(a.id)&&[invitation.fromId,invitation.toId].includes(b.id))invitation.status='expired';
    for(const date of this.state.dates!)if(date.participantIds.includes(a.id)&&date.participantIds.includes(b.id)&&!['finished','cancelled'].includes(date.phase)){date.phase='cancelled';date.reason='Relationship ended; consent withdrawn';date.updatedAt=this.state.minutes;}
    for(const participant of [a,b]){if(this.state.npcs[participant.id])this.hooks.stop(participant.id);if(participant.activity.includes('fade to black')||participant.activity==='Travelling to date')participant.activity='Standing';}
if(a.householdId&&a.householdId===b.householdId){const result=this.moveOut(a);if(result.startsWith('No eligible'))return result;}else if(a.jointAccountId)this.separate(a);this.relation(a,b).status=this.relation(b,a).status='ex-partner';if(a.marriedTo===b.id){delete a.marriedTo;delete a.marriedAt;}if(b.marriedTo===a.id){delete b.marriedTo;delete b.marriedAt;}delete a.childrenEligible;delete b.childrenEligible;return 'The relationship has ended.';}
  dateFor(actor:Actor){return this.state.dates!.find(d=>d.participantIds.includes(actor.id)&&!['finished','cancelled'].includes(d.phase));}
  tick(){
    const now=this.state.minutes;if(Math.floor(now/2)===this.lastTick)return;this.lastTick=Math.floor(now/2);
    this.npcDilSeProposalTick();
    for(const i of this.state.invitations!)if(i.status==='pending'&&now>=i.expiresAt)i.status='expired';
    this.weddingTick();
    for(const d of this.state.dates!)this.dateTick(d);
    const night=socialNight(now);
    for(const p of Object.values(this.state.players)){if(!p.online||this.state.invitations!.some(i=>i.toId===p.id&&i.status==='pending'))continue;
      for(const n of Object.values(this.state.npcs)){if(!n.leisure||n.zone!==p.zone||distance(n,p)>10||(n.approachNights?.[p.id]??-999)===night||!socialEligibility(this.state,n,p,'dating',false).ready)continue;
        if(distance(n,p)>4){this.hooks.goal(n,p.zone,p,'Approaching to introduce themselves');break;}
        (n.approachNights||={})[p.id]=night;this.propose(n,p,Array.from(n.id).reduce((v,c)=>v+c.charCodeAt(0),0)%3===0?'casual':'dating');break;
      }
    }
    this.leisureBondingTick(now);
  }

  /**
   * Leisure bonding, capped and staggered. The old sweep paired every
   * leisure resident with every other eligible resident in the same
   * building, creating a permanent relationship record per pair: at 450
   * residents the save grew ~800 KB of acquaintance records in the first
   * hour and kept churning against the prune cap. Now each sweep covers
   * one fifth of residents (hash-staggered), bonds only with the three
   * nearest eligible peers, and never creates a new record for someone
   * who already knows 40 people (existing bonds still deepen).
   */
  private leisureBondingTick(now:number){
    if(Math.floor(now)%15>=2)return;
    const slot=Math.floor(now/15)%5;
    const npcs=Object.values(this.state.npcs);
    const leisureByZone=new Map<string,Actor[]>();
    for(const n of npcs)if(n.leisure){const list=leisureByZone.get(n.zone)||[];list.push(n);leisureByZone.set(n.zone,list);}
    for(const a of npcs){
      if(!a.leisure)continue;
      let h=0;for(const ch of a.id)h=(h*31+ch.charCodeAt(0))>>>0;
      if(h%5!==slot)continue;
      const peers=(leisureByZone.get(a.zone)||[])
        .filter(other=>other.id!==a.id&&distance(a,other)<=4&&!['dating','married'].includes(a.relationships[other.id]?.status||''))
        .sort((x,y)=>distance(a,x)-distance(a,y))
        .slice(0,3);
      for(const other of peers){
        if(!socialEligibility(this.state,a,other,'dating').ready)continue;
        const known=!!a.relationships[other.id];
        if(!known&&(Object.keys(a.relationships).length>=40||Object.keys(other.relationships).length>=40))continue;
        for(const [left,right] of [[a,other],[other,a]] as const){
          const r=this.relation(left,right);
          r.trust=Math.min(100,r.trust+1);r.affection=Math.min(100,r.affection+1);
        }
        const ra=a.relationships[other.id],rb=other.relationships[a.id];
        if(ra&&rb&&ra.trust>=50&&rb.trust>=50&&ra.affection>=25&&rb.affection>=25
          &&!['dating','married'].includes(rb.status)){
          this.propose(a,other,'dating');
          break;
        }
      }
    }
  }

  /** Autonomous NPC DilSe couples at Partner stage: travel to a wedding
   *  venue together, proposer buys the ring, live ceremony via marry(). */
  private npcDilSeProposalTick(){
    const minute=((this.state.minutes%1440)+1440)%1440;
    for(const match of this.state.dating?.matches||[]){
      if(!match.autonomous||match.blockedBy||match.stage!=='partner')continue;
      const [a,b]=match.participantIds.map(id=>this.state.npcs[id]);
      if(!a||!b||a.marriedTo||b.marriedTo)continue;
      const ra=a.relationships[b.id],rb=b.relationships[a.id];
      if(Math.min(ra?.affection||0,rb?.affection||0)<70||Math.min(ra?.trust||0,rb?.trust||0)<65)continue;
      if(this.state.invitations!.some(i=>i.status==='pending'&&i.kind==='marriage'&&[i.fromId,i.toId].some(id=>match.participantIds.includes(id))))continue;
      if((this.state.weddings||[]).some(w=>w.phase!=='finished'&&w.spouseIds.some(id=>match.participantIds.includes(id))))continue;
      const faith=faithPlaceFor(a)===faithPlaceFor(b)?faithPlaceFor(a):null;const venueOptions=faith?['rajwada','rajwada',faith,faith]:['rajwada'];const venue=match.proposalVenueId&&venueOptions.includes(match.proposalVenueId)?match.proposalVenueId:(match.proposalVenueId=venueOptions[Array.from(match.id).reduce((n,c)=>n+c.charCodeAt(0),0)%venueOptions.length]);
      const together=a.zone===b.zone&&distance(a,b)<=4;
      if(together&&socialEligibility(this.state,a,b,'marriage').ready){
        const proposer=a.cash+a.bank>=b.cash+b.bank?a:b, other=proposer.id===a.id?b:a;
        if(!(proposer.inventory.wedding_ring>0)){
          if(proposer.cash+proposer.bank<WEDDING_RING_PRICE)continue; // save up first
          const fromBank=Math.max(0,WEDDING_RING_PRICE-proposer.cash);
          proposer.bank-=fromBank;proposer.cash+=fromBank;
          if(this.hooks.transaction)this.hooks.transaction(proposer,-WEDDING_RING_PRICE,'Purchased 1 Wedding ring');else proposer.cash-=WEDDING_RING_PRICE;
          proposer.inventory.wedding_ring=1;
        }
        match.engagedAt=this.state.minutes;
        this.proposeMarriage(proposer,other,venue);
        continue;
      }
      // Not together: plan a trip to the venue when both are free (daytime).
      if(minute<540||minute>1200)continue;
      if(!socialEligibility(this.state,a,b,'marriage',false).ready)continue;
      if(this.state.socialPlans?.some(pl=>!['finished','cancelled'].includes(pl.phase)&&match.participantIds.includes(pl.hostId)&&match.participantIds.includes(pl.guestId)))continue;
      if(this.state.minutes-(match.proposalPlanAt??-Infinity)<1440)continue;
      match.proposalPlanAt=this.state.minutes;
      (this.state.socialPlans||=[]).push({id:`dilse-proposal-${match.id}-${Math.floor(this.state.minutes)}`,hostId:a.id,guestId:b.id,kind:'hangout',buildingId:venue,phase:'travel',startedAt:this.state.minutes,updatedAt:this.state.minutes,endsAt:this.state.minutes+300,label:'Shaadi ka proposal'});
    }
  }
  private dateTick(d:DateActivity){
    if(['finished','cancelled'].includes(d.phase))return;const a=this.actor(d.participantIds[0]),b=this.actor(d.participantIds[1]);
    if(!a||!b||!socialEligibility(this.state,a,b,d.encounterKind||'date',false,d.phase==='travel').ready||this.state.minutes>=d.endsAt){d.phase='cancelled';d.reason='Work, needs, disconnection or time interrupted the date';d.updatedAt=this.state.minutes;for(const id of d.participantIds)if(this.state.npcs[id])this.hooks.stop(id);return;}
    const place=building(d.buildingId);if(!place){d.phase='cancelled';return;}
    if(d.phase==='travel'){for(const p of [a,b])if(this.state.npcs[p.id])this.hooks.goal(p,d.buildingId,place.interior.spawn,'Travelling to date');if(a.zone===d.buildingId&&b.zone===d.buildingId&&distance(a,b)<=4){d.phase='meet';d.updatedAt=this.state.minutes;}return;}
    if(a.zone!==d.buildingId||b.zone!==d.buildingId||distance(a,b)>(d.phase==='socialize'&&!d.encounterKind?20:6)){d.phase='travel';d.updatedAt=this.state.minutes;return;}
    if(d.phase==='meet'){if(d.encounterKind){if(a.zone!==a.home&&a.zone!==b.home||this.actors().some(p=>p.zone===a.zone&&p.id!==a.id&&p.id!==b.id))return;const consent=socialEligibility(this.state,a,b,d.encounterKind);if(!consent.ready){d.phase='cancelled';d.reason=consent.reason;return;}a.activity=b.activity='Spending private time together · fade to black';}d.phase='socialize';d.updatedAt=this.state.minutes;if(d.buildingId==='cafe')for(const p of [a,b])if(this.state.npcs[p.id])this.hooks.dine?.(p);return;}
    a.needs.social=Math.min(100,a.needs.social+1);b.needs.social=Math.min(100,b.needs.social+1);
    if(this.state.minutes-d.updatedAt>=45){d.phase='finished';d.updatedAt=this.state.minutes;for(const p of [a,b]){this.hooks.say(p.id,'Your date finished.');if(this.state.npcs[p.id])this.hooks.stop(p.id);}}
  }
}
