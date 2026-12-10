import type { Animal, Point } from './types';

/**
 * Gali ke kutte akele nahi ghoomte — har mohalle me ek jhund (pack) hai,
 * 2-3 kutte hamesha saath: saath ghoomna, saath sona, saath bhonkna.
 * Pehle 9 kutte poore sheher me bikhre the, isliye player ke paas kabhi
 * ek akela kutta "Bhow! Bhow!" bubble ke saath dikhta tha.
 */
export interface DogPack { id:string; anchor:Point; members:{id:string;name:string}[] }
export const DOG_PACKS:DogPack[]=[
  {id:'rajwada',anchor:{x:87,y:74},members:[
    {id:'dog-rajwada',name:'Kaalu'},{id:'moti',name:'Moti'},{id:'dog-rajwada-3',name:'Chotu'}]},
  {id:'tech',anchor:{x:219,y:74},members:[
    {id:'dog-tech',name:'Raja'},{id:'dog-east',name:'Bholu'},{id:'dog-tech-3',name:'Shera'}]},
  {id:'central',anchor:{x:55,y:17},members:[
    {id:'dog-west',name:'Chintu'},{id:'sheru',name:'Sheru'},{id:'dog-southwest',name:'Golu'}]},
  {id:'sarafa',anchor:{x:85,y:100},members:[
    {id:'dog-south',name:'Tiger'},{id:'dog-southeast',name:'Rocky'},{id:'dog-sarafa-3',name:'Bruno'}]},
];
/** Jhund ke andar har kutte ki apni jagah — ek dusre ke upar nahi khade honge. */
const SLOT_OFFSETS:Point[]=[{x:-1.6,y:0},{x:1.6,y:.4},{x:0,y:1.8},{x:-1.4,y:1.6}];
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const hash=(s:string)=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;};

export function packOf(dog:Animal):DogPack|undefined{
  return DOG_PACKS.find(p=>p.id===dog.packId)
    ?? DOG_PACKS.find(p=>p.members.some(m=>m.id===dog.id));
}
export function packSlot(dog:Animal):number{
  const pack=packOf(dog);
  const index=pack?.members.findIndex(m=>m.id===dog.id)??-1;
  return index>=0?index:hash(dog.id)%SLOT_OFFSETS.length;
}
export function packHome(dog:Animal):Point{
  const pack=packOf(dog);if(!pack)return dog.home;
  const offset=SLOT_OFFSETS[packSlot(dog)%SLOT_OFFSETS.length];
  return {x:pack.anchor.x+offset.x,y:pack.anchor.y+offset.y};
}
/** Poora jhund ek hi jagah ki taraf ghoomta hai — phase pack se banta hai,
 *  har kutte se alag nahi, isliye jhund bikhar nahi sakta. */
export function packRoamGoal(dog:Animal,minutes:number):Point{
  const pack=packOf(dog);if(!pack)return dog.home;
  const phase=Math.floor(minutes/50),seed=hash(pack.id)%628/100;
  const centre={x:pack.anchor.x+Math.sin(phase+seed)*4,y:pack.anchor.y+Math.cos(phase*.7+seed)*3.5};
  const offset=SLOT_OFFSETS[packSlot(dog)%SLOT_OFFSETS.length];
  return {x:centre.x+offset.x,y:centre.y+offset.y};
}
/** Town ke saare bina-malik kutte jhund me: naye judenge, purane bikhre
 *  hue apne jhund ke paas wapas aayenge, "Bhow" bubble hamesha ke liye band. */
export function ensureDogPacks(animals:Animal[]):void{
  for(const pack of DOG_PACKS)for(const member of pack.members)
    if(!animals.some(a=>a.id===member.id))
      animals.push({id:member.id,name:member.name,kind:'dog',zone:'town',packId:pack.id,
        x:pack.anchor.x,y:pack.anchor.y,home:{...pack.anchor},homeZone:'town',
        activity:'Resting with the pack',hunger:80,facing:'down'});
  for(const dog of animals){
    if(dog.kind!=='dog')continue;
    if(dog.speech&&/bhow/i.test(dog.speech.text))dog.speech=undefined; // bubble band, sirf awaaz
    if(dog.owner)continue; // paaltu kutta malik ke ghar ka hai, jhund ka nahi
    let pack=packOf(dog);
    if(!pack){ // roster se bahar ka kutta sabse paas wale jhund me shamil
      pack=[...DOG_PACKS].sort((a,b)=>dist(a.anchor,dog)-dist(b.anchor,dog))[0];
    }
    const prePackSave=!dog.packId;
    dog.packId=pack.id;dog.homeZone='town';dog.home=packHome(dog);
    // Purana bikhra save (pack system se pehle ka, koi packId nahi)
    // regroup hota hai. Current save ka kutta agar door hai to uski valid
    // street position reload par teleport nahi hogi — pet tick use jhund
    // ki taraf paidal wapas le aayega.
    if(prePackSave&&dog.zone==='town'&&dist(dog,pack.anchor)>18)Object.assign(dog,packHome(dog));
  }
}
/** Bhonkne wala jhund: nishane ke sabse paas wala pack, uske saare kutte. */
export function nearestPack(animals:Animal[],near:Point):Animal[]{
  const dogs=animals.filter(a=>a.kind==='dog'&&a.zone==='town'&&!a.owner);
  if(!dogs.length)return [];
  const byPack=new Map<string,Animal[]>();
  for(const dog of dogs){const key=dog.packId||dog.id;byPack.set(key,[...(byPack.get(key)||[]),dog]);}
  const centroid=(pack:Animal[])=>({x:pack.reduce((s,d)=>s+d.x,0)/pack.length,y:pack.reduce((s,d)=>s+d.y,0)/pack.length});
  return [...byPack.values()].sort((a,b)=>dist(centroid(a),near)-dist(centroid(b),near))[0];
}
export const packCentroid=(pack:Animal[]):Point=>pack.length
  ?{x:pack.reduce((s,d)=>s+d.x,0)/pack.length,y:pack.reduce((s,d)=>s+d.y,0)/pack.length}
  :{x:0,y:0};
