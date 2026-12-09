export const SUPPORT_PER_DAY=400;
export const TOWN_WORKER_JOBS=[{job:'Safai Karmachari',salary:1400,workplace:'safai_depot'},{job:'Garbage Vehicle Driver',salary:1500,workplace:'safai_depot'},{job:'Road Repair Worker',salary:1450,workplace:'road_depot'},{job:'Bijli Lineman',salary:1600,workplace:'bijli_vibhag'},{job:'Bill Clerk',salary:1450,workplace:'bijli_vibhag'},{job:'Electricity Engineer',salary:2300,workplace:'bijli_vibhag'}];
export function electricityBill(homeSize:number,heat:boolean){return Math.round(300+homeSize*120+(heat?250:0))}
export function payElectricityBill(cash:number,amount:number,daysLate:number){const late=daysLate>7?Math.round(amount*0.1):0;const total=amount+late;return{paid:cash>=total,total,late,powerCut:daysLate>14&&cash<total}}
export const RECHARGE_PACKS=[{price:149,validityDays:28},{price:299,validityDays:56},{price:499,validityDays:84}];
export function recharge(cash:number,pack:number){const p=RECHARGE_PACKS[pack];return{ok:cash>=p.price,balance:cash-p.price,validityDays:p.validityDays}}
export function venueEvent(day:number){if(day%4!==0)return null;const kinds=['wedding','birthday','party','festival'];return{kind:kinds[Math.abs(day)%4],decoration:kinds[Math.abs(day)%4]+' decor',gift:501}}
export function illnessForDay(day:number,seed:number){return (day+seed)%17===0?{kind:'fever',days:2,medicineCost:180,hospitalCost:2500}:null}
export function potholeLevel(traffic:number,days:number){return Math.min(10,Math.floor(traffic*days/100))}
export function prayerTimes(){return{aarti:[360,1140],namaz:[300,780,1020,1140,1260]}}
export function nightAmbience(hour:number){return{whistle:hour>=22||hour<5,dogsBarking:hour>=23||hour<4}}
