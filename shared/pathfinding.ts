import { TOWN, building } from './world';
import type { Point, Prop } from './types';
import { entrancePath } from './streets';

const key = (x:number,y:number) => y*256+x;
const GRID_STRIDE=256;
function segmentDistance(p:Point,a:Point,b:Point){const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}
export function closestOnRoad(p:Point){let best={x:p.x,y:p.y},dist=Infinity;for(const r of TOWN.roads)for(let i=1;i<r.points.length;i++){const a=r.points[i-1],b=r.points[i],dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1))),q={x:a.x+t*dx,y:a.y+t*dy},d=Math.hypot(p.x-q.x,p.y-q.y);if(d<dist){best=q;dist=d;}}return best;}
const doorPaths=TOWN.buildings.flatMap(b=>{const path=entrancePath(b)||[b.door,closestOnRoad(b.door)];return path.slice(1).map((point,i)=>({a:path[i],b:point}));});
// Static terrain costs are computed once. Player collision remains free on grass;
// only NPC route selection prefers the irregular roads, sidewalks and entrances.
const townWalkCosts=new Float32Array(GRID_STRIDE*TOWN.height).fill(2.8);
const townDriveCells=new Uint8Array(GRID_STRIDE*TOWN.height);
// Divided expressway median (y=76): not a drive cell except at the
// vertical-road junctions where traffic crosses / turns.
const EXPRESSWAY_Y = 76;
const JUNCTION_X = [34, 68, 102, 136, 170, 206];
export const onExpresswayMedian = (p:Point) => Math.abs(p.y - EXPRESSWAY_Y) < .55
  && !JUNCTION_X.some(x => Math.abs(p.x - x) <= 3);
for(let y=1;y<TOWN.height;y++)for(let x=1;x<TOWN.width;x++){
  const p={x,y};let cost=2.8;
  for(const r of TOWN.roads)for(let i=1;i<r.points.length;i++){const d=segmentDistance(p,r.points[i-1],r.points[i]);if(d<=r.width/2-.7&&!onExpresswayMedian(p))townDriveCells[key(x,y)]=1;if(d<=r.width/2)cost=Math.min(cost,1.12);else if(d<=r.width/2+1.3)cost=1;}
  if(cost>1.05&&doorPaths.some(v=>segmentDistance(p,v.a,v.b)<1))cost=1.05;
  townWalkCosts[key(x,y)]=cost;
}
export function townWalkCost(p:Point):number{return townWalkCosts[key(Math.round(p.x),Math.round(p.y))]||2.8;}
// Precomputed carriageway segments with bounds: isRoadPoint is called
// thousands of times per tick (convoy road snapping, parking checks), so
// reject by bounding box before the exact segment distance.
const ROAD_SEGMENTS=TOWN.roads.flatMap(r=>r.points.slice(1).map((b,i)=>{
  const a=r.points[i],radius=r.width/2-.7;
  return {a,b,radius,minX:Math.min(a.x,b.x)-radius,maxX:Math.max(a.x,b.x)+radius,
    minY:Math.min(a.y,b.y)-radius,maxY:Math.max(a.y,b.y)+radius};
}));
/** A vehicle keeps its body inside the carriageway, including between grid nodes. */
export function isRoadPoint(p:Point):boolean {
  return !onExpresswayMedian(p)&&isOpen('town',p.x,p.y)&&ROAD_SEGMENTS.some(seg=>
    p.x>=seg.minX&&p.x<=seg.maxX&&p.y>=seg.minY&&p.y<=seg.maxY
    &&segmentDistance(p,seg.a,seg.b)<=seg.radius+1e-6);
}

/** Nearest point on the carriageway to `p`, sampled along every road
 *  centreline and verified with isRoadPoint, so the result can never sit
 *  inside a building footprint or on grass. `avoid` points (the other
 *  convoy vehicle, the Mayor) push the choice away so two vehicles do
 *  not snap onto the same tile. */
