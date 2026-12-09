export interface CivicState{staff:string[];fundBalance:number;lastReviewDay?:number;reviewLog?:string;potholes:number;venueDay?:number}
export function civicStaffIds(actors:any[]){return actors.filter(a=>a.id.startsWith("civic_")).map(a=>a.id);}
export function monthlyElectricityDue(day:number,lastBilledDay?:number){return day>0&&day%30===0&&lastBilledDay!==day;}
export function rechargeActive(rechargeUntilDay:number|undefined,day:number){return rechargeUntilDay!==undefined&&rechargeUntilDay>=day;}
export function buyRecharge(cash:number,packPrice:number,validityDays:number,day:number){if(cash<packPrice)return {ok:false,cash,rechargeUntil:undefined};return {ok:true,cash:cash-packPrice,rechargeUntil:day+validityDays};}
export function civicPayroll(gross:number){const tax=Math.round(gross*0.05);return {gross,tax,net:gross-tax};}
