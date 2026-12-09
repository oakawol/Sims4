export const HEIST_FUND_BUFFER=30000;
export const HEIST_MAX_LOOT=35000;
export const HEIST_FINE=1000;
export function heistDay(gang:string){return gang==="malwa"?3:7;}
export function planHeist(gang:string,day:number,fundBalance:number){
 if(day%8!==heistDay(gang))return undefined;
 const surplus=Math.max(0,fundBalance-HEIST_FUND_BUFFER);if(surplus<=0)return undefined;
 let h=(day*2654435761)>>>0;for(const c of gang)h=(h^(c.charCodeAt(0)*40503))>>>0;
 const gangWins=((h>>>16)%2)===0;
 return {gang,day,gangWins,policeCount:gangWins?2+(h%2):20,loot:gangWins?Math.min(surplus,HEIST_MAX_LOOT):0,finePerMember:gangWins?0:HEIST_FINE};}
