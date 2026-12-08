export type Weather='sunny'|'rain'|'heat'|'cold'|'fog';
export function weatherForDay(day:number):{kind:Weather;tempC:number;deliveryBoost:number;indoorPreference:number}{const kinds:Weather[]=['sunny','rain','heat','cold','fog'];const kind=kinds[Math.abs(day*7+3)%kinds.length];const tempC=kind==='heat'?42:kind==='cold'?12:kind==='rain'?26:kind==='fog'?18:31;return{kind,tempC,deliveryBoost:kind==='rain'?0.2:0,indoorPreference:kind==='sunny'?0.2:0.7}}
export function townEventForDay(day:number){const events=['Market Day','Festival Evening','Cricket Gathering','Food Street Night'];return day%3===0?{name:events[Math.abs(day)%events.length],revenueBoost:1.25,place:'sarafa'}:null}
export interface Animal{id:string;kind:string;x:number;y:number;zone:string}
export function createAnimals():Animal[]{return Array.from({length:12},(_,i)=>({id:'animal'+i,kind:i%3===0?'cow':i%3===1?'dog':'bird',x:20+i*5,y:30+(i%4)*8,zone:'town'}))}
export function tickAnimals(animals:Animal[],tick:number){animals.forEach((a,i)=>{if((tick+i)%4!==0)return;a.x=Math.max(2,Math.min(126,a.x+((i%3)-1)));a.y=Math.max(2,Math.min(90,a.y+((i%2)?1:-1)))})}
export function townNews(day:number,items:string[]){const w=weatherForDay(day);const e=townEventForDay(day);return['Weather: '+w.kind+' '+w.tempC+'C',...(e?['Event: '+e.name]:[]),...items]}
