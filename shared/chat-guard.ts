export class ChatGuard{
 private inFlight=new Set<string>();private cache=new Map<string,string>();private last=new Map<string,number>();
 async reply(key:string,text:string,providers:Array<()=>Promise<string>>,canned:string,now=Date.now()){
  const ck=key+":"+text.trim().toLowerCase();const hit=this.cache.get(ck);if(hit)return {reply:hit,source:"cache" as const};
  if(this.inFlight.has(key))return {reply:"Ek minute, soch raha/rahi hoon...",source:"thinking" as const};
  if(now-(this.last.get(key)??0)<800)return {reply:"Ek minute...",source:"debounced" as const};
  this.inFlight.add(key);this.last.set(key,now);
  try{for(let i=0;i<providers.length;i++){try{const r=await providers[i]();if(r){this.cache.set(ck,r);return {reply:r,source:i===0?"z-ai" as const:"gemini" as const};}}catch{}}return {reply:canned,source:"canned" as const};}
  finally{this.inFlight.delete(key);}}}
