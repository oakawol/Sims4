import { TOWN, building } from './world';
import type { Point, Prop } from './types';
import { entranceConnection } from './streets';

const key = (x:number,y:number) => y*256+x;
const GRID_STRIDE=256;
function segmentDistance(p:Point,a:Point,b:Point){const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}
export function closestOnRoad(p:Point){let best={x:p.x,y:p.y},dist=Infinity;for(const r of TOWN.roads)for(let i=1;i<r.points.length;i++){const a=r.points[i-1],b=r.points[i],dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1))),q={x:a.x+t*dx,y:a.y+t*dy},d=Math.hypot(p.x-q.x,p.y-q.y);if(d<dist){best=q;dist=d;}}return best;}
const doorPaths=TOWN.buildings.map(b=>({a:b.door,b:entranceConnection(b)||closestOnRoad(b.door)}));
// Static terrain costs are computed once. Player collision remains free on grass;
// only NPC route selection prefers the irregular roads, sidewalks and entrances.
const townWalkCosts=new Float32Array(GRID_STRIDE*TOWN.height).fill(2.8);
const townDriveCells=new Uint8Array(GRID_STRIDE*TOWN.height);
for(let y=1;y<TOWN.height;y++)for(let x=1;x<TOWN.width;x++){
  const p={x,y};let cost=2.8;
  for(const r of TOWN.roads)for(let i=1;i<r.points.length;i++){const d=segmentDistance(p,r.points[i-1],r.points[i]);if(d<=r.width/2-.7)townDriveCells[key(x,y)]=1;if(d<=r.width/2)cost=Math.min(cost,1.12);else if(d<=r.width/2+1.3)cost=1;}
  if(cost>1.05&&doorPaths.some(v=>segmentDistance(p,v.a,v.b)<1))cost=1.05;
  townWalkCosts[key(x,y)]=cost;
}
export function townWalkCost(p:Point):number{return townWalkCosts[key(Math.round(p.x),Math.round(p.y))]||2.8;}
/** A vehicle keeps its body inside the carriageway, including between grid nodes. */
export function isRoadPoint(p:Point):boolean {
  return isOpen('town',p.x,p.y)&&TOWN.roads.some(r=>r.points.slice(1).some((b,i)=>segmentDistance(p,r.points[i],b)<=r.width/2-.7+1e-6));
}

type Node={x:number;y:number;g:number;f:number};
class Heap{
  values:Node[]=[];
  push(n:Node){const a=this.values;a.push(n);let i=a.length-1;while(i){const p=(i-1)>>1;if(a[p].f<=n.f)break;a[i]=a[p];i=p;}a[i]=n;}
  pop():Node|undefined{const a=this.values;if(!a.length)return;const first=a[0],last=a.pop()!;if(a.length){let i=0;while(i*2+1<a.length){let c=i*2+1;if(c+1<a.length&&a[c+1].f<a[c].f)c++;if(a[c].f>=last.f)break;a[i]=a[c];i=c;}a[i]=last;}return first;}
}
const townRoutes=new Map<string,Point[]>();
/** Street props occupy their footprint when a caller supplies the town prop layer.
 *  Callers that omit props (for example the free player movement plane) keep the
 *  existing grass collision contract. */