let roadCandidates:Point[]|undefined;
export function roadPointNear(p:Point,avoid:Point[]=[]):Point {
  // The sampled carriageway points never change (static roads/buildings),
  // so verify them once instead of re-running isRoadPoint on ~1,800
  // samples for every convoy tick. Order and scoring are unchanged.
  if(!roadCandidates){
    roadCandidates=[];
    for(const r of TOWN.roads)for(let i=1;i<r.points.length;i++){
      const a=r.points[i-1],b=r.points[i],len=Math.hypot(b.x-a.x,b.y-a.y);
      for(let d=0;d<=len;d+=.5){
        const q={x:a.x+(b.x-a.x)*d/len,y:a.y+(b.y-a.y)*d/len};
        if(isRoadPoint(q))roadCandidates.push(q);
      }
    }
  }
  let best:Point|undefined,bestScore=Infinity;
  for(const q of roadCandidates){
    let score=Math.hypot(q.x-p.x,q.y-p.y);
    if(score>=bestScore&&!avoid.length)continue;
    for(const other of avoid){const gap=Math.hypot(q.x-other.x,q.y-other.y);if(gap<3.4)score+=(3.4-gap)*4;}
    if(score<bestScore){bestScore=score;best=q;}
  }
  return best?{...best}:closestOnRoad(p);
}
/** Road-only driving route from `from` toward `to`. The target is snapped
 *  onto the carriageway; every route point after an optional first egress
 *  hop is a road point. A vehicle somehow off-road (driveway bay, grass,
 *  or stranded on a roof by an old save) first egresses straight to the
 *  nearest road point, then follows carriageway cells only - it never
 *  cuts across building footprints or lawns between road points. */
export function driveRoute(from:Point,to:Point,avoid:Point[]=[]):Point[] {
  const target=roadPointNear(to,avoid);
  if(isRoadPoint(from)){
    const path=findPath('town',from,target,undefined,true);
    return path.length?path:[target];
  }
  const egress=roadPointNear(from);
  const rest=findPath('town',egress,target,undefined,true);
  return rest.length?[egress,...rest]:[egress];
}
/** Move at most `maxStep` tiles from `pos` along `route` waypoints.
 *  Returns the new position, distance actually travelled and heading, so
 *  callers drive vehicles instead of teleporting them to their target. */
export function advanceAlongRoute(pos:Point,route:Point[],maxStep:number):{point:Point;moved:number;facing:string} {
  let point={...pos},moved=0,facing='down',left=Math.max(0,maxStep);
  for(const next of route){
    if(left<=0)break;
    const d=Math.hypot(next.x-point.x,next.y-point.y);
    if(d<.01)continue;
    const step=Math.min(d,left),dx=(next.x-point.x)/d,dy=(next.y-point.y)/d;
    point={x:point.x+dx*step,y:point.y+dy*step};
    facing=Math.abs(dx)>Math.abs(dy)?dx>0?'right':'left':dy>0?'down':'up';
    moved+=step;left-=step;
  }
  return {point,moved,facing};
}
const townRoutes=new Map<string,Point[]>();
/** Street props occupy their footprint when a caller supplies the town prop layer.
 *  Callers that omit props (for example the free player movement plane) keep the
 *  existing grass collision contract. */
