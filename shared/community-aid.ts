import type { Actor } from './types';
export interface LedgerEntry{day:number;source:string;destination:string;amount:number;reason:string}
export interface CommunityAid{balance:number;debt:number;salaryTaxRate:number;businessTaxRate:number;ledger:LedgerEntry[];reviews:any[]}
export const SALARY_TAX_MIN=0.03;export const SALARY_TAX_MAX=0.10;export const BUSINESS_TAX_MIN=0.15;export const BUSINESS_TAX_MAX=0.45;export const LOAN_INTEREST_RATE=0.01;
export function createCommunityAid():CommunityAid{return{balance:50000,debt:0,salaryTaxRate:0.05,businessTaxRate:0.30,ledger:[{day:0,source:'town',destination:'community-aid',amount:50000,reason:'Starting balance'}],reviews:[]}}
function log(aid:CommunityAid,day:number,source:string,destination:string,amount:number,reason:string){aid.ledger.push({day,source,destination,amount:Math.round(amount),reason})}
export function paySalaryThroughAid(aid:CommunityAid,day:number,actor:Actor,gross:number){const tax=Math.round(gross*aid.salaryTaxRate);const net=gross-tax;aid.balance+=gross;log(aid,day,actor.workplace||'employer','community-aid',gross,'Gross salary deposit');aid.balance-=net;actor.cash+=net;log(aid,day,'community-aid',actor.id,net,'Net salary');log(aid,day,actor.id,'community-aid',tax,'Salary tax retained');return net}
export function payBusinessTax(aid:CommunityAid,day:number,business:string,revenue:number,cap=Infinity){const tax=Math.min(Math.max(0,cap),Math.round(Math.max(0,revenue)*aid.businessTaxRate));aid.balance+=tax;log(aid,day,business,'community-aid',tax,'Business revenue tax');return tax}
function ensureFunds(aid:CommunityAid,day:number,needed:number){if(aid.balance>=needed)return;const loan=needed-aid.balance;aid.balance+=loan;aid.debt+=loan;log(aid,day,'community-bank','community-aid',loan,'Loan for obligations')}
export function payPublicSalary(aid:CommunityAid,day:number,actor:Actor){const gross=actor.salary||0;ensureFunds(aid,day,gross);const tax=Math.round(gross*aid.salaryTaxRate);const net=gross-tax;aid.balance-=net;actor.cash+=net;log(aid,day,'community-aid',actor.id,net,'Public salary');log(aid,day,actor.id,'community-aid',tax,'Salary tax retained');return net}
export const PUJARI_DAILY_PAY=1000;
export function payPujariSalary(aid:CommunityAid,day:number,actor:Actor){ensureFunds(aid,day,PUJARI_DAILY_PAY);aid.balance-=PUJARI_DAILY_PAY;actor.cash+=PUJARI_DAILY_PAY;log(aid,day,'community-aid',actor.id,PUJARI_DAILY_PAY,'Poojari Daily Stipend — Mandir');return PUJARI_DAILY_PAY}
export const IMAM_DAILY_PAY=1000;
export function payImamSalary(aid:CommunityAid,day:number,actor:Actor){ensureFunds(aid,day,IMAM_DAILY_PAY);aid.balance-=IMAM_DAILY_PAY;actor.cash+=IMAM_DAILY_PAY;log(aid,day,'community-aid',actor.id,IMAM_DAILY_PAY,'Imam Daily Stipend — Masjid');return IMAM_DAILY_PAY}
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
 ensureFunds(aid,day,amount);aid.balance-=amount;actor.bank+=amount;actor.lastSupportDay=day;
 log(aid,day,'community-aid',actor.id,amount,'Unemployed support');return amount;
}
export function repayLoan(aid:CommunityAid,day:number){if(aid.debt===0||aid.balance<=0)return 0;const interest=Math.round(aid.debt*LOAN_INTEREST_RATE);const pay=Math.min(aid.debt+interest,Math.max(0,aid.balance-10000));if(pay<=0)return 0;aid.balance-=pay;aid.debt=Math.max(0,aid.debt+interest-pay);log(aid,day,'community-aid','community-bank',pay,'Loan repayment');return pay}
export function reviewCommunityAid(aid:CommunityAid,day:number,obligations:number){if(day%2!==0)return;const oldS=aid.salaryTaxRate,oldB=aid.businessTaxRate;let reason='Balance healthy';if(aid.balance<obligations||aid.debt>0){aid.salaryTaxRate=Math.min(SALARY_TAX_MAX,aid.salaryTaxRate+0.01);aid.businessTaxRate=Math.min(BUSINESS_TAX_MAX,aid.businessTaxRate+0.03);reason='Raise taxes for obligations'}else if(aid.balance>obligations*3){aid.salaryTaxRate=Math.max(SALARY_TAX_MIN,aid.salaryTaxRate-0.005);aid.businessTaxRate=Math.max(BUSINESS_TAX_MIN,aid.businessTaxRate-0.02);reason='Lower taxes from surplus'}aid.reviews.push({day,balance:aid.balance,debt:aid.debt,oldSalaryTax:oldS,newSalaryTax:aid.salaryTaxRate,oldBusinessTax:oldB,newBusinessTax:aid.businessTaxRate,reason,source:'fallback'});log(aid,day,'mayor','community-aid',0,'Review '+reason)}
export function communityAidAppData(aid:CommunityAid){const sum=(reason:string)=>aid.ledger.filter(e=>e.reason===reason).reduce((s,e)=>s+e.amount,0);return{balance:aid.balance,debt:aid.debt,salaryTaxRate:aid.salaryTaxRate,businessTaxRate:aid.businessTaxRate,salaryTax:sum('Salary tax retained'),businessTax:sum('Business revenue tax'),payrollIn:sum('Gross salary deposit'),payrollOut:sum('Net salary'),publicSalaries:sum('Public salary'),support:sum('Unemployed support'),poojariStipend:sum('Poojari Daily Stipend — Mandir')+sum('Mandir pujari daily salary'),reviews:aid.reviews,recent:aid.ledger.slice(-20)}}
export async function reviewWithAi(aid:CommunityAid,day:number,obligations:number,propose?:(aid:CommunityAid)=>Promise<{salaryTaxRate:number;businessTaxRate:number;reason:string}|null>){if(day%2!==0)return;if(propose){try{const p=await propose(aid);if(p){aid.salaryTaxRate=Math.min(SALARY_TAX_MAX,Math.max(SALARY_TAX_MIN,p.salaryTaxRate));aid.businessTaxRate=Math.min(BUSINESS_TAX_MAX,Math.max(BUSINESS_TAX_MIN,p.businessTaxRate));aid.reviews.push({day,balance:aid.balance,debt:aid.debt,reason:p.reason,source:'ai'});return}}catch{}}reviewCommunityAid(aid,day,obligations)}
