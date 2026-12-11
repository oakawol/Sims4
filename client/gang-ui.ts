import type { Actor, WorldState } from '../shared/types';
import { GANGS, type GangId } from '../shared/gang-world';
import { gangNight, gangNightId, GANG_JOBS } from '../shared/gangs';
import { building } from '../shared/world';
import { propDistance } from '../shared/work';
import { lineOfSight } from '../shared/pathfinding';
import './gang-ui.css';

const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
const money=(amount:number)=>`₹${Math.round(amount).toLocaleString('en-IN')}`;
const actorById=(state:WorldState,id?:string)=>id?state.npcs[id]||state.players[id]:undefined;
const healthy=(state:WorldState,actor:Actor)=>actor.needs.health>=30&&actor.jailUntil<=state.minutes&&actor.hospitalUntil<=state.minutes;
const near=(state:WorldState,player:Actor,target:Actor|undefined)=>!!target&&healthy(state,target)&&target.zone===player.zone&&Math.hypot(target.x-player.x,target.y-player.y)<=3&&lineOfSight(player.zone,player,target,state.furniture[player.zone]||building(player.zone)?.interior.props||[]);
const interactive=(state:WorldState,player:Actor,connected:boolean)=>connected&&state.speed>0&&player.online!==false&&player.jailUntil<=state.minutes&&player.hospitalUntil<=state.minutes&&player.needs.health>=6;
function workProblem(state:WorldState,player:Actor,connected:boolean):string {
  if(!connected||player.online===false)return 'Reconnect to take gang work.';
  if(state.speed<=0)return 'The town is paused. Resume time to work.';
  if(!healthy(state,player))return 'Recover or finish your sentence before gang work.';
  if(player.vehicle||player.ridingVehicleId)return 'Park and leave your vehicle before working.';
  if(player.taskUntil)return 'Finish your current work task first.';
  if(player.needs.energy<12||player.needs.hunger<10)return 'Eat and rest before taking more work.';
  return '';
}
const remaining=(minutes:number)=>{const total=Math.max(0,Math.ceil(minutes));return total>=60?`${Math.floor(total/60)}h ${total%60}m`:`${total}m`;};
const action=(label:string,kind:string,attrs='',enabled=true)=>`<button type="button" class="btn btn-dark" data-action="${kind}" ${attrs} ${enabled?'':'disabled'}>${esc(label)}</button>`;
const route=(label:string,gang: GangId,kind:'recruiter'|'entrance'|'lab'|'stash'|'stairs')=>action(label,'gang-route',`data-gang-id="${gang}" data-route="${kind}"`);
const targetRoute=(label:string,id:string)=>action(label,'gang-target-route',`data-id="${esc(id)}"`);
const members=(state:WorldState,gang:GangId)=>Object.values(state.npcs).filter(actor=>actor.gangResident?.gang===gang);

/** Pick a living assigned rival; routes follow the clash site even after injuries. */
export function gangClashTarget(state:WorldState,player:Actor):Actor|undefined {
  const mission=player.gangMission,clash=mission?.kind==='clash'?state.gangs?.clashes?.find(item=>item.id===mission.clashId):undefined;
  if(!clash||clash.status==='resolved'||player.zone!=='town'||Math.hypot(player.x-clash.point.x,player.y-clash.point.y)>12)return;
  const range=player.inventory.pistol>0?10:2.5;
  if(player.inventory.pistol>0&&!(player.inventory.ammo>0))return;
  return clash.actorIds.map(id=>actorById(state,id)).filter((actor):actor is Actor=>!!actor&&actor.zone===player.zone
    &&(actor.gangCareer?.gang||actor.gangResident?.gang)!==mission!.gang&&actor.needs.health>25
    &&actor.hospitalUntil<=state.minutes&&actor.jailUntil<=state.minutes&&(!state.players[actor.id]||state.pvp)
    &&Math.hypot(actor.x-player.x,actor.y-player.y)<=range&&lineOfSight(player.zone,player,actor,state.furniture[player.zone]))
    .sort((left,right)=>Math.hypot(left.x-player.x,left.y-player.y)-Math.hypot(right.x-player.x,right.y-player.y))[0];
}

