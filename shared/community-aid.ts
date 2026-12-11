import type { Actor } from './types';
export interface LedgerEntry{day:number;source:string;destination:string;amount:number;reason:string}
export interface CommunityAid{balance:number;debt:number;salaryTaxRate:number;businessTaxRate:number;ledger:LedgerEntry[];reviews:any[];/** Lifetime sums of ledger entries pruned for save size (state-pruning). */ledgerTotals?:Record<string,number>;dailyIncome?:Record<number,number>;dailySpend?:Record<number,number>;lastReviewDebt?:number}
export const SALARY_TAX_MIN=0.03;export const SALARY_TAX_MAX=0.10;export const BUSINESS_TAX_MIN=0.15;export const BUSINESS_TAX_MAX=0.45;export const LOAN_INTEREST_RATE=0.01;
export function createCommunityAid():CommunityAid{return{balance:50000,debt:0,salaryTaxRate:0.05,businessTaxRate:0.30,ledger:[{day:0,source:'town',destination:'community-aid',amount:50000,reason:'Starting balance'}],reviews:[]}}
/** Hard tax-rate floor/ceiling. Old saves, election bundles and AI reviews
 * can never push a rate below the floor (salary 3%, business 15%). */
export function clampTaxRates(aid:CommunityAid){aid.salaryTaxRate=Math.min(SALARY_TAX_MAX,Math.max(SALARY_TAX_MIN,Number.isFinite(aid.salaryTaxRate)?aid.salaryTaxRate:0.05));aid.businessTaxRate=Math.min(BUSINESS_TAX_MAX,Math.max(BUSINESS_TAX_MIN,Number.isFinite(aid.businessTaxRate)?aid.businessTaxRate:0.30));return aid}
export function salaryTaxRateOf(aid:CommunityAid){return clampTaxRates(aid).salaryTaxRate}
export function businessTaxRateOf(aid:CommunityAid){return clampTaxRates(aid).businessTaxRate}
/** Deduct the single salary tax on a gross wage and retain it in the fund.
 * Caller credits only gross-tax (minus PF where applicable). */
export function retainSalaryTax(aid:CommunityAid,day:number,actor:Actor,gross:number){const rate=salaryTaxRateOf(aid);const tax=Math.round(Math.max(0,gross)*rate);aid.balance+=tax;recordAidIncome(aid,day,tax);log(aid,day,actor.id,'community-aid',tax,'Salary tax retained');return tax}

/** Sarkari departments: inki salary Community Aid fund se jaati hai,
 * department till se nahi aur hawa se bilkul nahi. Department ki apni
 * kamai (hospital fees, fines, bijli, school fees) bhi fund me aati hai. */
export const PUBLIC_WORKPLACES:Record<string,string>={police:'Police Department',hospital:'Hospital / Health Department',firestation:'Fire Department',mayor_house:'Mayor House (Z+ Security)',school:'School (Education Department)',college:'College (Education Department)',cleaner:'Safai Vibhag',road_depot:'Road Repair Department',utility:'Bijli Vibhag',community_aid:'Community Aid / Mayor Office',election_bhavan:'Election Bhavan',mandir:'Mandir',masjid:'Masjid',petrol:'Petrol Pump (Sarkari)',telecom:'Mobile Recharge (Sarkari Telecom)'};
export const isPublicWorkplace=(wp?:string)=>!!wp&&wp in PUBLIC_WORKPLACES;
export const departmentLabel=(wp?:string)=>(wp&&PUBLIC_WORKPLACES[wp])||wp||'department';
function log(aid:CommunityAid,day:number,source:string,destination:string,amount:number,reason:string){aid.ledger.push({day,source,destination,amount:Math.round(amount),reason})}
export const AID_SPEND_CAP_RATE=0.9;export const AID_SURPLUS_FLOOR=50000;export const AID_BIG_SPEND_BALANCE=20000;
export function recordAidIncome(aid:CommunityAid,day:number,amount:number){if(amount>0){(aid.dailyIncome??={})[day]=((aid.dailyIncome[day]||0)+Math.round(amount));for(const k of Object.keys(aid.dailyIncome))if(day-Number(k)>14)delete aid.dailyIncome[Number(k)]}}
export function recordAidSpend(aid:CommunityAid,day:number,amount:number){if(amount>0){(aid.dailySpend??={})[day]=((aid.dailySpend[day]||0)+Math.round(amount));for(const k of Object.keys(aid.dailySpend))if(day-Number(k)>14)delete aid.dailySpend[Number(k)]}}
/** Daily spend budget: 90% of average income over previous 7 days (10% reserved for debt). Infinity until a week of history exists. */
export function aidDailyBudget(aid:CommunityAid,day:number){const days=Object.keys(aid.dailyIncome||{}).map(Number).filter(d=>d<day&&d>=day-7);if(days.length<3)return Infinity;const avg=days.reduce((t,d)=>t+(aid.dailyIncome![d]||0),0)/days.length;return Math.round(avg*AID_SPEND_CAP_RATE)}
export function aidSpendToday(aid:CommunityAid,day:number){return aid.dailySpend?.[day]||0}
/** Essential obligations (unemployed, civic, pujari/imam, mayor) always pay. Non-essential spends must fit the 90% budget and a safe balance. */
export function canAidSpend(aid:CommunityAid,day:number,amount:number,essential=false){if(essential)return true;if(aid.balance<AID_BIG_SPEND_BALANCE)return false;return aidSpendToday(aid,day)+amount<=aidDailyBudget(aid,day)}
export function paySalaryThroughAid(aid:CommunityAid,day:number,actor:Actor,gross:number){const tax=Math.round(gross*salaryTaxRateOf(aid));const net=gross-tax;aid.balance+=gross;log(aid,day,actor.workplace||'employer','community-aid',gross,'Gross salary deposit');aid.balance-=net;actor.cash+=net;log(aid,day,'community-aid',actor.id,net,'Net salary');recordAidIncome(aid,day,tax);log(aid,day,actor.id,'community-aid',tax,'Salary tax retained');return net}
export function payBusinessTax(aid:CommunityAid,day:number,business:string,revenue:number,cap=Infinity){const tax=Math.min(Math.max(0,cap),Math.round(Math.max(0,revenue)*businessTaxRateOf(aid)));aid.balance+=tax;recordAidIncome(aid,day,tax);log(aid,day,business,'community-aid',tax,'Business revenue tax');return tax}
/** Record one day's gross revenue for a business so the daily settlement
 * can tax it. Every real sale must land here — rent paid to landlords and
 * the taxi company share used to bypass the tax base entirely. */
