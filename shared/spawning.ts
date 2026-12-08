import type { Point, Prop } from './types';
import { building, TOWN } from './world';
import { findPath, isOpen, standAt } from './pathfinding';

/** Recover old saves and choose an open, uncrowded arrival without changing rooms. */
export function safePosition(zone:string,preferred:Point,props:Prop[],occupied:Point[]=[]):Point {
  const room=building(zone),width=zone==='town'?TOWN.width:room?.interior.width||24,height=zone==='town'?TOWN.height:room?.interior.height||18;
  const origin=Number.isFinite(preferred.x)&&Number.isFinite(preferred.y)?preferred:zone==='town'?{x:50,y:30}:room?.interior.spawn||{x:12,y:16};
  const entrance=room&&standAt(zone,room.interior.spawn,props);
  const reachable=(point:Point)=>isOpen(zone,point.x,point.y,props)&&(!entrance||findPath(zone,entrance,point,props).length>0);
  const clear=(point:Point)=>reachable(point)&&occupied.every(other=>Math.hypot(point.x-other.x,point.y-other.y)>=.9);
  if(clear(origin))return {x:origin.x,y:origin.y};
  let fallback:Point|undefined;
  const center={x:Math.max(1,Math.min(width-2,Math.round(origin.x))),y:Math.max(1,Math.min(height-2,Math.round(origin.y)))};
  for(let radius=0;radius<=Math.max(width,height);radius++){
    const candidates:Point[]=[];
    for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
      if(Math.max(Math.abs(dx),Math.abs(dy))!==radius)continue;
      const point={x:center.x+dx,y:center.y+dy};
      if(isOpen(zone,point.x,point.y,props))candidates.push(point);
    }
    candidates.sort((a,b)=>Math.hypot(a.x-origin.x,a.y-origin.y)-Math.hypot(b.x-origin.x,b.y-origin.y));
    fallback??=candidates.find(reachable);
    const available=candidates.find(clear);if(available)return available;
  }
  return fallback||{...origin};
}