export function renderGangRecruitment(state:WorldState,player:Actor,connected:boolean,consents:ReadonlySet<GangId>=new Set()):string {
  if(player.gangCareer)return '';
  const problem=workProblem(state,player,connected),available=!problem&&!player.gangMission,night=gangNight(state.minutes);
  return `<section class="gang-network" aria-label="Gang recruitment"><div class="section-heading"><h3>Choose your crew.</h3><span>20:00–06:00</span></div><p class="gang-intro">Two crews live beneath the city. Meet a recruiter, deliver an introductory package, then decide whether to join.</p>${Object.values(GANGS).map(gang=>{
    const entry=player.gangRecruitment?.[gang.id],recruiter=actorById(state,gang.recruiterId);
    const atRecruiter=near(state,player,recruiter)||gangNight(state.minutes)&&player.zone==='town'&&Math.hypot(player.x-gang.entrance.x,player.y-gang.entrance.y)<=3;
    const pending=entry?.status==='accepted'&&entry.expiresAt>state.minutes;
    const target=pending?actorById(state,entry.targetId):undefined;
    const invited=entry?.status==='invited',delivered=entry?.status==='delivered'&&entry.expiresAt>state.minutes;
    const otherIntroduction=Object.entries(player.gangRecruitment||{}).some(([id,record])=>id!==gang.id&&record&&record.status!=='invited'&&record.expiresAt>state.minutes);
    const description=invited?'The crew offered you a place. Review the career change before accepting.':delivered?'Package delivered. Return to your recruiter for the invitation.':pending?`Meet ${target?.name||'your assigned contact'} and hand over the introductory package.`:entry?'Your previous introduction expired. Ask the recruiter for a fresh delivery.':'Earn an invitation with one introductory delivery. No friendship grind required.';
    const atDeliveryContact=!!target&&healthy(state,target)&&target.zone===player.zone&&Math.hypot(target.x-player.x,target.y-player.y)<=3;
    return `<article class="gang-choice" data-gang-choice="${gang.id}" style="--gang-accent:#${gang.color.toString(16).padStart(6,'0')}"><div class="gang-choice-head"><span class="gang-crest" aria-hidden="true">${gang.id==='malwa'?'M':'S'}</span><div><small>${gang.id==='malwa'?'THE EASTERN UNDERGROUND':'BELOW THE MARKET'}</small><h4>${esc(gang.name)}</h4></div></div><p role="status" data-gang-recruit-status>${esc(description)}</p>${pending||delivered?`<small class="gang-deadline">Introduction expires in ${remaining(entry!.expiresAt-state.minutes)} · game time</small>`:''}<div class="gang-button-row">${pending&&target?targetRoute('Find delivery contact',target.id):route('Find recruiter',gang.id,'recruiter')}${pending?action('Hand over package','gang-recruit',`data-gang-id="${gang.id}" data-gang-action="deliver"`,available&&atDeliveryContact&&(player.inventory.gang_intro||0)>0):delivered?action('Ask for invitation','gang-recruit',`data-gang-id="${gang.id}" data-gang-action="deliver"`,available&&atRecruiter):!invited?action('Accept introductory delivery','gang-recruit',`data-gang-id="${gang.id}" data-gang-action="start"`,available&&night&&atRecruiter&&!otherIntroduction):''}</div>${invited?`<div class="gang-join-warning"><strong>A new career. Real consequences.</strong><p>Joining ends your normal job. You keep your home, rent, debts and fines. Night work risks injury, confiscation and police custody. Only one gang at a time.</p><label><input type="checkbox" data-gang-consent="${gang.id}" ${consents.has(gang.id)?'checked':''}> I understand the career change.</label>${action(`Join ${gang.name}`,'gang-recruit',`data-gang-id="${gang.id}" data-gang-action="join" aria-describedby="gang-join-${gang.id}"`,available&&atRecruiter&&consents.has(gang.id))}<small id="gang-join-${gang.id}">${atRecruiter?'Confirm above to join.':'Meet the recruiter in person to join.'}</small></div>`:`<small class="gang-location">${atRecruiter?'Recruiter nearby':recruiter?`${esc(recruiter.name)} · ${esc(building(recruiter.zone)?.name||'Town streets')}`:'Meet the recruiter after dark'}${!night?' · recruitment opens at 20:00':''}</small>`}${problem?`<small class="gang-action-status">${esc(problem)}</small>`:otherIntroduction&&!pending&&!delivered?'<small class="gang-action-status">Finish your other introductory delivery first.</small>':''}</article>`;
  }).join('')}</section>`;
}