const solidTownProp=(prop:Prop)=>!['chair','plant','cell','loot','secretGate','gangStairs','dancefloor'].includes(prop.kind);
export function isOpen(zone:string,x:number,y:number,props?:Prop[]):boolean {
  if (!Number.isFinite(x)||!Number.isFinite(y)) return false;
  if (zone==='town') return x>.5&&y>.5&&x<TOWN.width-.5&&y<TOWN.height-.5
    &&!TOWN.buildings.some(b=>x>b.x-.25&&x<b.x+b.w+.25&&y>b.y-.25&&y<b.y+b.h+.25)
    &&!(props||[]).some(p=>solidTownProp(p)&&x>=p.x-.3&&x<p.x+(p.w||1)-.1&&y>=p.y-.3&&y<p.y+(p.h||1)-.1);
  const b=building(zone); if(!b||x<1||y<1||x>b.interior.width-2||y>b.interior.height-1.1) return false;
  return !(props||b.interior.props).some(p=>!['door','chair','plant','cell','loot','secretGate','gangStairs','dancefloor'].includes(p.kind)&&x>=p.x-.3&&x<p.x+(p.w||1)-.1&&y>=p.y-.3&&y<p.y+(p.h||1)-.1);
}
/** A jailed resident may walk only within the open footprint of the police holding cell. */
export function isOpenHoldingCell(x:number,y:number,props?:Prop[]):boolean {
  const cell=(props||building('police')?.interior.props||[]).find(prop=>prop.kind==='cell');
  if(!cell)return false;
  const inset=.25;
  return x>=cell.x+inset&&x<=cell.x+(cell.w||1)-inset
    &&y>=cell.y+inset&&y<=cell.y+(cell.h||1)-inset
    &&isOpen('police',x,y,props);
}
export function standAt(zone:string,target:Point,props?:Prop[]):Point {
  if(isOpen(zone,target.x,target.y,props))return target;
  for(let r=1;r<5;r++)for(const o of [{x:0,y:r},{x:r,y:0},{x:-r,y:0},{x:0,y:-r}])if(isOpen(zone,target.x+o.x,target.y+o.y,props))return{x:target.x+o.x,y:target.y+o.y};
  return building(zone)?.interior.spawn||target;
}
export function findPath(zone:string,from:Point,to:Point,props?:Prop[],driving=false):Point[] {
  const drive=driving&&zone==='town';
  const goal=drive?{...to}:standAt(zone,to,props);
  const openAt=(x:number,y:number)=>isOpen(zone,x,y,props)&&(!drive||townDriveCells[key(Math.round(x),Math.round(y))]===1);
  if(!openAt(goal.x,goal.y)||drive&&(!isRoadPoint(from)||!isRoadPoint(goal)))return[];
  if(Math.hypot(from.x-goal.x,from.y-goal.y)<.8&&lineOfSight(zone,from,goal,props))return[{...goal}];
  const gridAnchor=(p:Point):Point|undefined=>{const candidates:Point[]=[];for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const q={x:Math.round(p.x)+dx,y:Math.round(p.y)+dy};if(openAt(q.x,q.y)&&lineOfSight(zone,p,q,props))candidates.push(q);}return candidates.sort((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0];};
  const start=gridAnchor(from),end=gridAnchor(goal);if(!start||!end)return[];
  const sx=start.x,sy=start.y,tx=end.x,ty=end.y;
  // Street furniture is optional for callers. A path computed on the free
  // movement plane cannot be reused for a pet walking around solid street props.
  const terrain=zone==='town'&&props?.length?JSON.stringify(props.filter(solidTownProp).map(p=>[p.kind,p.x,p.y,p.w,p.h])):'';
  const routeKey=`${drive?'drive':'walk'}:${sx},${sy}:${tx},${ty}:${terrain}`;
  const cached=zone==='town'?townRoutes.get(routeKey):undefined;
  if(cached)return[{...start},...cached.map(p=>({...p})),{...goal}];
  const open=new Heap();open.push({x:sx,y:sy,g:0,f:Math.abs(sx-tx)+Math.abs(sy-ty)});
  const previous=new Map<number,Point>();const cost=new Map<number,number>([[key(sx,sy),0]]);let iterations=0;
  while(open.values.length&&iterations++<30000){
    const cur=open.pop()!;if(cur.g>(cost.get(key(cur.x,cur.y))??Infinity))continue;
    if(cur.x===tx&&cur.y===ty){
      const nodes:Point[]=[];let node:Point=cur;while(node.x!==sx||node.y!==sy){nodes.push({x:node.x,y:node.y});const prev=previous.get(key(node.x,node.y));if(!prev)return[];node=prev;}nodes.reverse();
      if(zone==='town'){if(townRoutes.size>=1200)townRoutes.delete(townRoutes.keys().next().value!);townRoutes.set(routeKey,nodes);}
      return[{...start},...nodes,{...goal}];
    }
    for(const[dX,dY]of[[1,0],[-1,0],[0,1],[0,-1]]){
      const x=cur.x+dX,y=cur.y+dY;if(!openAt(x,y))continue;
      const g=cur.g+(!drive&&zone==='town'?townWalkCosts[key(x,y)]:1),k=key(x,y);if(g>=(cost.get(k)??Infinity))continue;
      cost.set(k,g);previous.set(k,cur);open.push({x,y,g,f:g+Math.abs(x-tx)+Math.abs(y-ty)});
    }
  }
  return [];
}
export function lineOfSight(zone:string,from:Point,to:Point,props?:Prop[]):boolean {
  const n=Math.ceil(Math.hypot(to.x-from.x,to.y-from.y)*3);
  for(let i=1;i<n;i++){const t=i/n;if(!isOpen(zone,from.x+(to.x-from.x)*t,from.y+(to.y-from.y)*t,props))return false;}
  return true;
}