const solidTownProp=(prop:Prop)=>!['chair','plant','cell','loot','secretGate','gangStairs','dancefloor'].includes(prop.kind);
const solidInteriorProp=(prop:Prop)=>!['door','chair','plant','cell','loot','secretGate','gangStairs','stairs','dancefloor','blanket'].includes(prop.kind);
// Spatial hash of solid props so collision checks in large interiors
// (apartment blocks now hold hundreds of flat props) stay O(1) instead
// of scanning every prop for every A* cell. The index is cached per
// props array identity + length: furniture buy/move/remove replaces the
// array, and push/splice repairs change its length, so both rebuild.
// The few in-place prop repairs (migration fixes) call
// invalidateSolidIndex() explicitly. Recomputing a position fingerprint
// over every prop on every isOpen/lineOfSight call was the tick hot
// spot (tens of thousands of LOS calls per game hour).
const BUCKET=4;
interface SolidIndex{fingerprint:number;length:number;buckets:Map<number,Prop[]>}
const solidIndexes=new WeakMap<Prop[],{town?:SolidIndex;interior?:SolidIndex}>();
export function invalidateSolidIndex(props:Prop[]){solidIndexes.delete(props);}
function solidIndex(props:Prop[],town:boolean):SolidIndex{
  const entry=solidIndexes.get(props)||{};
  const cached=town?entry.town:entry.interior;
  if(cached&&cached.length===props.length)return cached;
  let fingerprint=props.length*7919;
  const buckets=new Map<number,Prop[]>();
  for(const p of props){
    fingerprint=(fingerprint+((p.x*31+p.y*17+(p.w||1)*7+(p.h||1)*3)*1000|0))|0;
    if(!(town?solidTownProp(p):solidInteriorProp(p)))continue;
    const x0=Math.floor((p.x-.3)/BUCKET),x1=Math.floor((p.x+(p.w||1)-.1)/BUCKET);
    const y0=Math.floor((p.y-.3)/BUCKET),y1=Math.floor((p.y+(p.h||1)-.1)/BUCKET);
    for(let bx=x0;bx<=x1;bx++)for(let by=y0;by<=y1;by++){
      const k=bx*4096+by,bucket=buckets.get(k);
      if(bucket)bucket.push(p);else buckets.set(k,[p]);
    }
  }
  const index={fingerprint,length:props.length,buckets};
  if(town)entry.town=index;else entry.interior=index;
  solidIndexes.set(props,entry);
  return index;
}
const hitsSolid=(index:SolidIndex,x:number,y:number)=>{
  const bucket=index.buckets.get(Math.floor(x/BUCKET)*4096+Math.floor(y/BUCKET));
  return !!bucket&&bucket.some(p=>x>=p.x-.3&&x<p.x+(p.w||1)-.1&&y>=p.y-.3&&y<p.y+(p.h||1)-.1);
};
// Building footprints in the same spatial buckets, so a town collision
// check no longer scans every building in town.
const buildingBuckets=new Map<number,typeof TOWN.buildings>();
for(const b of TOWN.buildings){
  const x0=Math.floor((b.x-.25)/BUCKET),x1=Math.floor((b.x+b.w+.25)/BUCKET);
  const y0=Math.floor((b.y-.25)/BUCKET),y1=Math.floor((b.y+b.h+.25)/BUCKET);
  for(let bx=x0;bx<=x1;bx++)for(let by=y0;by<=y1;by++){
    const k=bx*4096+by,bucket=buildingBuckets.get(k);
    if(bucket)bucket.push(b);else buildingBuckets.set(k,[b]);
  }
}
const insideFootprint=(x:number,y:number)=>{
  const bucket=buildingBuckets.get(Math.floor(x/BUCKET)*4096+Math.floor(y/BUCKET));
  return !!bucket&&bucket.some(b=>x>b.x-.25&&x<b.x+b.w+.25&&y>b.y-.25&&y<b.y+b.h+.25);
};
// Decorative hedge strips drawn along the west side path of every home
// (client/scene.ts drawTown) are real obstacles: foot routes used to cut
// straight through them, so an officer collecting a patrol car beside
// Surya Residency stood in the hedge instead of walking around it.
const HOME_HEDGES=TOWN.buildings.filter(b=>['home','playerhome'].includes(b.kind))
  .map(b=>({x:b.x-1.91,y:b.y+.25,w:.31,h:b.h-.5}));