export function renderGangCareer(state:WorldState,player:Actor,connected:boolean,workplace=false):string {
  const career=player.gangCareer;if(!career)return '';
  const gang=GANGS[career.gang],faction=state.gangs?.factions[gang.id],night=gangNight(state.minutes);
  const quota=player.gangQuota?.night===gangNightId(state.minutes)?player.gangQuota:{lab:0,sale:0,clash:0};
  const problem=workProblem(state,player,connected),available=!problem;
  const leader=actorById(state,gang.leaderId),props=state.furniture[gang.roomId]||[];
  const atCounter=player.zone===gang.roomId&&props.some(prop=>prop.id===`${gang.roomId}:stash`&&propDistance(player,prop)<=2.5);
  const atLab=player.zone===gang.roomId&&props.some(prop=>prop.id===`${gang.roomId}:lab`&&propDistance(player,prop)<=2.5);
  const atContact=atCounter||near(state,player,leader),mission=player.gangMission;
  const inside=player.zone===gang.roomId,canLeave=interactive(state,player,connected);
  const atStairs=inside&&props.some(prop=>prop.id===`${gang.roomId}:stairs`&&propDistance(player,prop)<=3);
  const raid=!!faction?.raid&&faction.raid.status!=='resolved';
  const untilDawn=(gangNightId(state.minutes)+1)*1440+360-state.minutes;
  const heat=Math.max(0,Math.min(100,Math.round(faction?.heat||0)));
  const warning=faction?.raid?.status==='approaching'?'Raid approaching. Officers are travelling to the secret entrance.':faction?.raid?.status==='searching'?'Police are searching the hideout. Carried contraband can be seized.':heat>=60?'Raid risk. A discovered hideout can be searched; carried contraband can be seized.':heat>=30?'Police attention is rising. Patrols are investigating gang activity.':'Keep an eye on patrols. Witnessed crimes can identify you even at low heat.';
  return `<section class="gang-career" aria-label="Gang career" data-gang-career style="--gang-accent:#${gang.color.toString(16).padStart(6,'0')}"><div class="gang-choice-head"><span class="gang-crest" aria-hidden="true">${gang.id==='malwa'?'M':'S'}</span><div><small>${workplace?'YOUR CURRENT CAREER':'FULL-TIME CREW'}</small><h3>${esc(gang.name)}</h3></div></div><p class="gang-shift">20:00–06:00 · ${night?`Night operations active · ${remaining(untilDawn)} until dawn`:'Crew resting · operations open at 20:00'}</p><div class="gang-income"><span>UP TO<strong>₹2,100</strong>per successful night</span><span>YOUR HOME<strong>${esc(building(player.home)?.name||'Current home')}</strong>Rent and bills continue</span></div><div class="gang-heat"><div><strong>Police heat</strong><span data-gang-heat>${heat}/100</span></div><progress max="100" value="${heat}" aria-label="Gang police heat"></progress><p role="status">${esc(warning)}</p></div>${renderMission(state,player,connected,atContact)}<div class="gang-job-heading"><h4>Tonight’s work</h4><small>Resets at 20:00 · limits span midnight</small></div><div class="gang-resources" aria-label="Shared crew resources"><span>Reward funds <strong>${money(faction?.budget||0)}</strong></span><span>Packages <strong>${Math.max(0,Math.floor(faction?.stock||0))}</strong></span></div><div class="gang-job-list">${(Object.keys(GANG_JOBS) as (keyof typeof GANG_JOBS)[]).map(kind=>{
    const job=GANG_JOBS[kind],used=quota[kind]||0;
    const local=kind==='lab'?atLab:kind==='sale'?atCounter:atContact;
    const reason=problem||(!night?'Opens at 20:00':mission?'Finish or cancel your assignment':used>=job.limit?'Nightly limit reached':raid?'Jobs suspended during the raid':(faction?.budget||0)<job.pay?'Crew reward funds unavailable':kind==='sale'&&(faction?.stock||0)<1?'No packages in stock':!local?kind==='lab'?'Move beside the lab workbench':kind==='sale'?'Collect at the supply counter':'Meet the leader or visit the supply counter':'Ready to accept');
    const enabled=reason==='Ready to accept';
    return `<article class="gang-job" data-gang-job="${kind}"><span class="gang-job-symbol" aria-hidden="true">${kind==='lab'?'⚗':kind==='sale'?'↗':'⚔'}</span><div><h5>${esc(job.name)}</h5><small>${money(job.pay)} · ${kind==='lab'?'20 min at the lab':kind==='sale'?'Meet an assigned buyer':'Fight, then return for payment'}</small><span class="gang-quota" data-gang-quota="${kind}">${used}/${job.limit} jobs used tonight</span><span class="gang-job-status" data-gang-job-status id="gang-status-${kind}">${esc(reason)}</span></div>${action('Accept','gang-job',`data-kind="${kind}" data-gang-action="accept" aria-label="Accept ${esc(job.name)}" aria-describedby="gang-status-${kind}"`,enabled)}</article>`;
  }).join('')}</div><div class="gang-invite-card"><div class="gang-invite-head"><h3>Plan Heist</h3><span>INVITE</span></div><p class="gang-invite-code"><small>Gang app invitation code</small><strong>${esc((player as any).gangApp?.codes?.[career.gang]??Object.values((player as any).gangApp?.codes??{})[0]??'deliver a parcel first')}</strong></p><p>Download the gang app from Play Store (active recharge needed), unlock with this code, choose produce or sell, answer the weekly heist invitation there.</p><div class="gang-button-row"><button type="button" class="btn btn-dark" data-action="app" data-app="playstore">Open Play Store</button><button type="button" class="btn btn-dark" data-action="app" data-app="gangapp">Open gang app</button></div></div><p class="gang-guidance">${problem?esc(problem):!night?'Paid jobs open at 20:00.':mission?'Finish or cancel your current assignment before accepting another.':!atContact&&!atLab?'Visit your underground job counter or lab to accept work.':atLab?'Start lab work here; use the supply counter for selling jobs or meet the leader for clashes.':'Use the supply counter for selling jobs; move beside the lab bench for lab work.'} Packages, buyers and crew funds are limited.</p>${inside?`<div class="gang-button-row gang-station-routes">${route('Find lab workstation',gang.id,'lab')}${route('Find supply counter',gang.id,'stash')}</div>`:''}<div class="gang-button-row">${inside?route('Find exit stairs',gang.id,'stairs'):route('Find secret hatch',gang.id,'entrance')}${inside?action('Leave through hatch','gang-gate',`data-gang-id="${gang.id}" data-gate-action="leave"`,canLeave&&atStairs):action('Enter hideout','gang-gate',`data-gang-id="${gang.id}" data-gate-action="enter"`,available&&player.zone==='town'&&Math.hypot(player.x-gang.entrance.x,player.y-gang.entrance.y)<=2)}</div>${inside&&!atStairs?'<small class="gang-action-status">Move beside the underground stairs to leave.</small>':''}<details class="gang-rules"><summary>Crew, risks and leaving</summary><p>${members(state,gang.id).length} residents share the hideout. Street violence can injure civilians and draw ambulances and police. Membership alone creates no wanted stars; officers need evidence of an offence. Leaving cancels unfinished jobs, without erasing debts or police records.</p>${action('Leave gang career','gang-leave','',canLeave)}</details>${workplace?'<button type="button" class="btn btn-dark btn-full" data-action="app" data-app="underworld">Open Underworld jobs</button><p class="gang-guidance">Leave the gang before applying for a normal career.</p>':''}</section>`;
}

