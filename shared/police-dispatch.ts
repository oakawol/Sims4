import type { Actor, Point, WorldState } from './types';
export type PoliceSeverity='minor'|'standard'|'severe';
export const POLICE_DISPATCH_CAP:Record<PoliceSeverity,number>={minor:2,standard:3,severe:4};
export const isPoliceService=(a:Actor)=>/police|sergeant|inspector|z\+ security/i.test(a.job);
export function backfillPoliceWeapons(state:WorldState){
  for(const a of [...Object.values(state.npcs),...Object.values(state.players)])
    if(isPoliceService(a)){a.inventory.pistol=Math.max(1,a.inventory.pistol||0);a.inventory.ammo=Math.max(18,a.inventory.ammo||0);}
}
/** Capped dispatch: severity cap, never more than half the on-duty force,
 *  nearest available officers first. Returns newly assigned officers. */
export function dispatchPolice(state:WorldState,opts:{incidentId:string;point:Point;severity:PoliceSeverity;onDuty:(a:Actor)=>boolean;available?:(a:Actor)=>boolean;already?:string[]}):Actor[]{
  backfillPoliceWeapons(state);
  const officers=Object.values(state.npcs).filter(isPoliceService);
  const onDuty=officers.filter(opts.onDuty);
  const cap=Math.min(POLICE_DISPATCH_CAP[opts.severity],Math.floor(onDuty.length/2));
  const already=(opts.already||[]).filter(id=>state.npcs[id]);
  const room=Math.max(0,cap-already.length);
  if(!room)return[];
  const pos=(o:Actor)=>o.zone==='town'?o:{x:o.x,y:o.y};
  const picked=onDuty.filter(o=>!already.includes(o.id)&&!o.assignedIncident&&(opts.available?opts.available(o):true))
    .sort((a,b)=>Math.hypot(pos(a).x-opts.point.x,pos(a).y-opts.point.y)-Math.hypot(pos(b).x-opts.point.x,pos(b).y-opts.point.y))
    .slice(0,room);
  for(const o of picked)o.assignedIncident=opts.incidentId;
  return picked;
}
export function releasePoliceDispatch(state:WorldState,incidentId:string){
  for(const o of Object.values(state.npcs))if(o.assignedIncident===incidentId)delete o.assignedIncident;
}

const EMERGENCY_ACTIVITY=/pursu|armed engagement|responding to gang clash|handcuff|arrest|escort.*suspect|booking|rescu|stretcher|loading patient|firefight|extinguish|medical emergency|ambulance.*patient/i;
export const isEmergencyResponder=(a:Actor)=>isPoliceService(a)||/paramedic|firefighter/i.test(a.job);
/** Active emergency duty lock: assigned incident still unresolved, medical
 *  patient in care, incident responder, police team member, or emergency
 *  activity. Sleep/off-shift routines must not override while locked. */
export function hasActiveEmergencyLock(actor:Actor,state:WorldState):boolean{
  if(!isEmergencyResponder(actor))return false;
  if(actor.medicalIncidentId)return true;
  if(actor.assignedIncident){
    const inc=state.incidents?.find(i=>i.id===actor.assignedIncident);
    if(!inc||!['resolved','treated','extinguished'].includes(inc.status))return true;
  }
  if(state.incidents?.some(i=>i.responderId===actor.id&&!['resolved','treated','extinguished'].includes(i.status)))return true;
  if(state.policeTeams?.some(t=>t.officerIds.includes(actor.id)))return true;
  return EMERGENCY_ACTIVITY.test(actor.activity||'');
}
/** Relief handover: tired/off-shift locked officer transfers assigned
 *  incident to nearest fresh on-duty unassigned officer. Returns relief. */
export function reliefHandover(state:WorldState,officer:Actor,opts:{onDuty:(a:Actor)=>boolean;available?:(a:Actor)=>boolean;maxDistance?:number}):Actor|undefined{
  if(!officer.assignedIncident)return undefined;
  const tired=!opts.onDuty(officer)||officer.needs.energy<15;
  if(!tired)return undefined;
  const relief=Object.values(state.npcs).filter(o=>o.id!==officer.id&&isPoliceService(o)&&opts.onDuty(o)&&!o.assignedIncident&&o.needs.energy>=30&&o.needs.health>30&&o.jailUntil<=state.minutes&&o.hospitalUntil<=state.minutes&&(opts.available?opts.available(o):true))
    .sort((a,b)=>Math.hypot(a.x-officer.x,a.y-officer.y)-Math.hypot(b.x-officer.x,b.y-officer.y))[0];
  if(!relief||Math.hypot(relief.x-officer.x,relief.y-officer.y)>(opts.maxDistance??80))return undefined;
  relief.assignedIncident=officer.assignedIncident;delete officer.assignedIncident;
  relief.activity='Police responding to incident - relief handover';officer.activity='Relieved from emergency duty - heading home';
  return relief;
}
