export interface CivicState{staff:string[];fundBalance:number;lastReviewDay?:number;reviewLog?:string;potholes:number;venueDay?:number}
export function civicStaffIds(actors:any[]){return actors.filter(a=>a.id.startsWith("civic_")).map(a=>a.id);}
export function monthlyElectricityDue(day:number,lastBilledDay?:number){if(day<30)return false;const period=Math.floor(day/30)*30;return lastBilledDay===undefined||lastBilledDay<period;}
export function rechargeActive(rechargeUntilDay:number|undefined,day:number){return rechargeUntilDay!==undefined&&rechargeUntilDay>=day;}
export function buyRecharge(cash:number,packPrice:number,validityDays:number,day:number){const valid=(packPrice===149&&validityDays===28)||(packPrice===299&&validityDays===56)||(packPrice===499&&validityDays===84);if(!valid||cash<packPrice)return {ok:false,cash,rechargeUntil:undefined};return {ok:true,cash:cash-packPrice,rechargeUntil:day+validityDays};}
export function civicPayroll(gross:number){const tax=Math.round(gross*0.05);return {gross,tax,net:gross-tax};}
