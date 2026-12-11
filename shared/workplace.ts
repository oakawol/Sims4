import type { Actor, Point, Prop, Role, WorldState } from './types';
import { building, CAREERS } from './world';
import { onShift, propDistance } from './work';
import { findPath, isOpen } from './pathfinding';
import { deliveryVehicleProblem } from './vehicle-economy';
import { remoteWorkStatus } from './remote-work';
import { flatForActor, isApartmentBuilding } from './flats';

const STATIONS: Record<Role, readonly string[]> = {
  coder: ['desk'], barista: ['counter','espresso','stove'], shop: ['counter','shelf','workbench'],
  courier: ['desk','counter','workbench'], mechanic: ['workbench','vehicle'],
  police: ['desk','counter'], paramedic: ['medical','counter'], firefighter: ['workbench','vehicle'],
  bartender: ['counter','espresso'], teacher: ['counter','desk'],
};
export interface WorkplaceStatus {
  ready: boolean; reason: string; label: string;
  action: 'task' | 'collect' | 'handoff' | 'field' | 'none';
  destination?: string; station?: Prop; targetId?: string;
}
/** The same station rules drive prop interaction, contextual hints, and the phone task button. */
export function isWorkstation(actor: Actor, prop: Prop, zone = actor.zone): boolean {
  if (!actor.role || !CAREERS[actor.role]) return false;
  if (actor.role === 'coder' && zone === actor.home) return ['desk','computer','laptop'].includes(prop.kind);
  if (actor.role === 'courier' && actor.delivery) return zone === actor.delivery && prop.kind === 'counter';
  if (actor.role === 'teacher') return ['school','college'].includes(zone) && /podium/i.test(prop.name);
  return zone === (actor.workplace || CAREERS[actor.role].buildingId) && STATIONS[actor.role].includes(prop.kind);
}
/** Choose an open edge of a station that can actually be reached from the current room or entrance. */
export function workstationApproach(state: WorldState, actor: Actor, prop: Prop, zone = prop.id.split(':')[0]): Point | undefined {
  const room=building(zone);if(!room)return undefined;
  const props=state.furniture[zone]||room.interior.props,from=actor.zone===zone?actor:room.interior.spawn;
  const points:Point[]=[],w=prop.w||1,h=prop.h||1;
  for(const fraction of [.5,.15,.85]){
    points.push({x:prop.x+w*fraction,y:prop.y+h+.8},{x:prop.x+w*fraction,y:prop.y-.8},
      {x:prop.x-.8,y:prop.y+h*fraction},{x:prop.x+w+.8,y:prop.y+h*fraction});
  }
  const open=points.filter(p=>isOpen(zone,p.x,p.y,props));
  const reachable=(origin:Point)=>[...open].sort((a,b)=>Math.hypot(a.x-origin.x,a.y-origin.y)-Math.hypot(b.x-origin.x,b.y-origin.y))
    .find(p=>findPath(zone,origin,p,props).length>0);
  // An actor whose zone was set before their coordinates were moved into
  // the room (stale coords from the previous zone, an old save, a teleport)
  // can path to nothing from where they nominally stand. The approach edge
  // only has to be reachable from the room entrance, so retry from spawn
  // instead of reporting that the workstation has no usable side.
  return reachable(from)??(from===room.interior.spawn?undefined:reachable(room.interior.spawn));
}
export function workplaceStatus(actor: Actor, state: WorldState): WorkplaceStatus {
  const job = actor.role && CAREERS[actor.role];
  if (!job) return { ready:false,reason:'Apply for a job in WorkPlace first.',label:'Apply for a job',action:'none' };
  const remote = remoteWorkStatus(actor,state.minutes);
  const atHome = actor.role==='coder' && actor.zone===actor.home;
  const homeWork = atHome && (remote.today || remote.remaining>0);
  const destination = homeWork ? actor.home : actor.role === 'courier' && actor.delivery ? actor.delivery : actor.role === 'teacher' && ['school','college'].includes(actor.zone) ? actor.zone : actor.workplace || job.buildingId;
  const props = state.furniture[destination] || building(destination)?.interior.props || [];
  const ownFlat = isApartmentBuilding(destination) && actor.home === destination
    ? flatForActor(actor, props, [...Object.values(state.npcs), ...Object.values(state.players)]) : undefined;
  const station = props.filter(p=>isWorkstation(actor,p,destination) && (!ownFlat || !p.flatId || p.flatId === ownFlat.id))
    .sort((a,b)=>propDistance(actor,a)-propDistance(actor,b))[0];
  const action = actor.role === 'courier' ? actor.delivery ? 'handoff' : 'collect' : 'task';
  const label = homeWork ? remote.today ? 'Do home work task' : 'Start work from home' : action === 'collect' ? 'Collect parcel' : action === 'handoff' ? 'Hand over parcel' : 'Do work task';
  const result: WorkplaceStatus = { ready:false,reason:'',label,action,destination,station };
  const blocked = (reason: string) => ({ ...result,reason });
  if (state.speed<=0) return blocked('The shared town is paused. Ask the host to resume.');
  if (actor.jailUntil>state.minutes) return blocked('You are serving your sentence at the police station.');
  if (actor.hospitalUntil>state.minutes || actor.needs.health<6) return blocked('You are receiving emergency medical care.');
  if ((actor.intoxication?.blackoutUntil||0)>state.minutes || (actor.intoxication?.level||0)>=45) return blocked('Sober up before starting work.');
  if (actor.vehicle) return blocked('Leave your vehicle before starting a work task.');
  if (actor.taskUntil) return blocked('Finish your current task. Stay beside your workstation until it is complete.');
  if (!onShift(actor,state.minutes)) return blocked(`Your shift is ${clock((actor.shift||job.shift)[0])}–${clock((actor.shift||job.shift)[1])} on your working days.`);
  if (actor.needs.energy<12 || actor.needs.hunger<10) return blocked('Eat and rest before working.');
  const count=actor.workDay===Math.floor(state.minutes/1440)?actor.workCount||0:0;
  if (count>=6) return blocked('Daily paid task quota complete. You have earned a full day’s wages.');
  if (atHome && !homeWork) return blocked('You have used both work-from-home days this week (2/2). Report to Narmada Tech; the allowance resets on Monday.');
  if (actor.role==='courier' && actor.delivery) {
    const vehicleProblem=deliveryVehicleProblem(state,actor);if(vehicleProblem)return blocked(vehicleProblem);
    if (actor.zone!==actor.delivery) return blocked(`Deliver the parcel inside ${building(actor.delivery)?.name||actor.delivery}.`);
    if (!station || propDistance(actor,station)>2.5) return blocked('Hand the parcel over at the shop counter.');
    return { ...result,ready:true,reason:`Hand over your parcel at ${station.name}. Stay here until it is accepted.` };
  }
  if (actor.zone!==destination && !homeWork) {
    if (actor.zone!=='town' || !['police','paramedic','firefighter'].includes(actor.role!)) return blocked(`Clock in at ${building(destination)?.name||destination}.`);
    result.action='field'; result.station=undefined;
    if (actor.role==='paramedic') {
      const victim=[...Object.values(state.npcs),...Object.values(state.players)].find(a=>a.id!==actor.id && a.zone==='town' && a.needs.health>0 && a.needs.health<35 && !a.hospitalUntil && !a.jailUntil && Math.hypot(a.x-actor.x,a.y-actor.y)<4);
      if (!victim) return { ...result,reason:'Find an injured resident nearby, or inspect equipment at the hospital.' };
      return { ...result,ready:true,targetId:victim.id,reason:`Treat ${victim.name}. Stay nearby until treatment is complete.` };
    }
    if (actor.role==='firefighter') {
      const fire=state.incidents.find(i=>i.kind==='fire' && i.zone==='town' && !['resolved','extinguished'].includes(i.status) && Math.hypot(i.x-actor.x,i.y-actor.y)<5);
      if (!fire) return { ...result,reason:'Move near an active fire, or inspect fire equipment at the station.' };
      return { ...result,ready:true,targetId:fire.id,reason:'Respond to the nearby fire. Stay here until the task is complete.' };
    }
    return { ...result,ready:true,reason:'Ready to patrol and check local incidents.' };
  }
  if (!station || propDistance(actor,station)>2.5) return blocked(station?`Move next to ${station.name} to start the task.`:'This workplace needs a suitable workstation before you can work.');
  return { ...result,ready:true,reason:homeWork ? `Ready at your home laptop. ${remote.used}/2 home days used this week.${remote.today?' This day is already counted.':' Starting uses one home day.'} Finish a task for email verification.` : action==='collect'?`Collect a parcel from ${station.name}, then deliver it to the marked shop.`:`Ready at ${station.name}. Press E, Space or the task button.` };
}
const clock=(minute:number)=>`${String(Math.floor(minute/60)).padStart(2,'0')}:${String(minute%60).padStart(2,'0')}`;
