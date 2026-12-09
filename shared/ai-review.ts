export interface AiReview{kind:string;day:number;value:number;reason:string;source:"z-ai"|"kilo-auto"|"fallback"}
export function clampReview(kind:string,day:number,raw:any,fallback:number,min:number,max:number):AiReview{
 const v=raw&&Number.isFinite(raw.value)?Math.round(raw.value):fallback;
 return {kind,day,value:Math.max(min,Math.min(max,v)),reason:String(raw?.reason??"deterministic fallback").slice(0,240),source:raw&&Number.isFinite(raw.value)?(raw.source==="kilo-auto"?"kilo-auto":"z-ai"):"fallback"};}
export function aidReviewFallback(day:number,balance:number,inflow:number,outflow:number){const surplus=balance+inflow-outflow;return clampReview("community-aid",day,undefined,surplus>30000?5:surplus<0?7:6,5,8);}
export function gangMarketFallback(day:number,stock:number){return clampReview("gang-export",day,undefined,stock>20?10:stock<5?15:12,10,15);}
export function venueEventFallback(day:number){const kinds=["sangeet","food-festival","cricket-screening","poha-party"];return {kind:"venue-event",day,value:day%kinds.length,event:kinds[day%kinds.length],reason:"deterministic rotation",source:"fallback" as const};}
export function dueForReview(day:number,lastDay?:number){return day%2===0&&lastDay!==day;}
