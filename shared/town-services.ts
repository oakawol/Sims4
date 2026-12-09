export const SUPPORT_PER_DAY=400;
export const TOWN_WORKER_JOBS=[{job:'Safai Karmachari',salary:1800,workplace:'cleaner'},{job:'Garbage Vehicle Driver',salary:1900,workplace:'cleaner'},{job:'Road Repair Worker',salary:1850,workplace:'road_depot'},{job:'Bijli Lineman',salary:2000,workplace:'utility'},{job:'Bill Clerk',salary:1850,workplace:'utility'},{job:'Electricity Engineer',salary:2700,workplace:'utility'}];
export function electricityBill(homeSize:number,heat:boolean){return Math.round(300+homeSize*120+(heat?250:0))}
export function payElectricityBill(cash:number,amount:number,daysLate:number){const late=daysLate>7?Math.round(amount*0.1):0;const total=amount+late;return{paid:cash>=total,total,late,powerCut:daysLate>14&&cash<total}}
export const RECHARGE_PACKS=[{price:149,validityDays:28},{price:299,validityDays:56},{price:499,validityDays:84}];
export function recharge(cash:number,pack:number){const p=Number.isInteger(pack)?RECHARGE_PACKS[pack]:undefined;return p?{ok:cash>=p.price,balance:cash-p.price,validityDays:p.validityDays}:{ok:false,balance:cash,validityDays:0}}
export function venueEvent(day:number){if(day%4!==0)return null;const kinds=['wedding','birthday','party','festival'];const kind=kinds[((Math.abs(day)/4-1)%kinds.length+kinds.length)%kinds.length];return{kind,decoration:kind+' decor',gift:50}}
export function illnessForDay(day:number,seed:number){return (day+seed)%17===0?{kind:'fever',days:2,medicineCost:180,hospitalCost:2500}:null}
export function potholeLevel(traffic:number,days:number){return Math.min(10,Math.floor(traffic*days/100))}
export function prayerTimes(){return{aarti:[360,1140],namaz:[300,780,1020,1140,1260]}}
export function nightAmbience(hour:number){return{whistle:hour>=22||hour<5,dogsBarking:hour>=23||hour<4}}
