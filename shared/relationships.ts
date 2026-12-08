import type { Actor, Command, DateActivity, InvitationKind, JointAccount, Point, Prop, SocialInvitation, WorldState } from './types';
import { building, TOWN } from './world';
import { assignedBed } from './beds';
import { nightlifeImpaired } from './nightlife';
import { onShift } from './work';

const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const kinds:InvitationKind[]=['dating','casual','kiss','makeout','private','date','cohabit','shareFinances'];
const intimate=(kind:InvitationKind)=>['casual','kiss','makeout','private'].includes(kind);
export const socialNight=(at:number)=>Math.floor((at-720)/1440);
const family=(status?:string)=>/family|sibling|parent|child/i.test(status||'');
const relatives=(state:WorldState,a:Actor,b:Actor)=>{const seen=new Set([a.id]),pending=[a.id];while(pending.length){const id=pending.shift()!,actor=state.npcs[id]||state.players[id];if(!actor)continue;for(const other of [...Object.values(state.npcs),...Object.values(state.players)])if(!seen.has(other.id)&&(family(actor.relationships[other.id]?.status)||family(other.relationships[id]?.status))){if(other.id===b.id)return true;seen.add(other.id);pending.push(other.id);}}return false;};
const committed=(a:Actor,other:string)=>!!a.marriedTo&&a.marriedTo!==other||Object.entries(a.relationships).some(([id,r])=>id!==other&&['dating','married'].includes(r.status));
/** This is also used by the UI; every execution repeats the same checks. */
export function socialEligibility(state:WorldState,a:Actor,b:Actor,kind:InvitationKind,proximity=true,allowTravel=false):{ready:boolean;reason:string}{
  let reason='';
  if(a.id===b.id)reason='Choose another person.';
  else if((a.age??0)<18||(b.age??0)<18)reason='Only adults can accept romantic invitations.';
  else if(a.gender===b.gender)reason='This resident prefers an opposite-gender romantic partner.';
  else if(relatives(state,a,b))reason='Family members cannot be romantic partners.';
  else if(committed(a,b.id)||committed(b,a.id))reason='One of you is already committed to another partner.';
  else if([a,b].some(p=>p.online===false||p.jailUntil>state.minutes||p.hospitalUntil>state.minutes||p.needs.health<30||p.needs.energy<15||/sleeping/i.test(p.activity)||p.urgentNeed||p.taskUntil||onShift(p,state.minutes)||!allowTravel&&(p.vehicle||p.taxiRideId)||state.incidents.some(i=>i.responderId===p.id&&!['resolved','treated','extinguished'].includes(i.status))))reason='One of you is unavailable or has work or urgent needs.';
  else if(proximity&&(a.zone!==b.zone||distance(a,b)>4))reason='Meet in person and move closer.';
  else if(intimate(kind)&&[a,b].some(p=>nightlifeImpaired(p,state.minutes)))reason='Intimacy requires both partners to be sober and capable of consent.';
  else if(['cohabit','shareFinances'].includes(kind)&&!['dating','married'].includes(a.relationships[b.id]?.status||''))reason='Establish an exclusive relationship first.';
  else if(kind==='shareFinances'&&(!a.householdId||a.householdId!==b.householdId))reason='Move in together before agreeing to pool future wages.';
  return {ready:!reason,reason:reason||'Both adults are eligible; explicit acceptance is required.'};
}
/** An accepted activity grants temporary guest entry, never a permanent key. */
export function hasSocialHomeAccess(state:WorldState,actor:Actor,homeId:string):boolean {
  return !!state.dates?.some(date=>date.buildingId===homeId&&date.participantIds.includes(actor.id)&&!['finished','cancelled'].includes(date.phase)&&state.minutes<date.endsAt&&date.participantIds.some(id=>{const host=state.npcs[id]||state.players[id];return !!host&&host.id!==actor.id&&host.home===homeId&&socialEligibility(state,actor,host,date.encounterKind||'date',false).ready;}));
}
interface Hooks { goal:(a:Actor,z:string,p:Point,activity:string)=>void; props:(z:string)=>Prop[]; say:(id:string,text:string)=>void; stop:(id:string)=>void; dine?:(a:Actor)=>void }
export class RelationshipsService {
  private lastTick=-1;
  constructor(private state:WorldState,private hooks:Hooks){this.normalize();}
  private actors(){return [...Object.values(this.state.players),...Object.values(this.state.npcs)];}
  private actor(id:string){return this.state.players[id]||this.state.npcs[id];}
  private id(prefix:string){this.state.socialSequence=(this.state.socialSequence||0)+1;return `${prefix}-${this.state.socialSequence}`;}
  normalize(){
    const s=this.state;s.invitations||=[];s.dates||=[];s.households||={};s.jointAccounts||={};s.socialCommandReceipts||=[];
    for(const a of this.actors())if(!Number.isFinite(a.age))a.age=21+Array.from(a.id).reduce((n,c)=>n+c.charCodeAt(0),0)%30;
  }
  private relation(a:Actor,b:Actor){return a.relationships[b.id]||=( {trust:35,affection:5,attraction:15,status:'acquaintance',memories:[]} );}
  propose(from:Actor,to:Actor,kind:InvitationKind,buildingId?:string):string{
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
    if(i.kind==='cohabit'){
      const home=a.home;
      if(a.householdId||b.householdId)return {ok:false,text:'Leave the existing shared household first.'};
      const members=this.actors().filter(m=>m.id!==b.id).concat({...b,home,sleepBedId:undefined});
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
    if(!['invitationRespond','dateCancel','moveOut','financialSharing','jointTransfer'].includes(c.type))return;
    const request=typeof c.requestId==='string'?c.requestId:'';const prior=this.state.socialCommandReceipts!.find(r=>r.actorId===actor.id&&r.requestId===request);if(request&&prior)return prior.text;
    let text='';
    if(c.type==='invitationRespond')text=typeof c.accept==='boolean'?this.respond(actor,String(c.invitationId),c.accept):'Choose Accept or Decline.';
    if(c.type==='moveOut')text=this.moveOut(actor);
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
    // Ending the relationship also withdraws consent for outstanding shared activities.
    for(const invitation of this.state.invitations!)if(invitation.status==='pending'&&[invitation.fromId,invitation.toId].includes(a.id)&&[invitation.fromId,invitation.toId].includes(b.id))invitation.status='expired';
    for(const date of this.state.dates!)if(date.participantIds.includes(a.id)&&date.participantIds.includes(b.id)&&!['finished','cancelled'].includes(date.phase)){date.phase='cancelled';date.reason='Relationship ended; consent withdrawn';date.updatedAt=this.state.minutes;}
    for(const participant of [a,b]){if(this.state.npcs[participant.id])this.hooks.stop(participant.id);if(participant.activity.includes('fade to black')||participant.activity==='Travelling to date')participant.activity='Standing';}
if(a.householdId&&a.householdId===b.householdId){const result=this.moveOut(a);if(result.startsWith('No eligible'))return result;}else if(a.jointAccountId)this.separate(a);this.relation(a,b).status=this.relation(b,a).status='ex-partner';if(a.marriedTo===b.id)delete a.marriedTo;if(b.marriedTo===a.id)delete b.marriedTo;return 'The relationship has ended.';}
  dateFor(actor:Actor){return this.state.dates!.find(d=>d.participantIds.includes(actor.id)&&!['finished','cancelled'].includes(d.phase));}
  tick(){
    const now=this.state.minutes;if(Math.floor(now/2)===this.lastTick)return;this.lastTick=Math.floor(now/2);
    for(const i of this.state.invitations!)if(i.status==='pending'&&now>=i.expiresAt)i.status='expired';
    for(const d of this.state.dates!)this.dateTick(d);
    const night=socialNight(now);
    for(const p of Object.values(this.state.players)){if(!p.online||this.state.invitations!.some(i=>i.toId===p.id&&i.status==='pending'))continue;
      for(const n of Object.values(this.state.npcs)){if(!n.leisure||n.zone!==p.zone||distance(n,p)>10||(n.approachNights?.[p.id]??-999)===night||!socialEligibility(this.state,n,p,'dating',false).ready)continue;
        if(distance(n,p)>4){this.hooks.goal(n,p.zone,p,'Approaching to introduce themselves');break;}
        (n.approachNights||={})[p.id]=night;this.propose(n,p,Array.from(n.id).reduce((v,c)=>v+c.charCodeAt(0),0)%3===0?'casual':'dating');break;
      }
    }
    if(Math.floor(now)%15<2){const npcs=Object.values(this.state.npcs);for(const a of npcs){if(!a.leisure)continue;for(const other of npcs){if(other.id<=a.id||!other.leisure||['dating','married'].includes(a.relationships[other.id]?.status||'')||!socialEligibility(this.state,a,other,'dating').ready)continue;for(const [left,right] of [[a,other],[other,a]]){const r=this.relation(left,right);r.trust=Math.min(100,r.trust+1);r.affection=Math.min(100,r.affection+1);}}const b=npcs.find(b=>b.id>a.id&&b.leisure&&!['dating','married'].includes(a.relationships[b.id]?.status||'')&&!['dating','married'].includes(b.relationships[a.id]?.status||'')&&socialEligibility(this.state,a,b,'dating').ready&&this.relation(a,b).trust>=50&&this.relation(b,a).trust>=50&&this.relation(a,b).affection>=25&&this.relation(b,a).affection>=25);if(b){this.propose(a,b,'dating');break;}}}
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
