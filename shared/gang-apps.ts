export const GANG_APPS={
 malwa:{id:"malwa_app",gang:"malwa",name:"Malwa Adda",color:"#b91c1c",accent:"#f59e0b",clothing:{top:"crimson kurta",bottom:"black jeans",accessory:"saffron gamcha"}},
 sarafa:{id:"sarafa_app",gang:"sarafa",name:"Sarafa Circle",color:"#1e3a8a",accent:"#e5e7eb",clothing:{top:"navy jacket",bottom:"grey trousers",accessory:"silver chain"}}} as const;
export type GangId=keyof typeof GANG_APPS;
export function gangInvitationCode(gang:string,playerId:string){let h=0;const s=gang+":"+playerId;for(const c of s)h=(h*33+c.charCodeAt(0))>>>0;return gang.slice(0,3).toUpperCase()+"-"+(h%100000).toString().padStart(5,"0");}
export function canDownloadGangApp(opts:{joinedGang?:string;gang:string;rechargeActive:boolean}){return opts.joinedGang===opts.gang&&opts.rechargeActive;}
export function unlockGangApp(gang:string,playerId:string,code:string,parcelDelivered:boolean){return parcelDelivered&&code.trim().toUpperCase()===gangInvitationCode(gang,playerId);}
export function gangAppData(gang:GangId,funds:number,members:number,lastSales:number,lastRevenue:number,heist?:any){const app=GANG_APPS[gang];return {id:app.id,name:app.name,color:app.color,accent:app.accent,clothing:app.clothing,funds,members,lastSales,lastRevenue,heistInvitation:heist?{day:heist.day,lootCap:12000}:undefined};}
export const HEIST_GEAR=[{id:"riot_shield",name:"Riot Shield",price:4500,shop:"gunshop"},{id:"kevlar_vest",name:"Kevlar Vest",price:6000,shop:"gunshop"},{id:"smoke_grenade",name:"Smoke Grenade",price:800,shop:"gunshop"},{id:"night_goggles",name:"Night Goggles",price:3500,shop:"gunshop"}];
export interface GangAppState{rechargeUntil?:number;installed:string[];unlocked:string[];codes:Record<string,string>;role?:"produce"|"sell"}
export function newGangCode(gang:string,rand=Math.random){return gang.slice(0,3).toUpperCase()+"-"+Math.floor(rand()*90000+10000);}
export function downloadGangApp(st:GangAppState,gang:string,joined:string|undefined,day:number){if(joined!==gang||(st.rechargeUntil??-1)<day)return false;const id=gang+"_app";if(!st.installed.includes(id))st.installed.push(id);return true;}
export function unlockGangAppState(st:GangAppState,gang:string,code:string){if(st.codes[gang]&&code.trim().toUpperCase()===st.codes[gang]){if(!st.unlocked.includes(gang))st.unlocked.push(gang);return true;}return false;}

export const HEIST_GEAR_IDS=['riot_shield','kevlar_vest','smoke_grenade','night_goggles'] as const;
export function heistDamageMultiplier(inventory:Record<string,number>={}){return (inventory.kevlar_vest?0.6:1)*(inventory.riot_shield?0.75:1);}
export function heistNightLootMultiplier(inventory:Record<string,number>={},minutes:number){const m=((minutes%1440)+1440)%1440,night=m>=1140||m<360;return night&&inventory.night_goggles?1.25:1;}