export function recordBusinessRevenue(state:{minutes:number;businessRevenue?:Record<string,number>},business:string,amount:number,dayOverride?:number){if(!(amount>0)||!business)return;const day=dayOverride??Math.floor(state.minutes/1440);state.businessRevenue??={};const key=day+':'+business;state.businessRevenue[key]=(state.businessRevenue[key]||0)+amount}
export function ensureAidFunds(aid:CommunityAid,day:number,needed:number){if(aid.balance>=needed)return;const loan=needed-aid.balance;aid.balance+=loan;aid.debt+=loan;log(aid,day,'community-bank','community-aid',loan,'Loan for obligations')}
export function payPublicSalary(aid:CommunityAid,day:number,actor:Actor){const gross=actor.salary||0;ensureAidFunds(aid,day,gross);aid.balance-=gross;recordAidSpend(aid,day,gross);log(aid,day,'community-aid',actor.id,gross,'Public salary');const tax=retainSalaryTax(aid,day,actor,gross);const net=gross-tax;actor.cash+=net;return net}
export const PUJARI_DAILY_PAY=1000;
export function payPujariSalary(aid:CommunityAid,day:number,actor:Actor){ensureAidFunds(aid,day,PUJARI_DAILY_PAY);aid.balance-=PUJARI_DAILY_PAY;recordAidSpend(aid,day,PUJARI_DAILY_PAY);log(aid,day,'community-aid',actor.id,PUJARI_DAILY_PAY,'Poojari Daily Stipend — Mandir');actor.cash+=PUJARI_DAILY_PAY-retainSalaryTax(aid,day,actor,PUJARI_DAILY_PAY);return PUJARI_DAILY_PAY}
export const IMAM_DAILY_PAY=1000;
export function payImamSalary(aid:CommunityAid,day:number,actor:Actor){ensureAidFunds(aid,day,IMAM_DAILY_PAY);aid.balance-=IMAM_DAILY_PAY;recordAidSpend(aid,day,IMAM_DAILY_PAY);log(aid,day,'community-aid',actor.id,IMAM_DAILY_PAY,'Imam Daily Stipend — Masjid');actor.cash+=IMAM_DAILY_PAY-retainSalaryTax(aid,day,actor,IMAM_DAILY_PAY);return IMAM_DAILY_PAY}
export const AID_DAILY_SUPPORT=400;
export function isEligibleForSupport(actor:Actor){const j=(actor.job||'').toLowerCase();return j.length===0||j==='unemployed'||j.includes('underworld')||j.includes('gang')}
/**
 * Apply once, then ₹400 arrives automatically every day while the resident
 * has no official job (underworld work still counts as unemployed). Getting
 * an official job stops the payments and clears the enrolment, so losing
 * work again means applying again. Duplicate applications and duplicate
 * daily payments are impossible: enrolment is a flag and each day's payment
 * is guarded by lastSupportDay plus the fund ledger.
 */
