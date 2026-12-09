export const GANG_PACKAGE_PRICE=600;
export const GANG_DAILY_WAGE=1400;
export const GANG_PRODUCERS=2;
export const GANG_INGREDIENT_COST=100;
export function gangSalesTarget(gang:string,day:number){let h=day*31;for(const c of gang)h=(h*33+c.charCodeAt(0))>>>0;return 10+(h%6);}
export interface GangFactionFunds{budget:number;stock:number;ingredients?:number;lastEconomyDay?:number;lastSales?:number;lastRevenue?:number;lastWages?:number}
export function settleGangDay(gang:string,faction:GangFactionFunds,members:any[],buyers:any[],day:number,pay:(a:any,amt:number,reason:string)=>void){
 if(faction.lastEconomyDay===day)return undefined;faction.lastEconomyDay=day;
 faction.ingredients??=30;
 const want=14;if(faction.ingredients<want){const buy=Math.min(want-faction.ingredients,Math.floor(faction.budget/GANG_INGREDIENT_COST));if(buy>0){faction.budget-=buy*GANG_INGREDIENT_COST;faction.ingredients+=buy;}}
 const produced=Math.min(GANG_PRODUCERS*7,faction.ingredients);faction.ingredients-=produced;faction.stock+=produced;
 const target=gangSalesTarget(gang,day);const sold=Math.min(target,faction.stock,buyers.length);let revenue=0;
 for(let i=0;i<sold;i++){pay(buyers[i],-GANG_PACKAGE_PRICE,"Parcel purchase");faction.budget+=GANG_PACKAGE_PRICE;faction.stock--;revenue+=GANG_PACKAGE_PRICE;}
 let wages=0;for(const m of members){if(faction.budget>=GANG_DAILY_WAGE){faction.budget-=GANG_DAILY_WAGE;pay(m,GANG_DAILY_WAGE,"Gang wages");wages+=GANG_DAILY_WAGE;}}
 faction.lastSales=sold;faction.lastRevenue=revenue;faction.lastWages=wages;
 return {produced,sold,revenue,wages,budget:faction.budget,stock:faction.stock};}