const insideHedge=(x:number,y:number)=>HOME_HEDGES.some(h=>x>=h.x&&x<h.x+h.w&&y>=h.y&&y<h.y+h.h);
/** Collision checker with the spatial index resolved once, for A* loops. */
function openChecker(zone:string,props?:Prop[]):(x:number,y:number)=>boolean{
  if(zone==='town'){
    const index=props?.length?solidIndex(props,true):undefined;
    return (x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&x>.5&&y>.5&&x<TOWN.width-.5&&y<TOWN.height-.5
      &&!insideFootprint(x,y)&&!insideHedge(x,y)
      &&!(index&&hitsSolid(index,x,y));
  }
  const b=building(zone);
  if(!b)return ()=>false;
  const index=solidIndex(props||b.interior.props,false);
  return (x,y)=>Number.isFinite(x)&&Number.isFinite(y)
    &&x>=1&&y>=1&&x<=b.interior.width-2&&y<=b.interior.height-1.1
    &&!hitsSolid(index,x,y);
}
export function isOpen(zone:string,x:number,y:number,props?:Prop[]):boolean {
  return openChecker(zone,props)(x,y);
}
/** True when a town point sits inside a building footprint (its roof in
 *  the outdoor view). Outdoor actors must never be routed or placed
 *  there; doors and entrance paths sit outside the footprint. */
export function insideBuildingFootprint(p:Point):boolean {
  return insideFootprint(p.x,p.y);
}
/** Nearest open outdoor tile to a point trapped inside a footprint or
 *  street prop, preferring roads/sidewalks. Used as a walk-out egress
 *  so a stranded actor recovers on foot instead of waiting forever. */
export function nearestOpenTownPoint(p:Point,props?:Prop[]):Point {
  return nearestOpenWith(openChecker('town',props),p,props);
}
function nearestOpenWith(open:(x:number,y:number)=>boolean,p:Point,props?:Prop[]):Point {
  if(open(p.x,p.y))return{...p};
  let best:Point|undefined,bestScore=Infinity;
  for(let r=1;r<=32;r++)for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
    if(Math.max(Math.abs(dx),Math.abs(dy))!==r)continue;
    const q={x:Math.round(p.x)+dx,y:Math.round(p.y)+dy};
    if(!open(q.x,q.y))continue;
    const score=Math.hypot(q.x-p.x,q.y-p.y)+townWalkCost(q)*1.5;
    if(score<bestScore){bestScore=score;best=q;}
  }
  return best||closestOnRoad(p);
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
  return standAtWith(openChecker(zone,props),zone,target,props);
}
function standAtWith(open:(x:number,y:number)=>boolean,zone:string,target:Point,props?:Prop[]):Point {
  if(open(target.x,target.y))return target;
  // A town goal deep inside a building footprint (roof) snaps to the
  // nearest street tile instead of giving up after a few tiles.
  if(zone==='town')return nearestOpenWith(open,target,props);
  // Prefer nearby open floor that a grid path can actually anchor to:
  // a point squeezed between a bed and a partition wall may be "open"
  // yet unreachable, which would strand the actor's goal.
  const anchored=(point:Point)=>{
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const q={x:Math.round(point.x)+dx,y:Math.round(point.y)+dy};
      if(!open(q.x,q.y))continue;
      const n=Math.ceil(Math.hypot(q.x-point.x,q.y-point.y)*3);
      let clear=true;
      for(let i=1;i<n;i++){const t=i/n;
        if(!open(point.x+(q.x-point.x)*t,point.y+(q.y-point.y)*t)){clear=false;break;}}
      if(clear)return true;
    }
    return false;
  };
  const offsets:{x:number,y:number}[]=[];
  for(let r=1;r<5;r++)for(const o of [{x:0,y:-r},{x:r,y:0},{x:-r,y:0},{x:0,y:r},{x:r,y:-r},{x:-r,y:-r},{x:r,y:r},{x:-r,y:r}])offsets.push(o);
  const spawn=building(zone)?.interior.spawn;
  const reachable=(point:Point)=>!spawn||findPath(zone,spawn,point,props).length>0;
  for(const o of offsets){
    const point={x:target.x+o.x,y:target.y+o.y};
    if(open(point.x,point.y)&&anchored(point)&&reachable(point))return point;
  }
  for(const o of offsets){
    const point={x:target.x+o.x,y:target.y+o.y};
    if(open(point.x,point.y))return point;
  }
  return building(zone)?.interior.spawn||target;
}
// Reused A* scratch: allocating + filling two typed arrays sized to the
// whole grid on every uncached route was pure GC churn. A generation
// stamp marks cells touched by the current search instead of clearing.
// findPath's only recursion (town egress) finishes before A* starts, and
// the search itself calls no user code, so one scratch set is safe; the
// busy flag falls back to fresh arrays if that ever changes.
let astarCost=new Float64Array(0),astarPrev=new Int32Array(0),astarSeen=new Int32Array(0),astarGen=0,astarBusy=false;
const astarHeapKeys:number[]=[],astarHeapF:number[]=[];
export interface FindPathOptions {
  /** Cost added per direction change (GPS routes use 1.5 so the polyline
   * prefers long straight legs over equal-length zig-zags that flicker). */
  turnPenalty?: number;
  /** Player facing ('up'|'down'|'left'|'right'): the first step straight
   * ahead is free, sideways costs half a turn, reversing a full turn. */
  facing?: string;
}
export const GPS_TURN_PENALTY=1.5;
export function findPath(zone:string,from:Point,to:Point,props?:Prop[],driving=false,opts?:FindPathOptions):Point[] {
  const turnPenalty=Math.max(0,opts?.turnPenalty||0);
  const facingDir=({right:0,left:1,down:2,up:3} as Record<string,number>)[opts?.facing||'']??-1;
  const drive=driving&&zone==='town';
  const checker=openChecker(zone,props);
  // Recovery egress: an actor somehow inside a building footprint
  // outdoors (escort placement, old save, moved plot) walks straight
  // out to the nearest street tile, then follows the normal route.
  // Without this the A* start anchor search fails and the actor waits
  // on the roof forever ("Waiting for a clear route").
  if(zone==='town'&&!checker(from.x,from.y)){
    const road=closestOnRoad(from);
    const egress=drive&&checker(road.x,road.y)?road:nearestOpenWith(checker,from,props);
    const rest=findPath(zone,egress,to,props,driving,opts);
    return rest.length?[egress,...rest]:[egress];
  }
  const goal=drive?{...to}:standAtWith(checker,zone,to,props);
  const openAt=(x:number,y:number)=>checker(x,y)&&(!drive||townDriveCells[key(Math.round(x),Math.round(y))]===1);
  if(!openAt(goal.x,goal.y)||drive&&(!isRoadPoint(from)||!isRoadPoint(goal)))return[];
  if(Math.hypot(from.x-goal.x,from.y-goal.y)<.8&&lineOfSightWith(checker,from,goal))return[{...goal}];
  const gridAnchor=(p:Point):Point|undefined=>{
  // An actor seated on a sofa/chair sits inside that prop's footprint;
  // let them step to the nearest open tile instead of trapping them.
  const seatedInside=!openAt(p.x,p.y);
  let best:Point|undefined,bestDist=Infinity;
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const qx=Math.round(p.x)+dx,qy=Math.round(p.y)+dy;
    if(!openAt(qx,qy))continue;
    const d=Math.hypot(qx-p.x,qy-p.y);if(d>=bestDist)continue;
    if(seatedInside||lineOfSightWith(checker,p,{x:qx,y:qy})){best={x:qx,y:qy};bestDist=d;}}
  return best;};
  const start=gridAnchor(from),end=gridAnchor(goal);if(!start||!end)return[];
  const sx=start.x,sy=start.y,tx=end.x,ty=end.y;
  // Street furniture is optional for callers. A path computed on the free
  // movement plane cannot be reused for a pet walking around solid street props.
  // Interior routes (lobby -> corridor -> flat door) repeat daily for
  // every resident, so they are cached against the furniture fingerprint
  // (computed once when the solid index is built, not per route lookup).
  const terrain=zone==='town'
    ?(props?.length?String(solidIndex(props,true).fingerprint):'')
    :String(solidIndex(props||building(zone)!.interior.props,false).fingerprint);
  const routeKey=`${zone}:${drive?'drive':'walk'}:${sx},${sy}:${tx},${ty}:${terrain}:t${turnPenalty}:f${turnPenalty?facingDir:-1}`;
  const cached=townRoutes.get(routeKey);
  if(cached)return[{...start},...cached.map(p=>({...p})),{...goal}];
  // Typed-array A*: large apartment interiors (53x98, hundreds of flat
  // props) made the Map/object version the tick bottleneck.
  const height=zone==='town'?TOWN.height:(building(zone)?.interior.height||18)+2;
  const dirStates=turnPenalty?5:1;
  const size=GRID_STRIDE*height*dirStates;
  let cost:Float64Array,previous:Int32Array,seen:Int32Array,gen:number,heapKeys:number[],heapF:number[];
  if(!astarBusy){
    astarBusy=true;
    if(astarCost.length<size){astarCost=new Float64Array(size);astarPrev=new Int32Array(size);astarSeen=new Int32Array(size);astarGen=0;}
    if(++astarGen>=2147483647){astarSeen.fill(0);astarGen=1;}
    cost=astarCost;previous=astarPrev;seen=astarSeen;gen=astarGen;
    heapKeys=astarHeapKeys;heapF=astarHeapF;heapKeys.length=0;heapF.length=0;
  }else{
    cost=new Float64Array(size);previous=new Int32Array(size);seen=new Int32Array(size);gen=1;heapKeys=[];heapF=[];
  }
  try{
  const push=(k:number,f:number)=>{heapKeys.push(k);heapF.push(f);let i=heapKeys.length-1;
    while(i){const parent=(i-1)>>1;if(heapF[parent]<=heapF[i])break;
      const tk=heapKeys[parent];heapKeys[parent]=heapKeys[i];heapKeys[i]=tk;
      const tf=heapF[parent];heapF[parent]=heapF[i];heapF[i]=tf;i=parent;}};
  const pop=():number=>{const top=heapKeys[0],lastKey=heapKeys.pop()!,lastF=heapF.pop()!;
    if(heapKeys.length){heapKeys[0]=lastKey;heapF[0]=lastF;let i=0;
      for(;;){let child=i*2+1;if(child+1<heapKeys.length&&heapF[child+1]<heapF[child])child++;
        if(child>=heapKeys.length||heapF[child]>=heapF[i])break;
        const tk=heapKeys[child];heapKeys[child]=heapKeys[i];heapKeys[i]=tk;
        const tf=heapF[child];heapF[child]=heapF[i];heapF[i]=tf;i=child;}}
    return top;};
  const startCell=key(sx,sy),goalCell=key(tx,ty);
  const startKey=turnPenalty?startCell*5+4:startCell;
  seen[startKey]=gen;cost[startKey]=0;previous[startKey]=-1;push(startKey,Math.abs(sx-tx)+Math.abs(sy-ty));
  const townWalk=!drive&&zone==='town';
  let iterations=0;
  while(heapKeys.length&&iterations++<(turnPenalty?400000:60000)){
    const cur=pop(),curCell=turnPenalty?(cur/5)|0:cur,curDir=turnPenalty?cur%5:-1;
    const cx=curCell%GRID_STRIDE,cy=(curCell/GRID_STRIDE)|0,g=cost[cur];
    if(curCell===goalCell){
      const nodes:Point[]=[];let node=cur;
      while(node!==startKey){const cell=turnPenalty?(node/5)|0:node;
        nodes.push({x:cell%GRID_STRIDE,y:(cell/GRID_STRIDE)|0});
        node=previous[node];if(node<0)return[];}
      nodes.reverse();
      // Batch-evict oldest routes instead of one Map delete per insert
      // once the cache is full (daily routes for 150+ residents churn it).
      if(townRoutes.size>=12000){let evict=2000;for(const k of townRoutes.keys()){townRoutes.delete(k);if(--evict<=0)break;}}
      townRoutes.set(routeKey,nodes);
      return[{...start},...nodes.map(p=>({...p})),{...goal}];
    }
    // 4-neighbour expansion, unrolled: no per-cell array allocation.
    for(let dir=0;dir<4;dir++){
      const x=cx+(dir===0?1:dir===1?-1:0),y=cy+(dir===2?1:dir===3?-1:0);
      if(x<0||y<0||x>=GRID_STRIDE||y>=height||!openAt(x,y))continue;
      const cell=key(x,y);
      let step=townWalk?townWalkCosts[cell]:1;
      if(turnPenalty){
        if(curDir===4){ // first step: facing preference
          if(facingDir>=0&&dir!==facingDir)step+=turnPenalty*((dir^1)===facingDir?1:.5);
        }else if(dir!==curDir)step+=turnPenalty;
      }
      const k=turnPenalty?cell*5+dir:cell,ng=g+step;
      if(seen[k]===gen&&ng>=cost[k])continue;
      seen[k]=gen;cost[k]=ng;previous[k]=cur;push(k,ng+Math.abs(x-tx)+Math.abs(y-ty));
    }
  }
  return [];
  }finally{if(heapKeys===astarHeapKeys)astarBusy=false;}
}
export function lineOfSight(zone:string,from:Point,to:Point,props?:Prop[]):boolean {
  return lineOfSightWith(openChecker(zone,props),from,to);
}
function lineOfSightWith(open:(x:number,y:number)=>boolean,from:Point,to:Point):boolean {
  const n=Math.ceil(Math.hypot(to.x-from.x,to.y-from.y)*3);
  for(let i=1;i<n;i++){const t=i/n;if(!open(from.x+(to.x-from.x)*t,from.y+(to.y-from.y)*t))return false;}
  return true;
}
