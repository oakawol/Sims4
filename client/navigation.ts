import type { Actor, Point, Prop, WorldState } from '../shared/types';
import { building, TOWN } from '../shared/world';
import { GANGS } from '../shared/gang-world';
import { findPath, standAt } from '../shared/pathfinding';
import { isWorkstation, workplaceStatus, workstationApproach } from '../shared/workplace';
import { SECRET_ENTRANCE, nightLockState } from '../shared/underworld';

export interface Waypoint extends Point {
  zone?: string;
  buildingId?: string;
  label?: string;
  kind?: 'pin' | 'place' | 'home' | 'work' | 'delivery' | 'resident' | 'vehicle' | 'pet' | 'underworld';
  targetId?: string;
  followJob?: boolean;
  meetingPoint?: boolean;
}
export interface NavigationView {
  zone: string; title: string; width: number; height: number;
  player: Point & { facing: string }; props: Prop[];
  residents: Point[]; vehicles: Point[];
  home?: Point; work?: Point; delivery?: Point; waypoint?: Point; waypointLabel?: string;
  route: Point[]; instruction: string; distance?: number; hasWaypoint: boolean;
  homeWaypoint?: Waypoint; workWaypoint?: Waypoint;
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const place = (id: string) => building(id);
const gangRoom = (id:string) => Object.values(GANGS).find(gang=>gang.roomId===id);
const knownGangRoom = (player:Actor,id:string) => {
  const gang=gangRoom(id);
  return !gang || player.gangCareer?.gang===gang.id || !!player.discoveredGangs?.includes(gang.id);
};
const workDestination = (player:Actor,state:WorldState) => player.gangCareer ? GANGS[player.gangCareer.gang].roomId
  : player.delivery || (player.workplace ? workplaceStatus(player,state).destination || player.workplace : '');

export function buildingWaypoint(id: string, kind: Waypoint['kind'] = 'place'): Waypoint | undefined {
  const b = place(id);
  return b ? { ...b.door, zone: 'town', buildingId: id, label: b.name, kind } : undefined;
}

/** The hidden dealer is reached from the alley, never the public shop door. */
export function underworldWaypoint(): Waypoint {
  return { ...SECRET_ENTRANCE, zone: 'town', label: '💀 Rang Tailors · secret side gate', kind: 'underworld' };
}

/** Route to a real concealed hatch; authorization is always checked by the server. */
export function gangWaypoint(id:string):Waypoint|undefined {
  const gang=Object.values(GANGS).find(gang=>gang.id===id);
  return gang?{...gang.entrance,zone:'town',buildingId:gang.roomId,label:`${gang.name} · concealed hatch`,kind:'underworld'}:undefined;
}

/** Interior destinations stay in room coordinates and use a reachable approach. */
export function gangStationWaypoint(state:WorldState,player:Actor,id:string,station:'lab'|'stash'|'stairs'):Waypoint|undefined {
  const gang=Object.values(GANGS).find(gang=>gang.id===id);
  if(!gang||!knownGangRoom(player,gang.roomId))return;
  const room=place(gang.roomId)!,props=state.furniture[gang.roomId]||room.interior.props;
  const prop=props.find(prop=>prop.id===`${gang.roomId}:${station}`);
  if(!prop)return;
  const point=station==='stairs'?{x:prop.x+(prop.w||1)/2,y:prop.y+(prop.h||1)/2}:workstationApproach(state,player,prop,gang.roomId);
  return point?{...point,zone:gang.roomId,kind:'pin',label:prop.name}:undefined;
}

/** Room coordinates belong to that room; the town projection is its entrance. */
export function townPoint(point: Point & { zone?: string }): Point | undefined {
  if ((point.zone || 'town') === 'town') return { x: point.x, y: point.y };
  const door = place(point.zone!)?.door;
  return door ? { ...door } : undefined;
}

export function resolveWaypoint(input: Waypoint | undefined, state: WorldState, player: Actor): Waypoint | undefined {
  if (!input) return;
  let waypoint = { ...input };
  if (waypoint.followJob) {
    const destination = workDestination(player,state);
    const next = buildingWaypoint(destination, player.delivery ? 'delivery' : 'work');
    if (!(player.role || player.gangCareer) || !next) return;
    waypoint = { ...next, followJob: true };
  } else if (waypoint.targetId) {
    const target = waypoint.kind === 'resident' ? state.npcs[waypoint.targetId] || state.players[waypoint.targetId]
      : waypoint.kind === 'vehicle' ? state.vehicles.find(v => v.id === waypoint.targetId)
      : waypoint.kind === 'pet' ? state.animals.find(a => a.id === waypoint.targetId) : undefined;
    if (!target) return;
    if (!knownGangRoom(player, target.zone)) {
      // Recruiters have a public street rendezvous even while resting in a
      // private base. Keep tracking them without disclosing that room.
      const recruiter = waypoint.kind === 'resident' && Object.values(GANGS).find(gang => gang.recruiterId === target.id);
      if (!recruiter) return;
      waypoint = { ...waypoint, ...recruiter.entrance, zone: 'town', label: `${target.name} · street meeting point`, buildingId: undefined, meetingPoint: true };
    } else {
      waypoint = { ...waypoint, x: target.x, y: target.y, zone: target.zone, label: target.name, buildingId: undefined, meetingPoint: undefined };
    }
  }
  const zone = waypoint.zone || 'town', room = place(zone);
  if(!knownGangRoom(player,waypoint.buildingId||zone))return;
  const width = zone === 'town' ? TOWN.width : room?.interior.width;
  const height = zone === 'town' ? TOWN.height : room?.interior.height;
  if (!width || !height || !Number.isFinite(waypoint.x) || !Number.isFinite(waypoint.y)
    || waypoint.x < 0 || waypoint.y < 0 || waypoint.x > width || waypoint.y > height) return;
  return { ...waypoint, zone, label: waypoint.label || place(waypoint.buildingId || '')?.name || 'Marked pin' };
}

const routes = new Map<string, Point[]>();
function walkingRoute(zone: string, from: Point, to: Point, props: Prop[]): Point[] {
  const goal = standAt(zone, to, props);
  const key = JSON.stringify([zone, from.x, from.y, goal.x, goal.y,
    zone === 'town' ? '' : props.map(p => [p.id, p.kind, p.x, p.y, p.w, p.h])]);
  let path = routes.get(key);
  if (!path) {
    path = findPath(zone, from, goal, props);
    if (routes.size > 100) routes.clear();
    routes.set(key, path);
  }
  return path.length ? [{ x: from.x, y: from.y }, ...path] : [];
}

function workstation(state: WorldState, player: Actor, waypoint: Waypoint): Point | undefined {
  const room = place(player.zone);
  if (!room || waypoint.buildingId !== player.zone) return;
  if(waypoint.kind==='underworld'&&gangRoom(room.id)){
    const stairs=(state.furniture[player.zone]||room.interior.props).find(prop=>prop.kind==='gangStairs');
    return stairs?{x:stairs.x+(stairs.w||1)/2,y:stairs.y+(stairs.h||1)/2}:room.interior.spawn;
  }
  if (waypoint.kind !== 'work' && waypoint.kind !== 'delivery') return { x: player.x, y: player.y };
  const props = state.furniture[player.zone] || room.interior.props;
  if(player.gangCareer && room.id===GANGS[player.gangCareer.gang].roomId){
    const station=props.find(prop=>prop.id.endsWith(player.gangMission?.kind==='lab'?':lab':':stash'));
    return station?workstationApproach(state,player,station,player.zone):undefined;
  }
  const stations = props.filter(p => isWorkstation(player, p, player.zone)).sort((a, b) => distance(a, player) - distance(b, player));
  for (const station of stations) {
    const approach = workstationApproach(state, player, station, player.zone);
    if (approach) return approach;
  }
}

/** All displays use this same zone-aware destination and collision-aware next leg. */
export function navigationView(state: WorldState, player: Actor, input?: Waypoint): NavigationView {
  const room = place(player.zone), indoors = player.zone !== 'town';
  const props = indoors ? state.furniture[player.zone] || room?.interior.props || [] : [];
  const waypoint = resolveWaypoint(input, state, player);
  const homeWaypoint = buildingWaypoint(player.home, 'home');
  const destination = workDestination(player,state);
  const hasWork=!!(player.role||player.gangCareer);
  const workWaypoint = hasWork ? buildingWaypoint(destination, player.delivery ? 'delivery' : 'work') : undefined;
  if (workWaypoint) workWaypoint.followJob = true;
  const localPlace = (id: string): Point | undefined => indoors
    ? id === player.zone ? { ...room!.interior.spawn } : undefined : place(id)?.door;
  const view: NavigationView = {
    zone: player.zone, title: room?.name || 'Rajwada / Sarafa',
    width: indoors ? room?.interior.width || 24 : TOWN.width,
    height: indoors ? room?.interior.height || 18 : TOWN.height,
    player: { x: player.x, y: player.y, facing: player.facing }, props,
    residents: [...Object.values(state.npcs), ...Object.values(state.players).filter(a => a.id !== player.id && a.online !== false)].filter(a => a.zone === player.zone),
    vehicles: state.vehicles.filter(v => v.zone === player.zone),
    home: localPlace(player.home), work: hasWork ? indoors && destination === player.zone
      ? workstation(state, player, buildingWaypoint(destination, 'work')!) : localPlace(destination) : undefined,
    delivery: player.delivery ? indoors && player.delivery === player.zone
      ? workstation(state, player, buildingWaypoint(player.delivery, 'delivery')!) : localPlace(player.delivery) : undefined,
    route: [], instruction: indoors ? 'Inside · expand for town map' : 'Mark a pin or choose Home / Work',
    hasWaypoint: !!waypoint, homeWaypoint, workWaypoint
  };
  if (!waypoint) return view;
  view.waypointLabel = waypoint.kind === 'delivery' ? 'Delivery · ' + waypoint.label
    : waypoint.kind === 'work' ? 'Work · ' + waypoint.label : waypoint.label;
  const sameBuilding = waypoint.zone === 'town' && waypoint.buildingId === player.zone;
  let target: Point | undefined;
  let verb = '';
  if (waypoint.zone === player.zone) target = waypoint;
  else if (sameBuilding) {
    target = workstation(state, player, waypoint);
    verb = waypoint.kind === 'underworld'&&gangRoom(player.zone)?'Follow the route to exit stairs':waypoint.kind === 'work' ? 'Use your workstation' : waypoint.kind === 'delivery' ? 'Hand over at the counter' : 'Destination reached';
  } else if (indoors) {
    target = props.find(p => p.id === 'exit' || p.id.endsWith(':exit')) || room?.interior.spawn;
    verb = 'Exit to street';
  } else {
    target = townPoint(waypoint);
    verb = waypoint.zone !== 'town' || waypoint.buildingId ? 'Enter at the marked door' : 'Follow the marked route';
  }
  if (!target) { view.instruction = sameBuilding ? 'No reachable workstation in this room' : 'Destination unavailable'; return view; }
  view.waypoint = { x: target.x, y: target.y };
  view.route = walkingRoute(player.zone, player, target, props);
  view.distance = view.route.length ? view.route.slice(1).reduce((sum, p, i) => sum + distance(p, view.route[i]), 0) : undefined;
  const near = distance(player, standAt(player.zone, target, props)) < 1.7;
  if (near) view.instruction = indoors && !sameBuilding && waypoint.zone !== player.zone ? 'E · Exit to street'
    : sameBuilding ? verb : !indoors && (waypoint.zone !== 'town' || waypoint.buildingId) ? 'E · Enter destination' : 'Destination reached';
  else view.instruction = view.route.length ? verb || 'Follow the marked route' : 'No walking route to this pin';
  if (waypoint.kind === 'underworld' && player.zone === 'town') view.instruction = waypoint.buildingId?.startsWith('gang_')
    ? near?'E · Use the concealed hatch':'Follow the route to the concealed hatch'
    : near ? 'E · Enter the secret side gate' : 'Follow the alley beside Rang Tailors';
  else if(player.zone==='town'&&waypoint.buildingId&&gangRoom(waypoint.buildingId))view.instruction=near?'E · Use the concealed hatch':'Follow the route to the concealed hatch';
  else if(sameBuilding&&waypoint.kind==='underworld'&&gangRoom(player.zone))view.instruction=near?'E · Climb to the concealed street hatch':'Follow the route to exit stairs';
  else if (near && !indoors && waypoint.buildingId && nightLockState(state,waypoint.buildingId,player).locked) view.instruction = 'Locked for the night · E to pick lock with a carried tool';
  if (waypoint.meetingPoint && player.zone === 'town') view.instruction = 'Street meeting point · recruitment 20:00–06:00';
  return view;
}
