export const GANG_PACKAGE_PRICE=600;
export const GANG_DAILY_WAGE=1400;
export const GANG_PRODUCERS=5;
export const GANG_SELLERS=3;
export const GANG_INGREDIENT_COST=50;
function hash(s:string){let h=0;for(const c of s)h=(h*33+c.charCodeAt(0))>>>0;return h;}
export function gangSalesTarget(gang:string,day:number){return 10+(hash(gang+":local:"+day)%6);}
export function gangExportTarget(gang:string,day:number,stock:number,aiSuggestion?:number){
 let base=10+(hash(gang+":export:"+Math.floor(day/2))%6);
 if(stock>20)base-=3;else if(stock<5)base+=3;
 if(aiSuggestion!==undefined&&Number.isFinite(aiSuggestion))base=Math.round(aiSuggestion);
 return Math.max(10,Math.min(15,base));}
export function productionTarget(gang:string,day:number,stock:number,aiSuggestion?:number){return Math.max(0,gangSalesTarget(gang,day)+gangExportTarget(gang,day,stock,aiSuggestion)-stock);}
export interface GangFactionFunds{budget:number;stock:number;ingredients?:number;lastEconomyDay?:number;lastSales?:number;lastExport?:number;lastRevenue?:number;lastWages?:number;productionTarget?:number;marketLog?:string}
export function settleGangDay(gang:string,faction:GangFactionFunds,members:any[],buyers:any[],day:number,pay:(a:any,amt:number,reason:string)=>void,aiSuggestion?:number,opts?:{exportHandled?:boolean;exportSold?:number;exportRevenue?:number}){
 if(faction.lastEconomyDay===day)return undefined;faction.lastEconomyDay=day;
 faction.ingredients??=60;
 const target=productionTarget(gang,day,faction.stock,aiSuggestion);faction.productionTarget=target;
 if(day%2===0)faction.marketLog=(aiSuggestion!==undefined?"Kilo Auto":"Fallback")+" market review day "+day+": export "+gangExportTarget(gang,day,faction.stock,aiSuggestion)+", make "+target;
 if(faction.ingredients<target){const buy=Math.min(target-faction.ingredients,Math.floor(faction.budget/GANG_INGREDIENT_COST));if(buy>0){faction.budget-=buy*GANG_INGREDIENT_COST;faction.ingredients+=buy;}}
 const produced=Math.min(GANG_PRODUCERS*6,target,faction.ingredients);faction.ingredients-=produced;faction.stock+=produced;
 const localTarget=gangSalesTarget(gang,day);const sold=Math.min(localTarget,faction.stock,buyers.length);let revenue=0;
 for(let i=0;i<sold;i++){pay(buyers[i],-GANG_PACKAGE_PRICE,"Parcel purchase");faction.budget+=GANG_PACKAGE_PRICE;faction.stock--;revenue+=GANG_PACKAGE_PRICE;}
 // Export ab dikhai dene wala outsider kharidta hai (night-events); dawn par dobara nahi bikta.
 const exportSold=opts?.exportHandled?0:Math.min(gangExportTarget(gang,day,faction.stock,aiSuggestion),faction.stock);faction.stock-=exportSold;faction.budget+=exportSold*GANG_PACKAGE_PRICE;revenue+=exportSold*GANG_PACKAGE_PRICE;
 let wages=0;for(const m of members){if(faction.budget>=GANG_DAILY_WAGE){faction.budget-=GANG_DAILY_WAGE;pay(m,GANG_DAILY_WAGE,"Gang wages");wages+=GANG_DAILY_WAGE;}}
 const handledExport=opts?.exportHandled?(opts.exportSold??faction.lastExport??0):exportSold;
 const handledRevenue=opts?.exportHandled?(opts.exportRevenue??handledExport*GANG_PACKAGE_PRICE):0;
 faction.lastSales=sold;faction.lastExport=handledExport;faction.lastRevenue=revenue+handledRevenue;faction.lastWages=wages;
 return {produced,sold,exportSold,revenue:revenue+handledRevenue,wages,budget:faction.budget,stock:faction.stock,productionTarget:target,totalExportSold:handledExport};}
