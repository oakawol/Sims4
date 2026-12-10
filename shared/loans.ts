import type { Actor, WorldState } from './types';
export interface BankLoan { principal:number; balance:number; emi:number; termDays:number; takenDay:number; nextDueDay:number; paidCount:number; missedCount:number }
export const LOAN_TERMS=[7,14,30] as const;
export const LOAN_DAILY_RATE=0.002; // 0.2% per day at a Good score, flat on principal
/** CIBIL-style score, 300-900. New residents start at 650 (Good). */
export const CREDIT_SCORE_MIN=300,CREDIT_SCORE_MAX=900,CREDIT_SCORE_START=650;
export const creditScore=(a:Actor)=>Math.min(CREDIT_SCORE_MAX,Math.max(CREDIT_SCORE_MIN,Math.round(a.creditScore??CREDIT_SCORE_START)));
export const creditBand=(score:number)=>score>=750?'Excellent':score>=650?'Good':score>=550?'Fair':'Poor';
/** Better score = bigger limit (0.5x-1.5x of 20x salary) and cheaper interest. */
export const creditLimitMultiplier=(score:number)=>score>=750?1.5:score>=650?1:score>=550?0.8:0.5;
export const creditDailyRate=(score:number)=>score>=750?0.0012:score>=650?LOAN_DAILY_RATE:score>=550?0.0025:0.0035;
export const loanLimit=(a:Actor)=>Math.min(75000,Math.max(0,Math.floor((a.salary||0)*20*creditLimitMultiplier(creditScore(a)))));
export function loanQuote(principal:number,termDays:number,score=CREDIT_SCORE_START){const interest=Math.round(principal*creditDailyRate(score)*termDays);const total=principal+interest;return{interest,total,emi:Math.ceil(total/termDays)};}
/** EMI paid on time raises the score, a miss drops it hard; clearing a loan gives a bonus. */
export function adjustCreditScore(a:Actor,delta:number){a.creditScore=Math.min(CREDIT_SCORE_MAX,Math.max(CREDIT_SCORE_MIN,creditScore(a)+delta));return a.creditScore;}
type Hooks={transaction:(a:Actor,amount:number,reason:string)=>void;say:(id:string,text:string)=>void};
export const LOAN_MIN=500;
/** Why this person cannot take a loan right now, or null if they can. UI shows this before Apply is tapped; takeLoan enforces the same rules. */
export function loanBlockReason(a:Actor):string|null{
  if(a.loan&&a.loan.balance>0)return `You already have a loan of ₹${a.loan.balance} left. Clear it before taking another.`;
  if(!a.salary||a.salary<=0)return 'The bank needs a regular salary first. Get a job, then apply here in the Bank app.';
  if((a.debt||0)>2000)return `Your debt is ₹${Math.ceil(a.debt||0)}. Clear it below ₹2,000 before the bank will lend.`;
  const score=creditScore(a);if(score<500)return `Your credit score is ${score} (Poor). Nagar Bank lends from 500 up. Pay EMIs and clear debt to rebuild it.`;
  if(loanLimit(a)<LOAN_MIN)return `Your loan limit is ₹${loanLimit(a)}, below the ₹${LOAN_MIN} minimum. A higher salary or credit score raises it.`;
  return null;
}
export function takeLoan(state:WorldState,a:Actor,principal:number,termDays:number,hooks:Hooks):string{
  const blocked=loanBlockReason(a);if(blocked)return blocked;
  if(!LOAN_TERMS.includes(termDays as any))return 'Choose a 7, 14 or 30 day term.';
  const score=creditScore(a),limit=loanLimit(a);
  if(!Number.isSafeInteger(principal)||principal<LOAN_MIN)return `Enter a whole loan amount between ₹${LOAN_MIN} and your ₹${limit} limit.`;
  if(principal>limit)return `₹${principal} is over your ₹${limit} loan limit (salary ₹${a.salary}/day, credit score ${score} ${creditBand(score)}). Apply for ₹${limit} or less.`;
  const bank=state.stock.bank;if(bank)bank.loanFund??=200000;if(!bank||bank.loanFund<principal)return `Nagar Bank can lend up to ₹${Math.max(0,bank?.loanFund??0)} today. Try that amount or less.`;
  const q=loanQuote(principal,termDays,score),day=Math.floor(state.minutes/1440);
  bank.loanFund-=principal;a.bank+=principal;
  a.loan={principal,balance:q.total,emi:q.emi,termDays,takenDay:day,nextDueDay:day+1,paidCount:0,missedCount:0};
  state.ledger.push({at:state.minutes,actor:a.id,amount:principal,reason:'Bank loan received'});
  a.creditScore=score;return `Loan approved: ₹${principal} in your bank. EMI ₹${q.emi}/day for ${termDays} days (interest ₹${q.interest} at ${(creditDailyRate(score)*100).toFixed(2)}%/day, credit score ${score} ${creditBand(score)}). First EMI tomorrow.`;
}
export function prepayLoan(state:WorldState,a:Actor,amount:number,hooks:Hooks):string{
  const loan=a.loan;if(!loan||loan.balance<=0)return 'You have no active loan.';
  if(!Number.isSafeInteger(amount)||amount<1)return 'Enter a whole amount greater than zero.';
  const pay=Math.min(amount,loan.balance);
  if(a.bank+a.cash<pay)return `You need ₹${pay} in bank or cash to prepay that much.`;
  const fromBank=Math.min(a.bank,pay);a.bank-=fromBank;
  if(pay-fromBank>0)hooks.transaction(a,-(pay-fromBank),'Loan prepayment');
  else state.ledger.push({at:state.minutes,actor:a.id,amount:-pay,reason:'Loan prepayment'});
  const bank=state.stock.bank;if(bank)bank.loanFund=(bank.loanFund??200000)+pay;
  loan.balance-=pay;if(loan.balance<=0){delete a.loan;const s=adjustCreditScore(a,15);return `Loan fully cleared with ₹${pay}. Credit score up to ${s}. Nagar Bank thanks you.`;}
  return `Prepaid ₹${pay}. Loan balance left ₹${loan.balance}, EMI stays ₹${loan.emi}/day.`;
}
/** Daily EMI auto-debit from bank, then cash; a miss adds a late fee to debt. */
export function loanTick(state:WorldState,hooks:Hooks){
  const day=Math.floor(state.minutes/1440);
  for(const group of [state.players,state.npcs])for(const a of Object.values(group)){
    const loan=a.loan;if(!loan||loan.balance<=0||day<loan.nextDueDay)continue;
    while(loan.balance>0&&day>=loan.nextDueDay){
      const due=Math.min(loan.emi,loan.balance);
      if(a.bank+a.cash>=due){
        const fromBank=Math.min(a.bank,due);a.bank-=fromBank;
        if(due-fromBank>0)hooks.transaction(a,-(due-fromBank),'Loan EMI');
        else state.ledger.push({at:state.minutes,actor:a.id,amount:-due,reason:'Loan EMI'});
        const bank=state.stock.bank;if(bank)bank.loanFund=(bank.loanFund??200000)+due;
        loan.balance-=due;loan.paidCount++;loan.nextDueDay++;adjustCreditScore(a,loan.balance<=0?20:5);
        if(state.players[a.id])hooks.say(a.id,loan.balance>0?`EMI ₹${due} paid. Loan left ₹${loan.balance}.`:'Final EMI paid. Loan cleared!');
      }else{
        const fee=Math.max(25,Math.round(due*0.05));
        a.debt=(a.debt||0)+fee;loan.missedCount++;loan.nextDueDay++;adjustCreditScore(a,-25);
        if(state.players[a.id])hooks.say(a.id,`EMI ₹${due} missed: not enough money. ₹${fee} late fee added to debt. Credit score fell to ${creditScore(a)}.`);
      }
    }
    if(loan.balance<=0)delete a.loan;
  }
}