export function applyForAid(actor:Actor,day:number):'applied'|'already'|'ineligible'{
 if(!isEligibleForSupport(actor))return 'ineligible';
 if(actor.aidEnrolled)return 'already';
 actor.aidEnrolled=true;actor.aidEnrolledDay=day;return 'applied';
}
export function payUnemployedSupport(aid:CommunityAid,day:number,actor:Actor,amount=AID_DAILY_SUPPORT){
 if(!isEligibleForSupport(actor)){actor.aidEnrolled=false;return 0}
 if(actor.lastSupportDay===day)return 0;
 if(aid.ledger.some(e=>e.day===day&&e.destination===actor.id&&e.reason==='Unemployed support')){actor.lastSupportDay=day;return 0}
 ensureAidFunds(aid,day,amount);aid.balance-=amount;recordAidSpend(aid,day,amount);actor.bank+=amount;actor.lastSupportDay=day;
 log(aid,day,'community-aid',actor.id,amount,'Unemployed support');return amount;
}
/** Surplus above ₹50,000: half goes straight to debt repayment. */
export function repayLoan(aid:CommunityAid,day:number){if(aid.debt===0||aid.balance<=AID_SURPLUS_FLOOR)return 0;const interest=Math.round(aid.debt*LOAN_INTEREST_RATE);const pay=Math.min(aid.debt+interest,Math.round((aid.balance-AID_SURPLUS_FLOOR)*0.5));if(pay<=0)return 0;aid.balance-=pay;aid.debt=Math.max(0,aid.debt+interest-pay);log(aid,day,'community-aid','community-bank',pay,'Loan repayment (surplus)');return pay}
export function reviewCommunityAid(aid:CommunityAid,day:number,obligations:number){clampTaxRates(aid);if(day%2!==0)return;const oldS=aid.salaryTaxRate,oldB=aid.businessTaxRate;let reason='Balance healthy';const debtGrowing=aid.debt>(aid.lastReviewDebt??0);if(debtGrowing||aid.balance<obligations){const step=aid.debt>=50000?0.04:0.02;aid.businessTaxRate=Math.min(BUSINESS_TAX_MAX,aid.businessTaxRate+step);reason='Debt badh raha hai, business tax badhaya (salary tax same)'}else if(aid.debt===0&&aid.balance>obligations*3){aid.businessTaxRate=Math.max(BUSINESS_TAX_MIN,aid.businessTaxRate-0.02);reason='Surplus hai, business tax kam kiya'}aid.lastReviewDebt=aid.debt;aid.reviews.push({day,balance:aid.balance,debt:aid.debt,oldSalaryTax:oldS,newSalaryTax:aid.salaryTaxRate,oldBusinessTax:oldB,newBusinessTax:aid.businessTaxRate,reason,source:'fallback'});log(aid,day,'mayor','community-aid',0,'Review '+reason)}
export function communityAidAppData(aid:CommunityAid){const sum=(reason:string)=>(aid.ledgerTotals?.[reason]||0)+aid.ledger.filter(e=>e.reason===reason).reduce((s,e)=>s+e.amount,0);return{balance:aid.balance,debt:aid.debt,dailyBudget:aidDailyBudget(aid,Math.max(0,...Object.keys(aid.dailyIncome||{}).map(Number),0)+1),salaryTaxRate:aid.salaryTaxRate,businessTaxRate:aid.businessTaxRate,salaryTax:sum('Salary tax retained'),businessTax:sum('Business revenue tax'),payrollIn:sum('Gross salary deposit'),payrollOut:sum('Net salary'),publicSalaries:sum('Public salary'),support:sum('Unemployed support'),poojariStipend:sum('Poojari Daily Stipend — Mandir')+sum('Mandir pujari daily salary'),reviews:aid.reviews,recent:aid.ledger.slice(-20)}}
export async function reviewWithAi(aid:CommunityAid,day:number,obligations:number,propose?:(aid:CommunityAid)=>Promise<{salaryTaxRate:number;businessTaxRate:number;reason:string}|null>){clampTaxRates(aid);if(day%2!==0)return;if(propose){try{const p=await propose(aid);if(p){aid.businessTaxRate=Math.min(BUSINESS_TAX_MAX,Math.max(BUSINESS_TAX_MIN,Math.min(aid.businessTaxRate+0.02,Math.max(aid.businessTaxRate-0.02,p.businessTaxRate))));aid.lastReviewDebt=aid.debt;aid.reviews.push({day,balance:aid.balance,debt:aid.debt,reason:p.reason,source:'ai'});return}}catch{}}reviewCommunityAid(aid,day,obligations)}
