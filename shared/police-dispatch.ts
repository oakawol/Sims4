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