function renderMission(state:WorldState,player:Actor,connected:boolean,atContact:boolean):string {
  const mission=player.gangMission;if(!mission)return '';
  const problem=workProblem(state,player,connected),available=!problem&&gangNight(state.minutes)&&mission.expiresAt>state.minutes;
  const canCancel=interactive(state,player,connected);
  const target=actorById(state,mission.targetId),job=GANG_JOBS[mission.kind],progress=mission.kind==='lab'?Math.min(100,mission.progress/20*100):0;
  const clash=mission.kind==='clash'?state.gangs?.clashes?.find(item=>item.id===mission.clashId):undefined,participation=clash?.participants[player.id];
  const minutes=Math.max(0,participation?.minutes||0),damage=Math.max(0,participation?.damage||0);
  const objectiveComplete=clash?.status==='resolved'&&minutes>=5&&damage>=10&&player.needs.health>25;
  const detail=mission.kind==='lab'?'Stay beside your lab workstation until the batch is complete. Payment follows completed work.':mission.kind==='sale'?`Carry your reserved package to ${target?.name||'the assigned buyer'} and complete the handoff in person.`:'Stay within 10 steps of the assigned clash for 5 minutes, deal at least 10 damage to an assigned rival, and survive. Wait for the fight to end, then return to your leader or supply counter for payment.';
  const clashProgress=mission.kind==='clash'?`<div class="gang-clash-progress" role="status" data-gang-clash-progress><span>${Math.min(5,minutes).toFixed(1)}/5 minutes near clash</span><span>${Math.min(10,Math.floor(damage))}/10 rival damage</span><strong>${clash?.status==='resolved'?objectiveComplete?'Fight ended · return to collect payment':'Fight ended · participation requirements unmet':clash?.status==='fighting'?'Fight active · survive until it ends':'Rivals travelling to the confrontation'}</strong></div>`:'';
  return `<section class="gang-mission" aria-label="Current gang assignment" data-gang-mission><div><small>ASSIGNMENT IN PROGRESS</small><h4>${esc(job.name)} · ${money(mission.reward)}</h4></div><p>${esc(detail)}</p><small class="gang-deadline">${mission.expiresAt>state.minutes?`${remaining(mission.expiresAt-state.minutes)} to finish before dawn`:'Assignment expired'} · game time</small>${mission.kind==='lab'?`<progress max="100" value="${progress}" aria-label="Lab task progress"></progress><small>${Math.min(20,Math.floor(mission.progress))}/20 minutes complete</small>`:''}${clashProgress}<div class="gang-button-row">${mission.kind==='lab'?route('Find lab workstation',mission.gang,'lab'):mission.kind==='clash'?action(clash?.status==='resolved'?'Return to gang contact':'Find confrontation','gang-clash-route'):target?targetRoute('Find buyer',target.id):''}${mission.kind==='clash'&&clash?.status!=='resolved'?action('Attack nearby rival','gang-strike','',available&&!!gangClashTarget(state,player)):''}${mission.kind!=='lab'?action(mission.kind==='sale'?'Complete handoff':'Claim clash payment','gang-job',`data-gang-action="complete" data-kind="${mission.kind}"`,available&&(mission.kind==='sale'?near(state,player,target)&&(player.inventory.gang_drugs||0)>0:atContact&&!!objectiveComplete)):''}${action('Cancel assignment','gang-job','data-gang-action="cancel"',canCancel)}</div><small class="gang-cancel-note">Cancelling pays no reward and still uses tonight's job allowance.</small>${problem?`<small class="gang-action-status">${esc(problem)}${canCancel?' You can still cancel this assignment.':''}</small>`:''}</section>`;
}
